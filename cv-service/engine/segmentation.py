"""
Stone Segmentation Engine on Homography-Rectified Top-Down Images.

Supports three modes:
  1. `auto_grabcut` (Default): Background LAB color model + Adaptive Edge fusion
     + GrabCut foreground refinement. Excels on crystals, rough minerals, towers,
     spheres, and colored stones with soft shadows.
  2. `adaptive_contour`: Fast lightweight LAB contrast + Adaptive Threshold +
     Morphological contour extraction (evolved from Repo #2).
  3. `sam`: Optional SAM / MobileSAM backend (evolved from Repo #1) when local
     weights & torch/mobile_sam are installed; gracefully falls back to
     `auto_grabcut` with a clear status flag if weights are not installed.

Also provides interactive `segment_stone_at_point()` for tap-to-select a stone
when multiple items or translucent glare appear in the frame.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from typing import List, Optional, Tuple

import cv2
import numpy as np


@dataclass
class SegmentedObject:
    mask: np.ndarray  # uint8 binary mask (0 or 255), HxW
    contour: np.ndarray  # Nx1x2 int32 contour
    area_px: float
    confidence: float
    method_used: str


def build_marker_exclusion_mask(
    shape_hw: Tuple[int, int],
    marker_corners_rect: np.ndarray,
    px_per_mm: float,
    marker_size_mm: float,
    extra_pad_ratio: float = 0.28,
) -> np.ndarray:
    """
    Build a uint8 mask (255 = excluded marker + white quiet-zone paper area)
    so the ArUco marker card itself is never mistakenly segmented as a stone.
    """
    h, w = shape_hw
    excl = np.zeros((h, w), dtype=np.uint8)

    pts = marker_corners_rect.astype(np.float32)
    center = pts.mean(axis=0)

    # Expand marker polygon outward to cover the white quiet-zone border around the printed marker
    expanded = center + (pts - center) * (1.0 + extra_pad_ratio * 2.0)
    poly = np.round(expanded).astype(np.int32)
    cv2.fillPoly(excl, [poly], 255)

    # Also detect if the marker is printed on a bright white rectangular paper card
    # by slightly dilating by ~4mm
    dilate_px = max(5, int(round(4.0 * px_per_mm)))
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (dilate_px, dilate_px))
    excl = cv2.dilate(excl, kernel, iterations=1)
    return excl


def _build_valid_warped_mask(image_bgr: np.ndarray) -> np.ndarray:
    """
    Identify pixels inside the warped photo (excluding constant-fill border padding
    from warpPerspective).
    """
    # Border fill color in calibration.py is (245, 245, 245)
    diff = np.abs(image_bgr.astype(np.int16) - np.array([245, 245, 245], dtype=np.int16))
    is_exact_fill = np.all(diff == 0, axis=2)
    # Only consider border-connected fill regions as out-of-frame
    fill_u8 = (is_exact_fill.astype(np.uint8)) * 255
    h, w = fill_u8.shape
    flood = fill_u8.copy()
    mask_ff = np.zeros((h + 2, w + 2), dtype=np.uint8)
    for x in range(0, w, max(1, w // 20)):
        if flood[0, x] == 255:
            cv2.floodFill(flood, mask_ff, (x, 0), 128)
        if flood[h - 1, x] == 255:
            cv2.floodFill(flood, mask_ff, (x, h - 1), 128)
    for y in range(0, h, max(1, h // 20)):
        if flood[y, 0] == 255:
            cv2.floodFill(flood, mask_ff, (0, y), 128)
        if flood[y, w - 1] == 255:
            cv2.floodFill(flood, mask_ff, (w - 1, y), 128)

    valid = np.where(flood == 128, 0, 255).astype(np.uint8)
    # Erode slightly to eliminate warp boundary seam artifacts
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9))
    valid = cv2.erode(valid, kernel, iterations=1)
    return valid


def _estimate_background_lab(
    lab_img: np.ndarray,
    valid_mask: np.ndarray,
    marker_excl: np.ndarray,
) -> Tuple[np.ndarray, np.ndarray]:
    """
    Estimate dominant tabletop/paper surface color & spread in CIELAB space.
    Prioritizes the clean halo ring immediately surrounding the ArUco marker card
    so outer frame borders (e.g., green cutting mats or wooden desks outside an A4
    sheet) do not pollute background statistics.
    """
    # Sample a halo outside the marker exclusion box (surface right next to marker)
    halo_outer = cv2.dilate(marker_excl, cv2.getStructuringElement(cv2.MORPH_RECT, (85, 85)))
    halo = cv2.subtract(halo_outer, marker_excl)
    halo = cv2.bitwise_and(halo, valid_mask)
    halo = cv2.bitwise_and(halo, cv2.bitwise_not(marker_excl))

    ys, xs = np.where(halo > 0)
    if len(ys) < 300:
        eroded = cv2.erode(valid_mask, cv2.getStructuringElement(cv2.MORPH_RECT, (45, 45)))
        ring = cv2.subtract(valid_mask, eroded)
        fallback_mask = cv2.bitwise_and(ring, cv2.bitwise_not(marker_excl))
        ys, xs = np.where(fallback_mask > 0)
    if len(ys) < 100:
        ys, xs = np.where(cv2.bitwise_and(valid_mask, cv2.bitwise_not(marker_excl)) > 0)

    samples = lab_img[ys, xs].astype(np.float32)
    median_lab = np.median(samples, axis=0)
    mad_lab = np.median(np.abs(samples - median_lab), axis=0) + 1e-3
    # Cap std so dappled sunlight streaks on paper never blind stone segmentation
    std_est = np.clip(
        mad_lab * 1.4826,
        np.array([6.0, 3.5, 3.5], dtype=np.float32),
        np.array([22.0, 14.0, 14.0], dtype=np.float32),
    )
    return median_lab, std_est


def _extract_candidates_adaptive(
    image_bgr: np.ndarray,
    valid_mask: np.ndarray,
    marker_excl: np.ndarray,
    px_per_mm: float,
    sensitivity: float = 0.5,
) -> np.ndarray:
    """
    Combine CIELAB background deviation (color + luminance) with adaptive Canny/edge
    envelope to create a clean foreground probability/binary map.
    sensitivity in [0.1, 1.0]: higher = picks up fainter/translucent stones.
    """
    blurred = cv2.bilateralFilter(image_bgr, d=7, sigmaColor=35, sigmaSpace=35)
    lab = cv2.cvtColor(blurred, cv2.COLOR_BGR2LAB).astype(np.float32)

    bg_med, bg_std = _estimate_background_lab(lab, valid_mask, marker_excl)

    # Weighted Delta-E distance from background:
    # Emphasize chroma (a, b) higher than L so cast shadows on white/gray mat
    # don't dominate over real stone color!
    L_chan = lab[:, :, 0]
    a_chan = lab[:, :, 1]
    b_chan = lab[:, :, 2]

    dL = np.abs(L_chan - bg_med[0]) / max(bg_std[0] * 1.35, 10.0)
    da = np.abs(a_chan - bg_med[1]) / max(bg_std[1] * 0.85, 4.5)
    db = np.abs(b_chan - bg_med[2]) / max(bg_std[2] * 0.85, 4.5)

    dist_map = np.sqrt((dL * 0.78) ** 2 + (da * 1.45) ** 2 + (db * 1.45) ** 2)

    # Sensitivity maps [0.1 .. 1.0] -> threshold [4.6 .. 2.1]
    thresh = 4.85 - 2.75 * float(np.clip(sensitivity, 0.1, 1.0))
    color_fg = (dist_map > thresh).astype(np.uint8) * 255

    # Cast-shadow suppression: on light neutral paper/mat, moderately darkened neutral pixels
    # with low chroma deviation and low edge gradient are cast shadows, not stone body
    chroma_diff = np.sqrt((a_chan - bg_med[1]) ** 2 + (b_chan - bg_med[2]) ** 2)
    is_light_bg = (bg_med[0] > 145.0) and (abs(bg_med[1] - 128.0) < 14.0) and (abs(bg_med[2] - 128.0) < 14.0)
    if is_light_bg:
        gray_tmp = cv2.cvtColor(blurred, cv2.COLOR_BGR2GRAY)
        gx = cv2.Sobel(gray_tmp, cv2.CV_32F, 1, 0, ksize=3)
        gy = cv2.Sobel(gray_tmp, cv2.CV_32F, 0, 1, ksize=3)
        grad = cv2.magnitude(gx, gy)
        lum_ratio = L_chan / max(float(bg_med[0]), 1.0)
        shadow_mask = (lum_ratio > 0.56) & (lum_ratio < 0.96) & (chroma_diff < 11.0) & (grad < 45.0)
        color_fg[shadow_mask] = 0

    # Edge-assisted mask (helps catch translucent / clear quartz crystals with crisp rims!)
    gray = cv2.cvtColor(blurred, cv2.COLOR_BGR2GRAY)
    v = float(np.median(gray[valid_mask > 0])) if np.any(valid_mask > 0) else 128.0
    sigma = 0.38 - 0.16 * float(np.clip(sensitivity, 0.1, 1.0))
    lower = int(max(15, (1.0 - sigma) * v * 0.5))
    upper = int(min(240, (1.0 + sigma) * v * 0.95))
    edges = cv2.Canny(gray, lower, upper)
    edges = cv2.bitwise_and(edges, valid_mask)
    edges = cv2.bitwise_and(edges, cv2.bitwise_not(marker_excl))

    close_k = max(5, int(round(1.8 * px_per_mm)) | 1)
    close_k = min(close_k, 17)
    edges_closed = cv2.morphologyEx(
        edges,
        cv2.MORPH_CLOSE,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (close_k, close_k)),
        iterations=2,
    )

    # Fill closed edge loops into solid regions
    edge_filled = np.zeros_like(edges_closed)
    edge_contours, _ = cv2.findContours(edges_closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    min_edge_area = max(35.0, (4.0 * px_per_mm) ** 2)
    for c in edge_contours:
        if cv2.contourArea(c) >= min_edge_area:
            cv2.drawContours(edge_filled, [c], -1, 255, thickness=cv2.FILLED)

    # Fuse color difference & filled edges
    combined = cv2.bitwise_or(color_fg, edge_filled)
    combined = cv2.bitwise_and(combined, valid_mask)
    combined = cv2.bitwise_and(combined, cv2.bitwise_not(marker_excl))

    # Morphological cleanup: remove dust speckles, close small specular highlights inside stones
    open_k = max(3, int(round(0.9 * px_per_mm)) | 1)
    open_k = min(open_k, 11)
    morph_close_k = max(5, int(round(2.2 * px_per_mm)) | 1)
    morph_close_k = min(morph_close_k, 21)

    cleaned = cv2.morphologyEx(
        combined,
        cv2.MORPH_OPEN,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (open_k, open_k)),
    )
    cleaned = cv2.morphologyEx(
        cleaned,
        cv2.MORPH_CLOSE,
        cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (morph_close_k, morph_close_k)),
        iterations=2,
    )

    # Fill interior holes (bright specular reflections on polished crystal surfaces!)
    contours, _ = cv2.findContours(cleaned, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    filled = np.zeros_like(cleaned)
    for c in contours:
        cv2.drawContours(filled, [c], -1, 255, thickness=cv2.FILLED)

    return filled


def _refine_mask_with_grabcut(
    image_bgr: np.ndarray,
    rough_mask: np.ndarray,
    valid_mask: np.ndarray,
    marker_excl: np.ndarray,
    bbox_xywh: Tuple[int, int, int, int],
) -> np.ndarray:
    """
    Refine a single stone candidate mask using GrabCut initialized from the
    eroded core (definite FG) and dilated halo (probable BG), running on a
    tight ROI crop for speed (<80ms) and crisp sub-mm boundary fidelity.
    """
    h, w = image_bgr.shape[:2]
    x, y, bw, bh = bbox_xywh
    pad = max(18, int(round(max(bw, bh) * 0.25)))
    x0 = max(0, x - pad)
    y0 = max(0, y - pad)
    x1 = min(w, x + bw + pad)
    y1 = min(h, y + bh + pad)

    roi_img = image_bgr[y0:y1, x0:x1]
    roi_rough = rough_mask[y0:y1, x0:x1]
    roi_valid = valid_mask[y0:y1, x0:x1]
    roi_excl = marker_excl[y0:y1, x0:x1]

    if roi_img.shape[0] < 16 or roi_img.shape[1] < 16:
        return rough_mask

    # Downscale very large ROIs during GrabCut for fast execution, then upsample mask
    rh, rw = roi_img.shape[:2]
    scale = 1.0
    if max(rh, rw) > 420:
        scale = 420.0 / float(max(rh, rw))
        work_img = cv2.resize(roi_img, (int(rw * scale), int(rh * scale)), interpolation=cv2.INTER_AREA)
        work_rough = cv2.resize(roi_rough, (int(rw * scale), int(rh * scale)), interpolation=cv2.INTER_NEAREST)
        work_valid = cv2.resize(roi_valid, (int(rw * scale), int(rh * scale)), interpolation=cv2.INTER_NEAREST)
        work_excl = cv2.resize(roi_excl, (int(rw * scale), int(rh * scale)), interpolation=cv2.INTER_NEAREST)
    else:
        work_img = roi_img
        work_rough = roi_rough
        work_valid = roi_valid
        work_excl = roi_excl

    gc_mask = np.full(work_rough.shape, cv2.GC_PR_BGD, dtype=np.uint8)

    k_erode = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (7, 7))
    k_dilate = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (11, 11))
    sure_fg = cv2.erode(work_rough, k_erode, iterations=1)
    prob_fg = cv2.dilate(work_rough, k_dilate, iterations=1)

    gc_mask[prob_fg > 0] = cv2.GC_PR_FGD
    gc_mask[sure_fg > 0] = cv2.GC_FGD
    gc_mask[(work_valid == 0) | (work_excl > 0)] = cv2.GC_BGD

    # Ensure both FG and BG pixels exist before calling GrabCut
    has_fg = np.any((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD))
    has_bg = np.any((gc_mask == cv2.GC_BGD) | (gc_mask == cv2.GC_PR_BGD))
    if not (has_fg and has_bg):
        return rough_mask

    bgd_model = np.zeros((1, 65), np.float64)
    fgd_model = np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(work_img, gc_mask, None, bgd_model, fgd_model, 3, cv2.GC_INIT_WITH_MASK)
    except cv2.error:
        return rough_mask

    refined_work = np.where(
        (gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 255, 0
    ).astype(np.uint8)

    # Sanity guard: if GrabCut collapsed or exploded relative to rough mask, keep rough mask
    rough_area = float(np.count_nonzero(work_rough))
    ref_area = float(np.count_nonzero(refined_work))
    if ref_area < rough_area * 0.35 or ref_area > rough_area * 2.2:
        return rough_mask

    if scale != 1.0:
        refined_roi = cv2.resize(refined_work, (rw, rh), interpolation=cv2.INTER_LINEAR)
        refined_roi = (refined_roi > 127).astype(np.uint8) * 255
    else:
        refined_roi = refined_work

    out = np.zeros((h, w), dtype=np.uint8)
    out[y0:y1, x0:x1] = refined_roi
    out = cv2.bitwise_and(out, valid_mask)
    out = cv2.bitwise_and(out, cv2.bitwise_not(marker_excl))
    return out


def _try_sam_segment(
    image_bgr: np.ndarray,
    box_xyxy: Tuple[int, int, int, int],
) -> Optional[np.ndarray]:
    """
    Optional SAM / MobileSAM hook mirroring Repo #1 (pipeline.py).
    Activates automatically if `mobile_sam` or `segment_anything` and a checkpoint
    file exist under `cv-service/weights/`. Returns None otherwise.
    """
    weights_dir = os.path.join(os.path.dirname(os.path.dirname(__file__)), "weights")
    mobile_ckpt = os.path.join(weights_dir, "mobile_sam.pt")
    sam_ckpt = os.path.join(weights_dir, "sam_vit_b_01ec64.pth")

    try:
        if os.path.isfile(mobile_ckpt):
            from mobile_sam import SamPredictor, sam_model_registry  # type: ignore

            sam = sam_model_registry["vit_t"](checkpoint=mobile_ckpt)
            sam.eval()
            predictor = SamPredictor(sam)
        elif os.path.isfile(sam_ckpt):
            from segment_anything import SamPredictor, sam_model_registry  # type: ignore

            sam = sam_model_registry["vit_b"](checkpoint=sam_ckpt)
            sam.eval()
            predictor = SamPredictor(sam)
        else:
            return None

        rgb = cv2.cvtColor(image_bgr, cv2.COLOR_BGR2RGB)
        predictor.set_image(rgb)
        masks, _, _ = predictor.predict(
            box=np.array(box_xyxy, dtype=np.float32),
            multimask_output=False,
        )
        return (masks[0].astype(np.uint8)) * 255
    except Exception:
        return None


def segment_stones(
    rectified_bgr: np.ndarray,
    marker_corners_rect: np.ndarray,
    px_per_mm: float,
    marker_size_mm: float,
    mode: str = "auto_grabcut",
    sensitivity: float = 0.5,
    max_objects: int = 5,
) -> Tuple[List[SegmentedObject], str]:
    """
    Segment stone(s) on the rectified top-down image.

    Returns (objects_sorted_by_relevance, actual_method_label).
    """
    h, w = rectified_bgr.shape[:2]
    valid_mask = _build_valid_warped_mask(rectified_bgr)
    marker_excl = build_marker_exclusion_mask(
        (h, w), marker_corners_rect, px_per_mm, marker_size_mm
    )

    rough_fg = _extract_candidates_adaptive(
        rectified_bgr,
        valid_mask,
        marker_excl,
        px_per_mm,
        sensitivity=sensitivity,
    )

    contours, _ = cv2.findContours(rough_fg, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)

    # Filter out noise (< 5mm x 5mm) and huge background blobs (> 55% of valid area)
    valid_area = float(np.count_nonzero(valid_mask))
    min_stone_area_px = max(80.0, (5.0 * px_per_mm) ** 2 * 0.55)
    max_stone_area_px = valid_area * 0.55

    # Marker center for gentle proximity preference (stones are placed near the marker)
    m_center = marker_corners_rect.mean(axis=0)
    diag_px = float(np.hypot(w, h)) + 1e-6

    candidates = []
    for cnt in contours:
        area = float(cv2.contourArea(cnt))
        if area < min_stone_area_px or area > max_stone_area_px:
            continue

        x, y, bw, bh = cv2.boundingRect(cnt)
        # Reject extreme thin artifacts (e.g. table seam line, aspect > 12:1)
        aspect = max(bw, bh) / max(1.0, float(min(bw, bh)))
        if aspect > 12.0:
            continue

        # Reject contours touching >40% of image border (usually background shadow/table edge)
        border_touch = (
            (x <= 4) + (y <= 4) + (x + bw >= w - 4) + (y + bh >= h - 4)
        )
        if border_touch >= 2 and area > valid_area * 0.2:
            continue

        # Score: larger solid stone near center/marker scores highest
        M = cv2.moments(cnt)
        cx = M["m10"] / M["m00"] if M["m00"] > 0 else x + bw / 2.0
        cy = M["m01"] / M["m00"] if M["m00"] > 0 else y + bh / 2.0
        dist_norm = float(np.hypot(cx - m_center[0], cy - m_center[1])) / diag_px
        hull_area = float(cv2.contourArea(cv2.convexHull(cnt))) + 1e-6
        solidity = area / hull_area

        score = area * (0.65 + 0.35 * solidity) * (1.15 - 0.3 * min(dist_norm, 1.0))
        candidates.append((score, cnt, (x, y, bw, bh), solidity))

    candidates.sort(key=lambda item: item[0], reverse=True)
    candidates = candidates[:max_objects]

    actual_method = mode
    results: List[SegmentedObject] = []

    for _, cnt, bbox, solidity in candidates:
        cand_mask = np.zeros((h, w), dtype=np.uint8)
        cv2.drawContours(cand_mask, [cnt], -1, 255, thickness=cv2.FILLED)
        method_used = mode

        if mode == "sam":
            x, y, bw, bh = bbox
            sam_mask = _try_sam_segment(rectified_bgr, (x, y, x + bw, y + bh))
            if sam_mask is not None and np.count_nonzero(sam_mask) > min_stone_area_px * 0.5:
                cand_mask = cv2.bitwise_and(sam_mask, valid_mask)
                cand_mask = cv2.bitwise_and(cand_mask, cv2.bitwise_not(marker_excl))
                method_used = "sam"
            else:
                cand_mask = _refine_mask_with_grabcut(
                    rectified_bgr, cand_mask, valid_mask, marker_excl, bbox
                )
                method_used = "auto_grabcut_fallback"
                actual_method = "auto_grabcut_fallback"
        elif mode == "auto_grabcut":
            cand_mask = _refine_mask_with_grabcut(
                rectified_bgr, cand_mask, valid_mask, marker_excl, bbox
            )
            method_used = "auto_grabcut"
        else:
            method_used = "adaptive_contour"

        # Extract final clean largest contour from refined mask
        final_cnts, _ = cv2.findContours(cand_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if not final_cnts:
            continue
        best_cnt = max(final_cnts, key=cv2.contourArea)
        final_area = float(cv2.contourArea(best_cnt))
        if final_area < min_stone_area_px * 0.6:
            continue

        clean_mask = np.zeros((h, w), dtype=np.uint8)
        cv2.drawContours(clean_mask, [best_cnt], -1, 255, thickness=cv2.FILLED)

        confidence = float(np.clip(0.55 + 0.4 * solidity, 0.5, 0.99))
        results.append(
            SegmentedObject(
                mask=clean_mask,
                contour=best_cnt,
                area_px=final_area,
                confidence=round(confidence, 2),
                method_used=method_used,
            )
        )

    return results, actual_method


def segment_stone_at_point(
    rectified_bgr: np.ndarray,
    marker_corners_rect: np.ndarray,
    px_per_mm: float,
    marker_size_mm: float,
    seed_xy: Tuple[float, float],
    radius_mm: float = 45.0,
) -> Optional[SegmentedObject]:
    """
    Interactive tap-to-segment: given a user click (x, y) on the rectified image,
    run localized GrabCut centered around the tapped point to isolate that exact stone.
    """
    h, w = rectified_bgr.shape[:2]
    sx = int(round(np.clip(seed_xy[0], 0, w - 1)))
    sy = int(round(np.clip(seed_xy[1], 0, h - 1)))

    valid_mask = _build_valid_warped_mask(rectified_bgr)
    marker_excl = build_marker_exclusion_mask(
        (h, w), marker_corners_rect, px_per_mm, marker_size_mm
    )

    # First check if the tapped point lands on a background-contrasted foreground blob
    # (handles shiny specular highlights and multi-color banded crystals accurately!)
    rough_fg = _extract_candidates_adaptive(
        rectified_bgr, valid_mask, marker_excl, px_per_mm, sensitivity=0.6
    )
    num_fg, fg_labels = cv2.connectedComponents(rough_fg)
    hit_label = int(fg_labels[sy, sx])
    if hit_label > 0:
        blob_mask = np.where(fg_labels == hit_label, 255, 0).astype(np.uint8)
        cnts, _ = cv2.findContours(blob_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        if cnts:
            best = max(cnts, key=cv2.contourArea)
            bbox = cv2.boundingRect(best)
            refined = _refine_mask_with_grabcut(
                rectified_bgr, blob_mask, valid_mask, marker_excl, bbox
            )
            r_cnts, _ = cv2.findContours(refined, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            if r_cnts:
                final_cnt = max(r_cnts, key=cv2.contourArea)
                area = float(cv2.contourArea(final_cnt))
                if area >= 40.0:
                    clean_mask = np.zeros((h, w), dtype=np.uint8)
                    cv2.drawContours(clean_mask, [final_cnt], -1, 255, thickness=cv2.FILLED)
                    return SegmentedObject(
                        mask=clean_mask,
                        contour=final_cnt,
                        area_px=area,
                        confidence=0.94,
                        method_used="point_grabcut",
                    )

    # Fallback: localized GrabCut seeded around the tapped point for low-contrast stones
    box_half = int(round(max(25.0, radius_mm * px_per_mm)))
    x0 = max(0, sx - box_half)
    y0 = max(0, sy - box_half)
    x1 = min(w, sx + box_half)
    y1 = min(h, sy + box_half)

    roi_img = rectified_bgr[y0:y1, x0:x1]
    roi_valid = valid_mask[y0:y1, x0:x1]
    roi_excl = marker_excl[y0:y1, x0:x1]

    rh, rw = roi_img.shape[:2]
    if rh < 20 or rw < 20:
        return None

    # Local LAB similarity around clicked stone pixel to seed GrabCut
    lab_roi = cv2.cvtColor(cv2.bilateralFilter(roi_img, 7, 35, 35), cv2.COLOR_BGR2LAB).astype(np.float32)
    lx, ly = sx - x0, sy - y0
    patch = lab_roi[max(0, ly - 4):min(rh, ly + 5), max(0, lx - 4):min(rw, lx + 5)]
    seed_lab = np.median(patch.reshape(-1, 3), axis=0)

    # Background border of ROI
    border = np.concatenate([
        lab_roi[0, :], lab_roi[-1, :], lab_roi[:, 0], lab_roi[:, -1]
    ], axis=0)
    bg_lab = np.median(border, axis=0)

    d_seed = np.linalg.norm(lab_roi - seed_lab, axis=2)
    d_bg = np.linalg.norm(lab_roi - bg_lab, axis=2)

    gc_mask = np.full((rh, rw), cv2.GC_PR_BGD, dtype=np.uint8)
    gc_mask[d_seed < d_bg * 0.9] = cv2.GC_PR_FGD

    # Definite foreground small disk at clicked point
    fg_r = max(4, int(round(3.0 * px_per_mm)))
    cv2.circle(gc_mask, (lx, ly), fg_r, int(cv2.GC_FGD), -1)

    # Definite background on ROI outer edge + excluded regions
    gc_mask[0:4, :] = cv2.GC_BGD
    gc_mask[-4:, :] = cv2.GC_BGD
    gc_mask[:, 0:4] = cv2.GC_BGD
    gc_mask[:, -4:] = cv2.GC_BGD
    gc_mask[(roi_valid == 0) | (roi_excl > 0)] = cv2.GC_BGD

    bgd_model = np.zeros((1, 65), np.float64)
    fgd_model = np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(roi_img, gc_mask, None, bgd_model, fgd_model, 4, cv2.GC_INIT_WITH_MASK)
    except cv2.error:
        return None

    fg_roi = np.where((gc_mask == cv2.GC_FGD) | (gc_mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)

    # Keep only the connected component containing the clicked point
    num_labels, labels = cv2.connectedComponents(fg_roi)
    clicked_label = int(labels[ly, lx])
    if clicked_label == 0:
        return None

    stone_roi = np.where(labels == clicked_label, 255, 0).astype(np.uint8)
    full_mask = np.zeros((h, w), dtype=np.uint8)
    full_mask[y0:y1, x0:x1] = stone_roi

    cnts, _ = cv2.findContours(full_mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    if not cnts:
        return None
    best_cnt = max(cnts, key=cv2.contourArea)
    area = float(cv2.contourArea(best_cnt))
    if area < 40.0:
        return None

    clean_mask = np.zeros((h, w), dtype=np.uint8)
    cv2.drawContours(clean_mask, [best_cnt], -1, 255, thickness=cv2.FILLED)

    return SegmentedObject(
        mask=clean_mask,
        contour=best_cnt,
        area_px=area,
        confidence=0.92,
        method_used="point_grabcut",
    )
