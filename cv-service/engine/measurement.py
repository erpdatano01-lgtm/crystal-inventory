"""
Rotated Minimum-Area Bounding Box Measurement & Annotation Renderer.

Computes `cv2.minAreaRect` on the Homography-rectified orthographic top-down plane
so Length & Width are invariant to stone rotation and perspective camera tilt.
Outputs both millimeters (mm) and centimeters (cm) and renders crisp annotated visuals.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Tuple

import cv2
import numpy as np

from .calibration import CalibrationResult
from .segmentation import SegmentedObject


@dataclass
class StoneMeasurement:
    index: int
    length_mm: float
    width_mm: float
    length_cm: float
    width_cm: float
    area_cm2: float
    angle_deg: float
    center_px: Tuple[float, float]
    box_points_px: List[List[float]]  # 4 corners [[x, y], ...]
    major_axis_px: List[List[float]]  # [[x1, y1], [x2, y2]]
    minor_axis_px: List[List[float]]  # [[x1, y1], [x2, y2]]
    contour_points_px: List[List[float]]  # simplified polygon for crisp UI overlay
    confidence: float
    method_used: str

    def to_dict(self) -> Dict:
        return {
            "index": self.index,
            "length_mm": self.length_mm,
            "width_mm": self.width_mm,
            "length_cm": self.length_cm,
            "width_cm": self.width_cm,
            "area_cm2": self.area_cm2,
            "angle_deg": self.angle_deg,
            "center_px": [round(self.center_px[0], 1), round(self.center_px[1], 1)],
            "box_points_px": [[round(p[0], 1), round(p[1], 1)] for p in self.box_points_px],
            "major_axis_px": [[round(p[0], 1), round(p[1], 1)] for p in self.major_axis_px],
            "minor_axis_px": [[round(p[0], 1), round(p[1], 1)] for p in self.minor_axis_px],
            "contour_points_px": [[round(p[0], 1), round(p[1], 1)] for p in self.contour_points_px],
            "confidence": self.confidence,
            "method_used": self.method_used,
            "formatted_cm": f"{self.length_cm:.2f} x {self.width_cm:.2f} cm",
            "formatted_mm": f"{self.length_mm:.1f} x {self.width_mm:.1f} mm",
        }


def measure_segmented_object(
    obj: SegmentedObject,
    px_per_mm: float,
    index: int = 0,
) -> StoneMeasurement:
    """
    Fit `cv2.minAreaRect` on the contour in rectified pixel space and convert
    directly to mm & cm via the uniform orthographic `px_per_mm`.
    """
    rect = cv2.minAreaRect(obj.contour.astype(np.float32))
    (cx, cy), (w_px, h_px), angle = rect
    box = cv2.boxPoints(rect)  # 4x2 float32

    major_px = max(float(w_px), float(h_px))
    minor_px = min(float(w_px), float(h_px))

    length_mm = round(major_px / px_per_mm, 2)
    width_mm = round(minor_px / px_per_mm, 2)
    length_cm = round(length_mm / 10.0, 2)
    width_cm = round(width_mm / 10.0, 2)
    area_cm2 = round((obj.area_px / (px_per_mm ** 2)) / 100.0, 2)

    # Derive major & minor axis endpoints directly from box edge midpoints
    # (clean & immune to OpenCV's minAreaRect angle convention quirks)
    len_01 = float(np.linalg.norm(box[1] - box[0]))
    len_12 = float(np.linalg.norm(box[2] - box[1]))

    mid_01 = (box[0] + box[1]) / 2.0
    mid_12 = (box[1] + box[2]) / 2.0
    mid_23 = (box[2] + box[3]) / 2.0
    mid_30 = (box[3] + box[0]) / 2.0

    if len_01 >= len_12:
        major_axis = [mid_30.tolist(), mid_12.tolist()]
        minor_axis = [mid_01.tolist(), mid_23.tolist()]
    else:
        major_axis = [mid_01.tolist(), mid_23.tolist()]
        minor_axis = [mid_30.tolist(), mid_12.tolist()]

    # Simplify contour for lightweight SVG overlay on web client
    epsilon = 0.004 * cv2.arcLength(obj.contour, True)
    approx = cv2.approxPolyDP(obj.contour, epsilon, True).reshape(-1, 2)

    return StoneMeasurement(
        index=index,
        length_mm=length_mm,
        width_mm=width_mm,
        length_cm=length_cm,
        width_cm=width_cm,
        area_cm2=area_cm2,
        angle_deg=round(float(angle), 1),
        center_px=(float(cx), float(cy)),
        box_points_px=box.tolist(),
        major_axis_px=major_axis,
        minor_axis_px=minor_axis,
        contour_points_px=approx.astype(float).tolist(),
        confidence=obj.confidence,
        method_used=obj.method_used,
    )


def _draw_pill_label(
    img: np.ndarray,
    text: str,
    anchor_xy: Tuple[int, int],
    bg_bgr: Tuple[int, int, int],
    text_bgr: Tuple[int, int, int] = (255, 255, 255),
    font_scale: float = 0.55,
    thickness: int = 2,
) -> None:
    font = cv2.FONT_HERSHEY_SIMPLEX
    (tw, th), baseline = cv2.getTextSize(text, font, font_scale, thickness)
    pad_x, pad_y = 8, 5
    h, w = img.shape[:2]

    x0 = max(6, min(w - tw - pad_x * 2 - 6, anchor_xy[0] - (tw + pad_x * 2) // 2))
    y0 = max(th + pad_y * 2 + 6, min(h - 6, anchor_xy[1]))

    cv2.rectangle(
        img,
        (x0, y0 - th - pad_y * 2),
        (x0 + tw + pad_x * 2, y0),
        bg_bgr,
        thickness=-1,
    )
    cv2.putText(
        img,
        text,
        (x0 + pad_x, y0 - pad_y),
        font,
        font_scale,
        text_bgr,
        thickness,
        cv2.LINE_AA,
    )


def render_annotated_rectified(
    rectified_bgr: np.ndarray,
    calib: CalibrationResult,
    measurements: List[StoneMeasurement],
    objects: List[SegmentedObject],
) -> np.ndarray:
    """
    Draw clean technical measurement overlays onto the rectified top-down image:
      - ArUco calibration lock box + size label
      - Stone contour highlight + rotated minAreaRect bounding box
      - Major (Length) & Minor (Width) caliper axes
      - Crisp pill labels with mm & cm readings
    """
    canvas = rectified_bgr.copy()
    h, w = canvas.shape[:2]
    scale_f = max(0.5, min(1.0, max(h, w) / 1400.0))
    line_t = max(2, int(round(2.5 * scale_f)))

    # 1. Draw ArUco Calibration Marker Reference Box (emerald green)
    m_pts = np.round(calib.marker_corners_rect).astype(np.int32)
    cv2.polylines(canvas, [m_pts], isClosed=True, color=(129, 185, 16), thickness=line_t + 1, lineType=cv2.LINE_AA)
    m_top = (int(m_pts[:, 0].mean()), max(28, int(m_pts[:, 1].min()) - 8))
    _draw_pill_label(
        canvas,
        f"ArUco #{calib.marker_id} ({calib.marker_size_mm:.0f}mm)",
        m_top,
        bg_bgr=(92, 138, 18),
        font_scale=0.52 * scale_f,
        thickness=max(1, int(round(1.6 * scale_f))),
    )

    # 2. Draw Stone Measurements
    for idx, (m, obj) in enumerate(zip(measurements, objects)):
        is_primary = idx == 0

        # Subtle translucent contour fill for primary stone
        overlay = canvas.copy()
        fill_color = (234, 51, 147) if is_primary else (180, 140, 100)  # amethyst / slate
        cv2.drawContours(overlay, [obj.contour], -1, fill_color, thickness=cv2.FILLED)
        cv2.addWeighted(overlay, 0.16 if is_primary else 0.10, canvas, 0.84 if is_primary else 0.90, 0, canvas)

        # Crisp stone contour outline
        cv2.drawContours(canvas, [obj.contour], -1, (206, 34, 126) if is_primary else (140, 110, 90), line_t, cv2.LINE_AA)

        # Rotated minAreaRect bounding box
        box_pts = np.round(np.array(m.box_points_px)).astype(np.int32)
        cv2.polylines(canvas, [box_pts], isClosed=True, color=(27, 24, 24), thickness=line_t, lineType=cv2.LINE_AA)

        # Major axis (Length) — deep emerald/teal
        p1 = tuple(int(round(v)) for v in m.major_axis_px[0])
        p2 = tuple(int(round(v)) for v in m.major_axis_px[1])
        cv2.line(canvas, p1, p2, (129, 185, 16), line_t + 1, cv2.LINE_AA)
        cv2.circle(canvas, p1, line_t + 2, (129, 185, 16), -1, cv2.LINE_AA)
        cv2.circle(canvas, p2, line_t + 2, (129, 185, 16), -1, cv2.LINE_AA)

        # Minor axis (Width) — warm amber
        q1 = tuple(int(round(v)) for v in m.minor_axis_px[0])
        q2 = tuple(int(round(v)) for v in m.minor_axis_px[1])
        cv2.line(canvas, q1, q2, (11, 158, 245), line_t + 1, cv2.LINE_AA)
        cv2.circle(canvas, q1, line_t + 2, (11, 158, 245), -1, cv2.LINE_AA)
        cv2.circle(canvas, q2, line_t + 2, (11, 158, 245), -1, cv2.LINE_AA)

        # Measurement readout pill above bounding box
        top_y = int(np.min(box_pts[:, 1])) - 10
        anchor_x = int(round(m.center_px[0]))
        label = f"#{idx + 1} L:{m.length_mm:.1f}mm ({m.length_cm:.2f}cm) x W:{m.width_mm:.1f}mm ({m.width_cm:.2f}cm)"
        _draw_pill_label(
            canvas,
            label,
            (anchor_x, max(32, top_y)),
            bg_bgr=(27, 24, 24) if is_primary else (82, 82, 91),
            font_scale=0.56 * scale_f,
            thickness=max(1, int(round(1.7 * scale_f))),
        )

    return canvas


def render_original_with_marker(
    original_bgr: np.ndarray,
    calib: CalibrationResult,
    max_dim: int = 1280,
) -> np.ndarray:
    """Draw detected ArUco quad + corner order on resized original photo for comparison."""
    h, w = original_bgr.shape[:2]
    scale = min(1.0, float(max_dim) / float(max(h, w)))
    if scale < 1.0:
        vis = cv2.resize(original_bgr, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
    else:
        vis = original_bgr.copy()

    pts = np.round(calib.marker_corners_orig * scale).astype(np.int32)
    cv2.polylines(vis, [pts], isClosed=True, color=(129, 185, 16), thickness=3, lineType=cv2.LINE_AA)

    corner_names = ["TL", "TR", "BR", "BL"]
    for i, pt in enumerate(pts):
        cv2.circle(vis, tuple(pt), 6, (206, 34, 126), -1, cv2.LINE_AA)
        cv2.putText(
            vis,
            corner_names[i],
            (int(pt[0]) + 8, int(pt[1]) - 6),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            (206, 34, 126),
            2,
            cv2.LINE_AA,
        )

    center = (int(pts[:, 0].mean()), max(30, int(pts[:, 1].min()) - 14))
    _draw_pill_label(
        vis,
        f"Detected {calib.dictionary_name} #{calib.marker_id} | Tilt ~{calib.estimated_tilt_deg:.1f} deg",
        center,
        bg_bgr=(27, 24, 24),
        font_scale=0.55,
        thickness=1,
    )
    return vis
