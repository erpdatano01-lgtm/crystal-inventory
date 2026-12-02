export type ArucoDictionary = 'AUTO' | 'DICT_4X4_50' | 'DICT_5X5_50';
export type SegmentationMode = 'auto_grabcut' | 'adaptive_contour' | 'sam';

export interface CalibrationInfo {
  marker_id: number;
  dictionary: 'DICT_4X4_50' | 'DICT_5X5_50';
  marker_size_mm: number;
  px_per_mm: number;
  rectified_width: number;
  rectified_height: number;
  estimated_tilt_deg: number;
  aspect_distortion_pct: number;
  marker_corners_rect: [number, number][];
}

export interface StoneMeasurement {
  index: number;
  length_mm: number;
  width_mm: number;
  length_cm: number;
  width_cm: number;
  area_cm2: number;
  angle_deg: number;
  center_px: [number, number];
  box_points_px: [number, number][];
  major_axis_px: [[number, number], [number, number]];
  minor_axis_px: [[number, number], [number, number]];
  contour_points_px: [number, number][];
  confidence: number;
  method_used: string;
  formatted_cm: string;
  formatted_mm: string;
}

export interface MeasureResponse {
  calibrated: boolean;
  error?: string;
  session_id?: string;
  processing_ms?: number;
  original_size?: { width: number; height: number };
  calibration?: CalibrationInfo;
  segmentation?: {
    requested_mode: SegmentationMode;
    actual_mode: string;
    sam_weights_installed: boolean;
    count: number;
  };
  measurements?: StoneMeasurement[];
  images?: {
    rectified_clean: string;
    rectified_annotated: string;
    original_detected: string;
  };
}

export interface CvHealthStatus {
  online: boolean;
  opencv_version?: string;
  heif_supported?: boolean;
  sam_weights_installed?: boolean;
  supported_dictionaries?: string[];
}

export interface Point2D {
  x: number;
  y: number;
}

export interface ManualLine {
  id: string;
  label: string;
  color: string;
  a: Point2D;
  b: Point2D;
}
