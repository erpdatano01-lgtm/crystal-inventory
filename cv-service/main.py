"""
Crystal Stone Measurement CV FastAPI Server.

Endpoints:
  GET  /health                     - Service status + SAM availability check
  POST /measure                    - Full ArUco Homography -> Top-Down Warp -> Stone Segmentation -> minAreaRect
  POST /segment-point              - Interactive tap-to-segment a specific stone on the rectified plane
  GET  /marker/png                 - Download exact physical-size printable ArUco PNG (300 DPI)
  GET  /demo-sample                - Generate & return a tilted synthetic crystal + ArUco demo image
"""

from __future__ import annotations

import base64
import io
import os
import time
import uuid
from typing import Dict, Optional, Tuple

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from PIL import Image, ImageOps

from engine.calibration import CalibrationResult, SUPPORTED_DICTS, rectify_image_top_down
from engine.marker_gen import generate_aruco_png_bytes, generate_synthetic_demo_scene
from engine.measurement import (
    measure_segmented_object,
    render_annotated_rectified,
    render_original_with_marker,
)
from engine.segmentation import segment_stone_at_point, segment_stones

# Register HEIC/HEIF support for direct iPhone 15 photo uploads
try:
    import pillow_heif  # type: ignore

    pillow_heif.register_heif_opener()
    HEIF_SUPPORTED = True
except Exception:
    HEIF_SUPPORTED = False

