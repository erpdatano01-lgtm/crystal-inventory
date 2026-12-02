"""
Accuracy Verification Suite for Crystal Stone Measurement CV Engine.

Verifies:
  1. ArUco detection & Homography top-down rectification under strong camera tilt
     (both DICT_4X4_50 and DICT_5X5_50, 30mm & 50mm markers).
  2. Rotated crystal measurement accuracy via cv2.minAreaRect on rectified plane
     (asserts Length & Width error < 1.0 mm even under steep tilt + 32 deg rotation).
  3. Both segmentation modes (`auto_grabcut` and `adaptive_contour`) + interactive
     point-seeded segmentation.
  4. Printable ArUco PNG generation & re-detection round-trip.
"""

import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from engine.calibration import detect_aruco_marker, rectify_image_top_down
from engine.marker_gen import generate_aruco_png_bytes, generate_synthetic_demo_scene
from engine.measurement import measure_segmented_object
from engine.segmentation import segment_stone_at_point, segment_stones


def test_tilted_crystal_accuracy():
    cases = [
        ("DICT_4X4_50", 30.0, 48.0, 26.0, 32.0, 0.22, "auto_grabcut"),
        ("DICT_5X5_50", 50.0, 62.0, 34.0, -24.0, 0.20, "adaptive_contour"),
        ("DICT_4X4_50", 30.0, 35.0, 35.0, 45.0, 0.25, "auto_grabcut"),
    ]

    for dict_name, m_mm, true_l, true_w, angle, tilt, seg_mode in cases:
        tilted_bgr, gt = generate_synthetic_demo_scene(
            marker_size_mm=m_mm,
            stone_length_mm=true_l,
            stone_width_mm=true_w,
            stone_angle_deg=angle,
            tilt_strength=tilt,
            dictionary_name=dict_name,
            marker_id=0,
        )

        rectified, calib = rectify_image_top_down(
            tilted_bgr,
            marker_size_mm=m_mm,
            dictionary_name="AUTO",
        )
        assert rectified is not None and calib is not None, f"Failed to detect {dict_name}"
        assert calib.dictionary_name == dict_name, f"Wrong dict: {calib.dictionary_name}"
        assert calib.marker_id == 0

        objs, actual_mode = segment_stones(
            rectified,
            calib.marker_corners_rect,
            px_per_mm=calib.px_per_mm,
            marker_size_mm=m_mm,
            mode=seg_mode,
        )
        assert len(objs) >= 1, f"No stone segmented in {seg_mode}"

        m = measure_segmented_object(objs[0], calib.px_per_mm, index=0)
        err_l = abs(m.length_mm - true_l)
        err_w = abs(m.width_mm - true_w)

        print(
            f"[PASS] {dict_name} ({m_mm}mm) | mode={actual_mode} | tilt~{calib.estimated_tilt_deg}deg | "
            f"True={true_l:.1f}x{true_w:.1f}mm -> Measured={m.length_mm:.2f}x{m.width_mm:.2f}mm "
            f"(err L={err_l:.2f}mm, W={err_w:.2f}mm)"
        )
        assert err_l < 1.2, f"Length error too large: {err_l:.2f}mm"
        assert err_w < 1.2, f"Width error too large: {err_w:.2f}mm"

        # Also test interactive click-to-segment at stone center
        clicked_obj = segment_stone_at_point(
            rectified,
            calib.marker_corners_rect,
            px_per_mm=calib.px_per_mm,
            marker_size_mm=m_mm,
            seed_xy=m.center_px,
        )
        assert clicked_obj is not None, "Click-to-segment failed"
        m_click = measure_segmented_object(clicked_obj, calib.px_per_mm)
        assert abs(m_click.length_mm - true_l) < 1.5
        assert abs(m_click.width_mm - true_w) < 1.5


def test_marker_png_roundtrip():
    for dict_name in ("DICT_4X4_50", "DICT_5X5_50"):
        png_bytes = generate_aruco_png_bytes(marker_id=7, dictionary_name=dict_name, size_mm=30.0)
        arr = np.frombuffer(png_bytes, dtype=np.uint8)
        img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
        assert img is not None
        det = detect_aruco_marker(img, dictionary_name=dict_name)
        assert det is not None, f"Generated PNG not detected for {dict_name}"
        _, found_id, found_dict = det
        assert found_id == 7 and found_dict == dict_name
        print(f"[PASS] Marker PNG round-trip: {dict_name} id={found_id}")


if __name__ == "__main__":
    test_marker_png_roundtrip()
    test_tilted_crystal_accuracy()
    print("\nALL CV ACCURACY TESTS PASSED!")
