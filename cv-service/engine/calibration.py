"""
ArUco Marker Detection & Homography Perspective Rectification Engine.

Inspired by:
  - _refs/Object-Dimension-Detection-Computer-Vision-master/src/calibration.py
  - Extended with sub-pixel corner refinement, multi-dictionary auto-detection
    (DICT_4X4_50 & DICT_5X5_50), and full orthographic top-down cv2.warpPerspective
    rectification with horizon-safe bounds clamping for tilted iPhone 15 photos.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

import cv2
import numpy as np

SUPPORTED_DICTS: Dict[str, int] = {
    "DICT_4X4_50": cv2.aruco.DICT_4X4_50,
    "DICT_5X5_50": cv2.aruco.DICT_5X5_50,
}


@dataclass
class CalibrationResult:
    marker_id: int
    dictionary_name: str
    marker_size_mm: float
    marker_corners_orig: np.ndarray  # (4, 2) float32 in original image px
    marker_corners_rect: np.ndarray  # (4, 2) float32 in rectified image px
    homography_orig_to_mm: np.ndarray  # (3, 3) float64
    homography_orig_to_rect: np.ndarray  # (3, 3) float64
    px_per_mm: float
    rectified_width: int
    rectified_height: int
    world_origin_mm: Tuple[float, float]
    estimated_tilt_deg: float
    aspect_distortion_pct: float


def _build_detector(dict_name: str) -> cv2.aruco.ArucoDetector:
    aruco_dict = cv2.aruco.getPredefinedDictionary(SUPPORTED_DICTS[dict_name])
    params = cv2.aruco.DetectorParameters()
    # Tune for high-res phone photos with variable lighting & slight blur
    params.cornerRefinementMethod = cv2.aruco.CORNER_REFINE_SUBPIX
    params.cornerRefinementWinSize = 5
    params.cornerRefinementMaxIterations = 50
    params.cornerRefinementMinAccuracy = 0.01
    params.adaptiveThreshWinSizeMin = 5
    params.adaptiveThreshWinSizeMax = 45
    params.adaptiveThreshWinSizeStep = 8
    params.minMarkerPerimeterRate = 0.015
    params.maxMarkerPerimeterRate = 4.0
    params.polygonalApproxAccuracyRate = 0.04
    return cv2.aruco.ArucoDetector(aruco_dict, params)


def _refine_corners_subpix(gray: np.ndarray, corners: np.ndarray) -> np.ndarray:
    """Refine 4 marker corners to sub-pixel accuracy on grayscale image."""
    pts = corners.reshape(-1, 1, 2).astype(np.float32)
    criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 40, 0.001)
    try:
        refined = cv2.cornerSubPix(gray, pts, (5, 5), (-1, -1), criteria)
        return refined.reshape(4, 2).astype(np.float32)
    except cv2.error:
        return corners.reshape(4, 2).astype(np.float32)


def detect_aruco_marker(
    image_bgr: np.ndarray,
    dictionary_name: str = "AUTO",
    target_marker_id: Optional[int] = None,
) -> Optional[Tuple[np.ndarray, int, str]]:
    """
    Detect an ArUco marker in `image_bgr`.

    Tries full-res grayscale first; if not found on very large iPhone photos (>2400px),
    also attempts detection on a downscaled copy and maps corners back to full-res
    followed by sub-pixel corner refinement.
    """
    gray = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2GRAY)

    if dictionary_name == "AUTO" or dictionary_name not in SUPPORTED_DICTS:
        dicts_to_try = ["DICT_4X4_50", "DICT_5X5_50"]
    else:
        dicts_to_try = [dictionary_name]

    # Try full resolution and (if large) a scaled-down variant for wide adaptive kernels
    h, w = gray.shape[:2]
    scales: List[float] = [1.0]
    max_dim = max(h, w)
    if max_dim > 2200:
        scales.append(1600.0 / max_dim)
    if max_dim > 1200:
        scales.append(1000.0 / max_dim)

    for scale in scales:
        if scale == 1.0:
            test_gray = gray
        else:
            test_gray = cv2.resize(
                gray,
                (int(round(w * scale)), int(round(h * scale))),
                interpolation=cv2.INTER_AREA,
            )

        # Also test CLAHE-enhanced image if plain grayscale misses (glare/low contrast)
        clahe = cv2.createCLAHE(clipLimit=2.2, tileGridSize=(8, 8))
        candidates = [test_gray, clahe.apply(test_gray)]

        for img_variant in candidates:
            for d_name in dicts_to_try:
                detector = _build_detector(d_name)
                corners_list, ids, _ = detector.detectMarkers(img_variant)
                if ids is None or len(ids) == 0:
                    continue

                ids_flat = ids.flatten()
                chosen_idx = None
                if target_marker_id is not None:
                    matches = np.where(ids_flat == target_marker_id)[0]
                    if len(matches) > 0:
                        chosen_idx = int(matches[0])
                else:
                    # Pick the marker with largest area in pixels (most accurate homography)
                    areas = [cv2.contourArea(c.reshape(4, 2).astype(np.float32)) for c in corners_list]
                    chosen_idx = int(np.argmax(areas))

                if chosen_idx is None:
                    continue

                raw_corners = corners_list[chosen_idx].reshape(4, 2).astype(np.float32)
                if scale != 1.0:
                    raw_corners = raw_corners / float(scale)

                refined = _refine_corners_subpix(gray, raw_corners)
                return refined, int(ids_flat[chosen_idx]), d_name

    return None


def _estimate_tilt_metrics(marker_corners: np.ndarray) -> Tuple[float, float]:
    """
    Estimate perspective skew / camera tilt angle (degrees) and side-length
    aspect distortion (%) from the observed quadrilateral of a physical square.
    """
    pts = marker_corners.astype(np.float64)
    edges = [
        np.linalg.norm(pts[1] - pts[0]),  # top
        np.linalg.norm(pts[2] - pts[1]),  # right
        np.linalg.norm(pts[3] - pts[2]),  # bottom
        np.linalg.norm(pts[0] - pts[3]),  # left
    ]
    mean_edge = float(np.mean(edges)) + 1e-9
    distortion_pct = (max(edges) - min(edges)) / mean_edge * 100.0

    # Approximate foreshortening ratio from perpendicular edge averages
    horiz = (edges[0] + edges[2]) / 2.0
    vert = (edges[1] + edges[3]) / 2.0
    ratio = min(horiz, vert) / max(horiz, vert, 1e-9)
    ratio = max(0.0, min(1.0, ratio))
    foreshortening_deg = math.degrees(math.acos(ratio))

    # Also factor in trapezoidal convergence (top vs bottom, left vs right)
    trapezoid_ratio = min(edges[0], edges[2]) / max(edges[0], edges[2], 1e-9)
    trapezoid_ratio2 = min(edges[1], edges[3]) / max(edges[1], edges[3], 1e-9)
    conv_deg = math.degrees(math.acos(max(0.0, min(1.0, min(trapezoid_ratio, trapezoid_ratio2)))))

    estimated_tilt = round(max(foreshortening_deg, conv_deg * 0.85), 1)
    return estimated_tilt, round(distortion_pct, 1)


def _shift_homography_to_elevation(
    H_mm_to_orig: np.ndarray,
    img_w: int,
    img_h: int,
    elevation_mm: float,
) -> Optional[np.ndarray]:
    """
    Shift planar homography from table Z=0 up to `elevation_mm` toward the camera
    using approximate iPhone wide-lens pinhole intrinsics (K^-1 * H = lam [r1, r2, t]).
    Returns updated H_orig_to_mm at Z = elevation_mm, or None if elevation is zero/invalid.
    """
    if abs(elevation_mm) < 0.25:
        return None

    f = 0.88 * float(max(img_w, img_h))
    cx = float(img_w) * 0.5
    cy = float(img_h) * 0.5
    K = np.array([[f, 0.0, cx], [0.0, f, cy], [0.0, 0.0, 1.0]], dtype=np.float64)
    K_inv = np.linalg.inv(K)

    M = K_inv @ H_mm_to_orig
    n0 = float(np.linalg.norm(M[:, 0]))
    n1 = float(np.linalg.norm(M[:, 1]))
    lam = (n0 + n1) * 0.5
    if lam < 1e-9 or n0 < 1e-9 or n1 < 1e-9:
        return None

    r1 = M[:, 0] / n0
    r2 = M[:, 1] / n1
    t = M[:, 2] / lam
    if t[2] < 0:
        r1, r2, t = -r1, -r2, -t

    r3 = np.cross(r1, r2)
    sign = -1.0 if r3[2] > 0 else 1.0
    t_elev = t + sign * float(elevation_mm) * r3
    if t_elev[2] <= 20.0:
        return None

    H_elev_mm_to_orig = K @ np.column_stack([r1, r2, t_elev])
    try:
        return np.linalg.inv(H_elev_mm_to_orig)
    except np.linalg.LinAlgError:
        return None


def rectify_image_top_down(
    image_bgr: np.ndarray,
    marker_size_mm: float = 30.0,
    dictionary_name: str = "AUTO",
    target_marker_id: Optional[int] = None,
    max_output_dim: int = 1600,
    elevation_mm: float = 0.0,
) -> Tuple[Optional[np.ndarray], Optional[CalibrationResult]]:
    """
    Detect ArUco marker, compute Homography (cv2.getPerspectiveTransform),
    and warp the entire scene into a strictly orthographic top-down plane
    (cv2.warpPerspective) with uniform pixel-per-mm scale.

    Returns (rectified_bgr, CalibrationResult) or (None, None) if no marker found.
    """
    detection = detect_aruco_marker(
        image_bgr,
        dictionary_name=dictionary_name,
        target_marker_id=target_marker_id,
    )
    if detection is None:
        return None, None

    marker_corners, found_id, found_dict = detection
    s = float(marker_size_mm)

    # Standard ArUco corner order: TL, TR, BR, BL -> physical square in mm
    dst_mm = np.array(
        [
            [0.0, 0.0],
            [s, 0.0],
            [s, s],
            [0.0, s],
        ],
        dtype=np.float32,
    )

    H_orig_to_mm = cv2.getPerspectiveTransform(marker_corners, dst_mm)

    h_img, w_img = image_bgr.shape[:2]

    # Apply 3D height/parallax compensation if stone silhouette stands above paper (e.g. Tower)
    if abs(elevation_mm) >= 0.25:
        try:
            H_elev = _shift_homography_to_elevation(np.linalg.inv(H_orig_to_mm), w_img, h_img, elevation_mm)
            if H_elev is not None:
                H_orig_to_mm = H_elev
        except np.linalg.LinAlgError:
            pass

    # Sample perimeter of original image to determine valid world bounds safely
    # (prevents extreme perspective horizon blow-up at steep camera angles)
    xs = np.linspace(0, w_img - 1, 25)
    ys = np.linspace(0, h_img - 1, 25)
    grid_pts = []
    for x in xs:
        grid_pts.append([x, 0.0])
        grid_pts.append([x, float(h_img - 1)])
    for y in ys:
        grid_pts.append([0.0, y])
        grid_pts.append([float(w_img - 1), y])
    border_pts = np.array(grid_pts, dtype=np.float64)

    # Homogeneous projection so we can filter out points near/behind horizon
    ones = np.ones((border_pts.shape[0], 1), dtype=np.float64)
    hom_pts = np.hstack([border_pts, ones]) @ H_orig_to_mm.T

    marker_center_hom = np.array([marker_corners[:, 0].mean(), marker_corners[:, 1].mean(), 1.0])
    w_marker = float((marker_center_hom @ H_orig_to_mm.T)[2])

    valid_world = []
    # Clamp max physical tabletop extent around marker so steep angles don't explode canvas
    max_span_from_marker = max(350.0, s * 12.0)
    for row in hom_pts:
        w_val = row[2]
        if w_marker > 0 and w_val < 0.20 * w_marker:
            continue
        if w_marker < 0 and w_val > 0.20 * w_marker:
            continue
        if abs(w_val) < 1e-6:
            continue
        wx = row[0] / w_val
        wy = row[1] / w_val
        if abs(wx - s / 2.0) <= max_span_from_marker and abs(wy - s / 2.0) <= max_span_from_marker:
            valid_world.append([wx, wy])

    # Always include the marker itself with generous margin
    valid_world.extend(dst_mm.tolist())
    world_arr = np.array(valid_world, dtype=np.float64)

    min_x = float(np.min(world_arr[:, 0]))
    max_x = float(np.max(world_arr[:, 0]))
    min_y = float(np.min(world_arr[:, 1]))
    max_y = float(np.max(world_arr[:, 1]))

    # Add small 4mm padding so edges aren't clipped
    pad_mm = max(3.0, s * 0.1)
    min_x -= pad_mm
    min_y -= pad_mm
    max_x += pad_mm
    max_y += pad_mm

    world_w_mm = max(max_x - min_x, s * 2.0)
    world_h_mm = max(max_y - min_y, s * 2.0)

    # Determine native marker resolution (px/mm) in original image so we don't needlessly over-upsample
    marker_edge_px = float(
        np.mean(
            [
                np.linalg.norm(marker_corners[1] - marker_corners[0]),
                np.linalg.norm(marker_corners[2] - marker_corners[1]),
                np.linalg.norm(marker_corners[3] - marker_corners[2]),
                np.linalg.norm(marker_corners[0] - marker_corners[3]),
            ]
        )
    )
    native_px_per_mm = marker_edge_px / s

    # Target crisp orthographic output capped at max_output_dim on longest side
    fit_px_per_mm = float(max_output_dim) / max(world_w_mm, world_h_mm)
    px_per_mm = min(fit_px_per_mm, max(native_px_per_mm * 1.25, 4.0))
    px_per_mm = max(px_per_mm, 1.5)  # floor for safety

    out_w = int(round(world_w_mm * px_per_mm))
    out_h = int(round(world_h_mm * px_per_mm))

    # Clamp dimensions strictly
    if max(out_w, out_h) > max_output_dim:
        scale_down = float(max_output_dim) / float(max(out_w, out_h))
        px_per_mm *= scale_down
        out_w = int(round(world_w_mm * px_per_mm))
        out_h = int(round(world_h_mm * px_per_mm))

    out_w = max(out_w, 128)
    out_h = max(out_h, 128)

    # Compose shift + uniform scale homography: rect_px = (mm - origin_mm) * px_per_mm
    T_scale = np.array(
        [
            [px_per_mm, 0.0, -min_x * px_per_mm],
            [0.0, px_per_mm, -min_y * px_per_mm],
            [0.0, 0.0, 1.0],
        ],
        dtype=np.float64,
    )
    H_orig_to_rect = T_scale @ H_orig_to_mm

    rectified = cv2.warpPerspective(
        image_bgr,
        H_orig_to_rect,
        (out_w, out_h),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(245, 245, 245),
    )

    marker_corners_rect = cv2.perspectiveTransform(
        marker_corners.reshape(-1, 1, 2), H_orig_to_rect
    ).reshape(4, 2)

    tilt_deg, distortion_pct = _estimate_tilt_metrics(marker_corners)

    result = CalibrationResult(
        marker_id=found_id,
        dictionary_name=found_dict,
        marker_size_mm=s,
        marker_corners_orig=marker_corners,
        marker_corners_rect=marker_corners_rect.astype(np.float32),
        homography_orig_to_mm=H_orig_to_mm,
        homography_orig_to_rect=H_orig_to_rect,
        px_per_mm=float(px_per_mm),
        rectified_width=out_w,
        rectified_height=out_h,
        world_origin_mm=(min_x, min_y),
        estimated_tilt_deg=tilt_deg,
        aspect_distortion_pct=distortion_pct,
    )

    return rectified, result