app = FastAPI(title="Crystal Stone Measurement CV Service", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Small in-memory session cache (last 10 rectified sessions) so interactive
# click-to-segment works in <120ms without re-uploading 12MP iPhone photos.
MAX_SESSIONS = 10
SESSION_CACHE: Dict[str, Tuple[float, np.ndarray, CalibrationResult]] = {}


def _prune_sessions() -> None:
    if len(SESSION_CACHE) <= MAX_SESSIONS:
        return
    oldest_keys = sorted(SESSION_CACHE.keys(), key=lambda k: SESSION_CACHE[k][0])
    for k in oldest_keys[: len(SESSION_CACHE) - MAX_SESSIONS]:
        SESSION_CACHE.pop(k, None)


def _decode_image_bytes_to_bgr(raw_bytes: bytes) -> np.ndarray:
    """
    Decode uploaded photo (JPEG, PNG, WebP, iPhone 15 HEIC) with automatic
    EXIF orientation correction so portrait/landscape iPhone shots are upright.
    """
    try:
        pil_img = Image.open(io.BytesIO(raw_bytes))
        pil_img = ImageOps.exif_transpose(pil_img)
        if pil_img.mode != "RGB":
            pil_img = pil_img.convert("RGB")
        rgb = np.array(pil_img)
        bgr = cv2.cvtColor(rgb, cv2.COLOR_RGB2BGR)
        return bgr
    except Exception:
        # Fallback to direct OpenCV decode
        arr = np.frombuffer(raw_bytes, dtype=np.uint8)
        bgr = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        if bgr is None:
            raise HTTPException(
                status_code=400,
                detail="ไม่สามารถอ่านไฟล์ภาพได้ กรุณาอัปโหลดไฟล์ JPG, PNG, WebP หรือ HEIC",
            )
        return bgr


def _encode_bgr_to_data_url(bgr: np.ndarray, quality: int = 90) -> str:
    ok, buf = cv2.imencode(".jpg", bgr, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
    if not ok:
        raise RuntimeError("Failed to encode JPEG image")
    b64 = base64.b64encode(buf.tobytes()).decode("ascii")
    return f"data:image/jpeg;base64,{b64}"


def _check_sam_available() -> bool:
    weights_dir = os.path.join(os.path.dirname(__file__), "weights")
    return os.path.isfile(os.path.join(weights_dir, "mobile_sam.pt")) or os.path.isfile(
        os.path.join(weights_dir, "sam_vit_b_01ec64.pth")
    )


@app.get("/health")
def health() -> Dict:
    return {
        "status": "ok",
        "opencv_version": cv2.__version__,
        "heif_supported": HEIF_SUPPORTED,
        "sam_weights_installed": _check_sam_available(),
        "supported_dictionaries": list(SUPPORTED_DICTS.keys()),
    }


@app.post("/measure")
async def measure_stone_endpoint(
    file: UploadFile = File(...),
    marker_size_mm: float = Form(30.0),
    dictionary: str = Form("AUTO"),
    segmentation_mode: str = Form("auto_grabcut"),
    sensitivity: float = Form(0.5),
    elevation_mm: float = Form(0.0),
    marker_id: Optional[int] = Form(None),
) -> Dict:
    t0 = time.perf_counter()

    if marker_size_mm <= 2.0 or marker_size_mm > 500.0:
        raise HTTPException(
            status_code=400,
            detail="ขนาด ArUco Marker ต้องอยู่ระหว่าง 2 ถึง 500 มิลลิเมตร",
        )

    raw_bytes = await file.read()
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="ไม่พบข้อมูลไฟล์ภาพ")

    orig_bgr = _decode_image_bytes_to_bgr(raw_bytes)
    orig_h, orig_w = orig_bgr.shape[:2]

    # Step 1: Detect ArUco & Compute Full Top-Down Perspective Rectification
    rectified_bgr, calib = rectify_image_top_down(
        orig_bgr,
        marker_size_mm=marker_size_mm,
        dictionary_name=dictionary,
        target_marker_id=marker_id,
        max_output_dim=1600,
        elevation_mm=elevation_mm,
    )

    if rectified_bgr is None or calib is None:
        return {
            "calibrated": False,
            "error": (
                "ไม่พบ ArUco Marker ในภาพ — กรุณาวางแผ่น ArUco (DICT_4X4_50 หรือ DICT_5X5_50) "
                "ให้แบนราบติดพื้นโต๊ะข้างก้อนหิน มีขอบสีขาวรอบสี่เหลี่ยมดำชัดเจน และไม่โดนเงาหรือแสงสะท้อนบัง"
            ),
            "original_size": {"width": orig_w, "height": orig_h},
            "processing_ms": round((time.perf_counter() - t0) * 1000.0, 1),
        }

    # Cache rectified plane for interactive click-to-segment
    session_id = uuid.uuid4().hex[:12]
    SESSION_CACHE[session_id] = (time.time(), rectified_bgr, calib)
    _prune_sessions()

    # Step 2: Segment Stone(s) on Rectified Top-Down Plane
    objects, actual_mode = segment_stones(
        rectified_bgr,
        calib.marker_corners_rect,
        px_per_mm=calib.px_per_mm,
        marker_size_mm=calib.marker_size_mm,
        mode=segmentation_mode,
        sensitivity=sensitivity,
    )

    # Step 3: Fit cv2.minAreaRect -> Exact mm & cm
    measurements = [
        measure_segmented_object(obj, calib.px_per_mm, index=i)
        for i, obj in enumerate(objects)
    ]

    # Step 4: Render visual outputs
    annotated_bgr = render_annotated_rectified(rectified_bgr, calib, measurements, objects)
    orig_marker_bgr = render_original_with_marker(orig_bgr, calib)

    elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    return {
        "calibrated": True,
        "session_id": session_id,
        "processing_ms": elapsed_ms,
        "original_size": {"width": orig_w, "height": orig_h},
        "calibration": {
            "marker_id": calib.marker_id,
            "dictionary": calib.dictionary_name,
            "marker_size_mm": calib.marker_size_mm,
            "px_per_mm": round(calib.px_per_mm, 4),
            "rectified_width": calib.rectified_width,
            "rectified_height": calib.rectified_height,
            "estimated_tilt_deg": calib.estimated_tilt_deg,
            "aspect_distortion_pct": calib.aspect_distortion_pct,
            "marker_corners_rect": [
                [round(float(p[0]), 1), round(float(p[1]), 1)]
                for p in calib.marker_corners_rect
            ],
        },
        "segmentation": {
            "requested_mode": segmentation_mode,
            "actual_mode": actual_mode,
            "sam_weights_installed": _check_sam_available(),
            "count": len(measurements),
        },
        "measurements": [m.to_dict() for m in measurements],
        "images": {
            "rectified_clean": _encode_bgr_to_data_url(rectified_bgr, quality=92),
            "rectified_annotated": _encode_bgr_to_data_url(annotated_bgr, quality=92),
            "original_detected": _encode_bgr_to_data_url(orig_marker_bgr, quality=85),
        },
    }


@app.post("/segment-point")
async def segment_point_endpoint(
    session_id: str = Form(...),
    x: float = Form(...),
    y: float = Form(...),
) -> Dict:
    """
    Re-segment a single stone centered at user click `(x, y)` on the rectified top-down image.
    Useful when multiple objects appear or a crystal has reflections.
    """
    entry = SESSION_CACHE.get(session_id)
    if entry is None:
        raise HTTPException(
            status_code=404,
            detail="เซสชันภาพหมดอายุ กรุณากดวิเคราะห์ภาพใหม่อีกครั้ง",
        )

    _, rectified_bgr, calib = entry
    obj = segment_stone_at_point(
        rectified_bgr,
        calib.marker_corners_rect,
        px_per_mm=calib.px_per_mm,
        marker_size_mm=calib.marker_size_mm,
        seed_xy=(x, y),
    )
    if obj is None:
        return {
            "found": False,
            "error": "ไม่สามารถแยกขอบหินบริเวณจุดที่แตะได้ แนะนำให้สลับไปใช้โหมด Manual Adjust ลากจุด A–B",
        }

    m = measure_segmented_object(obj, calib.px_per_mm, index=0)
    annotated_bgr = render_annotated_rectified(rectified_bgr, calib, [m], [obj])
    return {
        "found": True,
        "measurement": m.to_dict(),
        "rectified_annotated": _encode_bgr_to_data_url(annotated_bgr, quality=92),
    }


@app.get("/marker/png")
def download_marker_png(
    marker_id: int = Query(0, ge=0, le=49),
    dictionary: str = Query("DICT_4X4_50"),
    size_mm: float = Query(30.0, ge=10.0, le=200.0),
) -> Response:
    if dictionary not in SUPPORTED_DICTS:
        dictionary = "DICT_4X4_50"
    png_bytes = generate_aruco_png_bytes(
        marker_id=marker_id,
        dictionary_name=dictionary,
        size_mm=size_mm,
        dpi=300,
    )
    filename = f"crystal-aruco-{dictionary.lower()}-id{marker_id}-{int(round(size_mm))}mm.png"
    return Response(
        content=png_bytes,
        media_type="image/png",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/demo-sample")
def get_demo_sample(
    marker_size_mm: float = Query(30.0, ge=10.0, le=100.0),
    dictionary: str = Query("DICT_4X4_50"),
) -> Response:
    if dictionary not in SUPPORTED_DICTS:
        dictionary = "DICT_4X4_50"
    tilted_bgr, _ = generate_synthetic_demo_scene(
        marker_size_mm=marker_size_mm,
        stone_length_mm=48.0,
        stone_width_mm=26.0,
        stone_angle_deg=32.0,
        tilt_strength=0.22,
        dictionary_name=dictionary,
        marker_id=0,
    )
    ok, buf = cv2.imencode(".jpg", tilted_bgr, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to render demo image")
    return Response(content=buf.tobytes(), media_type="image/jpeg")
