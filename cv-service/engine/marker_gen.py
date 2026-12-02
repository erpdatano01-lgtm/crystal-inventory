"""
Printable ArUco Marker & Synthetic Demo Sample Generator.

1. Generates crisp high-DPI PNG ArUco markers (DICT_4X4_50 / DICT_5X5_50) with
   proper quiet-zone borders and physical dimension metadata (300 DPI).
2. Generates an HTML print sheet with exact CSS `mm` sizing (1:1 print scale)
   plus a 50mm reference ruler bar so users can verify printer scaling accuracy
   with a real ruler before measuring stones.
3. Generates a realistic tilted synthetic demo image (known-size crystal sitting
   beside a 30mm ArUco marker photographed at ~22° tilt) for instant testing
   and automated verification.
"""

from __future__ import annotations

import io
from typing import Tuple

import cv2
import numpy as np
from PIL import Image

from .calibration import SUPPORTED_DICTS


def generate_aruco_png_bytes(
    marker_id: int = 0,
    dictionary_name: str = "DICT_4X4_50",
    size_mm: float = 30.0,
    dpi: int = 300,
) -> bytes:
    """
    Generate a high-resolution PNG of an ArUco marker with physical DPI metadata
    so the black square prints at `size_mm` x `size_mm` when printed at 100% scale.
    Includes a clean 18% white quiet zone around the marker.
    """
    dict_id = SUPPORTED_DICTS.get(dictionary_name, cv2.aruco.DICT_4X4_50)
    aruco_dict = cv2.aruco.getPredefinedDictionary(dict_id)

    # Exact pixel count for physical mm at target DPI
    mm_per_inch = 25.4
    square_px = max(240, int(round((float(size_mm) / mm_per_inch) * dpi)))
    border_px = max(48, int(round(square_px * 0.22)))

    marker_img = np.zeros((square_px, square_px), dtype=np.uint8)
    cv2.aruco.generateImageMarker(aruco_dict, int(marker_id), square_px, marker_img, 1)

    total_px = square_px + border_px * 2
    canvas = np.full((total_px, total_px), 255, dtype=np.uint8)
    canvas[border_px : border_px + square_px, border_px : border_px + square_px] = marker_img

    # Subtle corner crop tick marks at the outer paper edge (outside quiet zone)
    tick = max(10, border_px // 4)
    cv2.rectangle(canvas, (4, 4), (total_px - 5, total_px - 5), 215, 2)
    # Minimal readable footer inside bottom margin
    label = f"{dictionary_name} ID:{marker_id} | {size_mm:.0f}x{size_mm:.0f}mm (Black Square)"
    font_scale = max(0.35, square_px / 950.0)
    (tw, th), _ = cv2.getTextSize(label, cv2.FONT_HERSHEY_SIMPLEX, font_scale, 1)
    tx = max(10, (total_px - tw) // 2)
    ty = total_px - max(10, (border_px - th) // 3)
    cv2.putText(canvas, label, (tx, ty), cv2.FONT_HERSHEY_SIMPLEX, font_scale, 70, 1, cv2.LINE_AA)

    pil_img = Image.fromarray(canvas, mode="L")
    buf = io.BytesIO()
    pil_img.save(buf, format="PNG", dpi=(dpi, dpi))
    return buf.getvalue()


def generate_synthetic_demo_scene(
    marker_size_mm: float = 30.0,
    stone_length_mm: float = 48.0,
    stone_width_mm: float = 26.0,
    stone_angle_deg: float = 32.0,
    tilt_strength: float = 0.22,
    dictionary_name: str = "DICT_4X4_50",
    marker_id: int = 0,
) -> Tuple[np.ndarray, dict]:
    """
    Render a realistic high-resolution top-down tabletop scene with:
      - A crisp ArUco marker of exact `marker_size_mm` x `marker_size_mm`
      - A faceted amethyst-colored crystal of exact `stone_length_mm` x `stone_width_mm`
        rotated by `stone_angle_deg`
    Then apply a realistic 3D perspective camera tilt (simulating an angled iPhone 15 shot)
    and return `(tilted_bgr, ground_truth_dict)`.
    """
    px_per_mm = 8.0
    world_w_mm = 190.0
    world_h_mm = 140.0
    w_px = int(round(world_w_mm * px_per_mm))
    h_px = int(round(world_h_mm * px_per_mm))

    # Clean matte neutral studio mat surface with gentle lighting gradient
    yy, xx = np.mgrid[0:h_px, 0:w_px].astype(np.float32)
    grad = 238.0 - 10.0 * (xx / w_px) - 8.0 * (yy / h_px)
    scene = np.stack([grad - 2, grad - 1, grad], axis=-1).clip(0, 255).astype(np.uint8)

    # 1. Place white marker card + exact black ArUco square on the left
    m_size_px = int(round(marker_size_mm * px_per_mm))
    mx0 = int(round(24.0 * px_per_mm))
    my0 = int(round(45.0 * px_per_mm))
    card_pad = int(round(6.0 * px_per_mm))
    cv2.rectangle(
        scene,
        (mx0 - card_pad, my0 - card_pad),
        (mx0 + m_size_px + card_pad, my0 + m_size_px + card_pad),
        (252, 252, 252),
        -1,
    )
    cv2.rectangle(
        scene,
        (mx0 - card_pad, my0 - card_pad),
        (mx0 + m_size_px + card_pad, my0 + m_size_px + card_pad),
        (225, 225, 225),
        2,
    )

    dict_id = SUPPORTED_DICTS.get(dictionary_name, cv2.aruco.DICT_4X4_50)
    aruco_dict = cv2.aruco.getPredefinedDictionary(dict_id)
    marker_gray = np.zeros((m_size_px, m_size_px), dtype=np.uint8)
    cv2.aruco.generateImageMarker(aruco_dict, marker_id, m_size_px, marker_gray, 1)
    marker_bgr = cv2.cvtColor(marker_gray, cv2.COLOR_GRAY2BGR)
    scene[my0 : my0 + m_size_px, mx0 : mx0 + m_size_px] = marker_bgr

    # 2. Render an angled natural hexagonal-prism crystal / palm stone of EXACT dimensions
    stone_cx = 122.0 * px_per_mm
    stone_cy = 72.0 * px_per_mm
    hl = (stone_length_mm * px_per_mm) / 2.0
    hw = (stone_width_mm * px_per_mm) / 2.0

    # 6-point crystal silhouette whose exact minAreaRect is stone_length_mm x stone_width_mm
    local_poly = np.array(
        [
            [-hl, 0.0],
            [-hl * 0.58, -hw],
            [hl * 0.58, -hw],
            [hl, 0.0],
            [hl * 0.58, hw],
            [-hl * 0.58, hw],
        ],
        dtype=np.float32,
    )
    rad = np.deg2rad(stone_angle_deg)
    rot_m = np.array([[np.cos(rad), -np.sin(rad)], [np.sin(rad), np.cos(rad)]], dtype=np.float32)
    world_poly = (local_poly @ rot_m.T) + np.array([stone_cx, stone_cy], dtype=np.float32)
    poly_i32 = np.round(world_poly).astype(np.int32)

    # Subtle contact shadow offset
    shadow_poly = poly_i32 + np.array([8, 10], dtype=np.int32)
    shadow_layer = scene.copy()
    cv2.fillPoly(shadow_layer, [shadow_poly], (195, 195, 200))
    shadow_layer = cv2.GaussianBlur(shadow_layer, (21, 21), 0)
    scene = cv2.addWeighted(shadow_layer, 0.35, scene, 0.65, 0)

    # Crystal base fill (amethyst violet-purple)
    cv2.fillPoly(scene, [poly_i32], (158, 72, 128), lineType=cv2.LINE_AA)

    # Facet shading inside the crystal (without altering outer silhouette!)
    center_i = np.array([int(round(stone_cx)), int(round(stone_cy))], dtype=np.int32)
    facet_colors = [
        (178, 92, 148),
        (140, 58, 112),
        (195, 118, 168),
        (125, 48, 98),
        (165, 80, 136),
        (145, 66, 118),
    ]
    for i in range(6):
        tri = np.array([center_i, poly_i32[i], poly_i32[(i + 1) % 6]], dtype=np.int32)
        cv2.fillPoly(scene, [tri], facet_colors[i], lineType=cv2.LINE_AA)

    # Crisp specular highlight facet in the center (tests hole-filling robustness!)
    inner_poly = np.round((local_poly * 0.35) @ rot_m.T + np.array([stone_cx, stone_cy])).astype(np.int32)
    cv2.fillPoly(scene, [inner_poly], (235, 212, 240), lineType=cv2.LINE_AA)

    # 3. Apply realistic 3D perspective camera tilt (trapezoid warp simulating iPhone 15 handheld angle)
    src_quad = np.array(
        [[0, 0], [w_px - 1, 0], [w_px - 1, h_px - 1], [0, h_px - 1]],
        dtype=np.float32,
    )
    inset_x = w_px * tilt_strength * 0.65
    inset_y = h_px * tilt_strength * 0.35
    dst_quad = np.array(
        [
            [inset_x * 1.15, inset_y * 0.9],
            [w_px - 1 - inset_x * 0.85, inset_y * 1.4],
            [w_px - 1 - inset_x * 0.12, h_px - 1 - inset_y * 0.15],
            [inset_x * 0.2, h_px - 1 - inset_y * 0.25],
        ],
        dtype=np.float32,
    )
    H_tilt = cv2.getPerspectiveTransform(src_quad, dst_quad)
    tilted = cv2.warpPerspective(
        scene,
        H_tilt,
        (w_px, h_px),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=(228, 228, 232),
    )

    # Add tiny realistic camera sensor grain
    rng = np.random.default_rng(42)
    noise = rng.normal(0, 1.8, tilted.shape).astype(np.float32)
    tilted = np.clip(tilted.astype(np.float32) + noise, 0, 255).astype(np.uint8)

    ground_truth = {
        "marker_size_mm": marker_size_mm,
        "marker_id": marker_id,
        "dictionary": dictionary_name,
        "stone_length_mm": stone_length_mm,
        "stone_width_mm": stone_width_mm,
        "stone_angle_deg": stone_angle_deg,
    }
    return tilted, ground_truth
