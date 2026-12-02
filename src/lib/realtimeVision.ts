/**
 * Pure TypeScript Real-Time Computer Vision Engine for iPhone Safari & Desktop Web.
 *
 * Runs 100% on-device inside the browser at 15–30 FPS with zero server round-trip:
 *   1. Integral-image adaptive thresholding
 *   2. Connected-component convex-hull quad finder + exact ArUco DICT_4X4_50 / DICT_5X5_50 decoder
 *   3. Exact 3x3 Homography (image px <-> real-world mm) with tilt estimation
 *   4. Perceptual background-difference stone segmentation (excluding marker card)
 *   5. Rotating-calipers minimum-area bounding box (minAreaRect) in flat mm-space
 *   6. Rolling-median + EMA temporal smoother & brief calibration cache for silky AR overlays
 */

import { ARUCO_BITS, PrintableArucoDict } from './arucoMarker';

export interface Vec2 {
  x: number;
  y: number;
}

export interface DetectedAruco {
  id: number;
  dictionary: PrintableArucoDict;
  corners: [Vec2, Vec2, Vec2, Vec2]; // TL, TR, BR, BL in working frame px
  homographyPxToMm: Float64Array; // 9 elements (3x3)
  homographyMmToPx: Float64Array; // 9 elements (3x3)
  estimatedTiltDeg: number;
  markerSizeMm: number;
}

export interface RealtimeStoneResult {
  lengthMm: number;
  widthMm: number;
  lengthCm: number;
  widthCm: number;
  areaCm2: number;
  boxCornersPx: [Vec2, Vec2, Vec2, Vec2];
  majorAxisPx: [Vec2, Vec2];
  minorAxisPx: [Vec2, Vec2];
  contourPx: Vec2[];
  centerPx: Vec2;
  formattedCm: string;
  formattedMm: string;
}

export interface RealtimeFrameOutput {
  frameWidth: number;
  frameHeight: number;
  calibrated: boolean;
  calibrationStale: boolean;
  marker: DetectedAruco | null;
  stone: RealtimeStoneResult | null;
  processingMs: number;
}

export interface RealtimeOptions {
  markerSizeMm: number;
  dictionary: 'AUTO' | PrintableArucoDict;
  sensitivity: number; // 0.15 .. 0.90
  elevationMm?: number; // Effective stone height above marker plane (e.g., 16mm for crystal towers)
  focusPointNorm?: Vec2 | null; // Optional [0..1, 0..1] tap-to-focus target
}

// ============================================================================
// 1. Precomputed Rotated ArUco Lookup Tables
// ============================================================================

interface RotatedCodeEntry {
  id: number;
  rot: number; // number of 90-deg CW rotations needed to align quad corners to TL,TR,BR,BL
  code: number;
}

function rotateGridBitsCW(packed: number, side: number): number {
  const totalBits = side * side;
  let out = 0;
  for (let r = 0; r < side; r++) {
    for (let c = 0; c < side; c++) {
      // Destination (r, c) comes from source (side - 1 - c, r)
      const srcIdx = (side - 1 - c) * side + r;
      const bit = (packed >>> (totalBits - 1 - srcIdx)) & 1;
      out = (out << 1) | bit;
    }
  }
  return out;
}

function popcount32(n: number): number {
  let x = n >>> 0;
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

const ROTATED_TABLES: Record<PrintableArucoDict, RotatedCodeEntry[]> = (() => {
  const tables: Record<PrintableArucoDict, RotatedCodeEntry[]> = {
    DICT_4X4_50: [],
    DICT_5X5_50: [],
  };
  (['DICT_4X4_50', 'DICT_5X5_50'] as const).forEach((dictName) => {
    const side = dictName === 'DICT_5X5_50' ? 5 : 4;
    const list = ARUCO_BITS[dictName];
    for (let id = 0; id < list.length; id++) {
      let code = list[id];
      for (let rot = 0; rot < 4; rot++) {
        tables[dictName].push({ id, rot, code });
        code = rotateGridBitsCW(code, side);
      }
    }
  });
  return tables;
})();

function matchArucoCode(
  observedCode: number,
  dictName: PrintableArucoDict
): { id: number; rot: number; dist: number } | null {
  const maxDist = dictName === 'DICT_5X5_50' ? 2 : 1;
  const table = ROTATED_TABLES[dictName];
  let best: { id: number; rot: number; dist: number } | null = null;
  for (let i = 0; i < table.length; i++) {
    const entry = table[i];
    const d = popcount32(observedCode ^ entry.code);
    if (d <= maxDist && (!best || d < best.dist)) {
      best = { id: entry.id, rot: entry.rot, dist: d };
      if (d === 0) return best;
    }
  }
  return best;
}

// ============================================================================
// 2. Exact 3x3 Homography Math (DLT Gaussian Elimination + Matrix Inverse)
// ============================================================================

export function computeHomography(
  src: readonly Vec2[],
  dst: readonly Vec2[]
): Float64Array | null {
  // Solve 8x8 linear system A * h = b for h0..h7 (with h8 = 1)
  const A = new Float64Array(8 * 9); // augmented matrix [A | b]

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;

    const r1 = (2 * i) * 9;
    A[r1 + 0] = sx;
    A[r1 + 1] = sy;
    A[r1 + 2] = 1;
    A[r1 + 3] = 0;
    A[r1 + 4] = 0;
    A[r1 + 5] = 0;
    A[r1 + 6] = -dx * sx;
    A[r1 + 7] = -dx * sy;
    A[r1 + 8] = dx;

    const r2 = (2 * i + 1) * 9;
    A[r2 + 0] = 0;
    A[r2 + 1] = 0;
    A[r2 + 2] = 0;
    A[r2 + 3] = sx;
    A[r2 + 4] = sy;
    A[r2 + 5] = 1;
    A[r2 + 6] = -dy * sx;
    A[r2 + 7] = -dy * sy;
    A[r2 + 8] = dy;
  }

  // Gaussian elimination with partial pivoting
  for (let col = 0; col < 8; col++) {
    let pivotRow = col;
    let maxVal = Math.abs(A[col * 9 + col]);
    for (let r = col + 1; r < 8; r++) {
      const v = Math.abs(A[r * 9 + col]);
      if (v > maxVal) {
        maxVal = v;
        pivotRow = r;
      }
    }
    if (maxVal < 1e-10) return null;

    if (pivotRow !== col) {
      for (let k = col; k < 9; k++) {
        const tmp = A[col * 9 + k];
        A[col * 9 + k] = A[pivotRow * 9 + k];
        A[pivotRow * 9 + k] = tmp;
      }
    }

    const pivot = A[col * 9 + col];
    for (let r = col + 1; r < 8; r++) {
      const factor = A[r * 9 + col] / pivot;
      if (factor === 0) continue;
      for (let k = col; k < 9; k++) {
        A[r * 9 + k] -= factor * A[col * 9 + k];
      }
    }
  }

  const h = new Float64Array(9);
  h[8] = 1;
  for (let r = 7; r >= 0; r--) {
    let sum = A[r * 9 + 8];
    for (let k = r + 1; k < 8; k++) {
      sum -= A[r * 9 + k] * h[k];
    }
    h[r] = sum / A[r * 9 + r];
  }
  return h;
}

export function invertHomography(H: Float64Array): Float64Array | null {
  const a = H[0], b = H[1], c = H[2];
  const d = H[3], e = H[4], f = H[5];
  const g = H[6], h = H[7], i = H[8];

  const c00 = e * i - f * h;
  const c01 = -(d * i - f * g);
  const c02 = d * h - e * g;
  const det = a * c00 + b * c01 + c * c02;
  if (Math.abs(det) < 1e-12) return null;

  const invDet = 1 / det;
  const inv = new Float64Array(9);
  inv[0] = c00 * invDet;
  inv[1] = -(b * i - c * h) * invDet;
  inv[2] = (b * f - c * e) * invDet;
  inv[3] = c01 * invDet;
  inv[4] = (a * i - c * g) * invDet;
  inv[5] = -(a * f - c * d) * invDet;
  inv[6] = c02 * invDet;
  inv[7] = -(a * h - b * g) * invDet;
  inv[8] = (a * e - b * d) * invDet;
  return inv;
}

export function applyHomography(H: Float64Array, x: number, y: number): Vec2 {
  const w = H[6] * x + H[7] * y + H[8];
  const invW = Math.abs(w) > 1e-9 ? 1 / w : 1;
  return {
    x: (H[0] * x + H[1] * y + H[2]) * invW,
    y: (H[3] * x + H[4] * y + H[5]) * invW,
  };
}

/**
 * 3D Elevated-Plane Homography (inspired by HIRO-group/aruco_camera_calibration &
 * Automatic-Workspace-Calibration-Based-on-Aruco `w_up_plane`).
 *
 * Given planar `H_mm_to_px` at table surface Z=0 and an object's effective silhouette
 * elevation `elevationMm` above the paper, decomposes K^-1 * H = lambda * [r1, r2, t],
 * shifts the plane by `elevationMm` toward the camera along table normal r3, and returns
 * `{ pxToMm, mmToPx }` at Z = elevationMm so 3D towers & thick stones don't over-measure.
 */
export function shiftHomographyToElevation(
  H_mm_to_px: Float64Array,
  frameW: number,
  frameH: number,
  elevationMm: number
): { pxToMm: Float64Array; mmToPx: Float64Array } | null {
  if (!elevationMm || Math.abs(elevationMm) < 0.25) return null;

  // Approximate focal length for iPhone 15 1x wide lens (~26mm eq, ~69 deg HFOV)
  const f = 0.88 * Math.max(frameW, frameH);
  const cx = frameW * 0.5;
  const cy = frameH * 0.5;

  // M = K^-1 * H_mm_to_px (columns m0, m1, m2)
  const kInvCol = (colIdx: number): [number, number, number] => {
    const h0 = H_mm_to_px[0 * 3 + colIdx];
    const h1 = H_mm_to_px[1 * 3 + colIdx];
    const h2 = H_mm_to_px[2 * 3 + colIdx];
    return [(h0 - cx * h2) / f, (h1 - cy * h2) / f, h2];
  };

  const m0 = kInvCol(0);
  const m1 = kInvCol(1);
  const m2 = kInvCol(2);

  const norm0 = Math.hypot(m0[0], m0[1], m0[2]);
  const norm1 = Math.hypot(m1[0], m1[1], m1[2]);
  const lam = (norm0 + norm1) * 0.5;
  if (lam < 1e-9 || norm0 < 1e-9 || norm1 < 1e-9) return null;

  let r1: [number, number, number] = [m0[0] / norm0, m0[1] / norm0, m0[2] / norm0];
  let r2: [number, number, number] = [m1[0] / norm1, m1[1] / norm1, m1[2] / norm1];
  let t: [number, number, number] = [m2[0] / lam, m2[1] / lam, m2[2] / lam];

  if (t[2] < 0) {
    r1 = [-r1[0], -r1[1], -r1[2]];
    r2 = [-r2[0], -r2[1], -r2[2]];
    t = [-t[0], -t[1], -t[2]];
  }

  // r3 = r1 x r2
  const r3: [number, number, number] = [
    r1[1] * r2[2] - r1[2] * r2[1],
    r1[2] * r2[0] - r1[0] * r2[2],
    r1[0] * r2[1] - r1[1] * r2[0],
  ];

  // Move plane TOWARD camera (reduce Z_cam)
  const sign = r3[2] > 0 ? -1 : 1;
  const tElev: [number, number, number] = [
    t[0] + sign * elevationMm * r3[0],
    t[1] + sign * elevationMm * r3[1],
    t[2] + sign * elevationMm * r3[2],
  ];

  // Guard against elevation exceeding camera distance
  if (tElev[2] <= 20) return null;

  // H_elev_mm_to_px = K * [r1, r2, tElev]
  const H_elev_mm_to_px = new Float64Array(9);
  const cols = [r1, r2, tElev];
  for (let c = 0; c < 3; c++) {
    const [x, y, z] = cols[c];
    H_elev_mm_to_px[0 * 3 + c] = f * x + cx * z;
    H_elev_mm_to_px[1 * 3 + c] = f * y + cy * z;
    H_elev_mm_to_px[2 * 3 + c] = z;
  }

  const H_elev_px_to_mm = invertHomography(H_elev_mm_to_px);
  if (!H_elev_px_to_mm) return null;

  return { pxToMm: H_elev_px_to_mm, mmToPx: H_elev_mm_to_px };
}

// ============================================================================
// 3. Geometry Helpers (Convex Hull, Douglas-Peucker, Rotating Calipers)
// ============================================================================

function cross2D(o: Vec2, a: Vec2, b: Vec2): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

function convexHull(points: Vec2[]): Vec2[] {
  if (points.length <= 3) return points.slice();
  const pts = points.slice().sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));

  const lower: Vec2[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    while (lower.length >= 2 && cross2D(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Vec2[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i];
    while (upper.length >= 2 && cross2D(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function polygonArea(pts: readonly Vec2[]): number {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    area += pts[i].x * pts[j].y - pts[j].x * pts[i].y;
  }
  return Math.abs(area) * 0.5;
}

function polygonPerimeter(pts: readonly Vec2[]): number {
  let perim = 0;
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length;
    perim += Math.hypot(pts[j].x - pts[i].x, pts[j].y - pts[i].y);
  }
  return perim;
}

function pointToSegmentDist(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function rdpClosed(pts: Vec2[], eps: number): Vec2[] {
  if (pts.length <= 4) return pts.slice();

  // Split closed polygon at the two farthest vertices
  let idxA = 0;
  let idxB = Math.floor(pts.length / 2);
  let bestDist = -1;
  const step = Math.max(1, Math.floor(pts.length / 24));
  for (let i = 0; i < pts.length; i += step) {
    for (let j = i + 1; j < pts.length; j += step) {
      const d = (pts[i].x - pts[j].x) ** 2 + (pts[i].y - pts[j].y) ** 2;
      if (d > bestDist) {
        bestDist = d;
        idxA = i;
        idxB = j;
      }
    }
  }

  const rdpOpen = (chain: Vec2[]): Vec2[] => {
    if (chain.length <= 2) return chain;
    let maxD = 0;
    let split = 0;
    const first = chain[0];
    const last = chain[chain.length - 1];
    for (let i = 1; i < chain.length - 1; i++) {
      const d = pointToSegmentDist(chain[i], first, last);
      if (d > maxD) {
        maxD = d;
        split = i;
      }
    }
    if (maxD > eps) {
      const left = rdpOpen(chain.slice(0, split + 1));
      const right = rdpOpen(chain.slice(split));
      return left.slice(0, -1).concat(right);
    }
    return [first, last];
  };

  const arc1 = pts.slice(idxA, idxB + 1);
  const arc2 = pts.slice(idxB).concat(pts.slice(0, idxA + 1));
  const sim1 = rdpOpen(arc1);
  const sim2 = rdpOpen(arc2);
  return sim1.slice(0, -1).concat(sim2.slice(0, -1));
}

function simplifyToQuad(hull: Vec2[]): [Vec2, Vec2, Vec2, Vec2] | null {
  if (hull.length < 4) return null;
  const perim = polygonPerimeter(hull);
  if (perim < 60) return null;

  for (const ratio of [0.035, 0.045, 0.025, 0.06, 0.075]) {
    const poly = rdpClosed(hull, perim * ratio);
    if (poly.length === 4) {
      return orderQuadClockwise(poly);
    }
  }
  return null;
}

function orderQuadClockwise(pts: Vec2[]): [Vec2, Vec2, Vec2, Vec2] {
  const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) * 0.25;
  const cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) * 0.25;
  const sorted = pts
    .slice()
    .sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));

  // Rotate so top-left (smallest x + y) comes first
  let tlIdx = 0;
  let minSum = Infinity;
  for (let i = 0; i < 4; i++) {
    const s = sorted[i].x + sorted[i].y;
    if (s < minSum) {
      minSum = s;
      tlIdx = i;
    }
  }
  return [
    sorted[tlIdx],
    sorted[(tlIdx + 1) % 4],
    sorted[(tlIdx + 2) % 4],
    sorted[(tlIdx + 3) % 4],
  ];
}

/**
 * Exact minimum-area rotated bounding rectangle (equivalent to cv2.minAreaRect)
 * computed over a 2D convex hull in millimeter coordinates.
 */
function minAreaRectFromHull(hull: Vec2[]): {
  lengthMm: number;
  widthMm: number;
  cornersMm: [Vec2, Vec2, Vec2, Vec2];
  majorAxisMm: [Vec2, Vec2];
  minorAxisMm: [Vec2, Vec2];
} | null {
  if (hull.length < 3) return null;

  let bestArea = Infinity;
  let bestUx = 1, bestUy = 0;
  let bestMinU = 0, bestMaxU = 0, bestMinV = 0, bestMaxV = 0;

  for (let i = 0; i < hull.length; i++) {
    const p1 = hull[i];
    const p2 = hull[(i + 1) % hull.length];
    const ex = p2.x - p1.x;
    const ey = p2.y - p1.y;
    const len = Math.hypot(ex, ey);
    if (len < 1e-6) continue;

    const ux = ex / len;
    const uy = ey / len;
    const vx = -uy;
    const vy = ux;

    let minU = Infinity, maxU = -Infinity;
    let minV = Infinity, maxV = -Infinity;
    for (let k = 0; k < hull.length; k++) {
      const p = hull[k];
      const u = p.x * ux + p.y * uy;
      const v = p.x * vx + p.y * vy;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }

    const spanU = maxU - minU;
    const spanV = maxV - minV;
    const area = spanU * spanV;
    if (area < bestArea) {
      bestArea = area;
      bestUx = ux;
      bestUy = uy;
      bestMinU = minU;
      bestMaxU = maxU;
      bestMinV = minV;
      bestMaxV = maxV;
    }
  }

  if (!isFinite(bestArea) || bestArea <= 0) return null;

  const vx = -bestUy;
  const vy = bestUx;
  const toWorld = (u: number, v: number): Vec2 => ({
    x: u * bestUx + v * vx,
    y: u * bestUy + v * vy,
  });

  const c0 = toWorld(bestMinU, bestMinV);
  const c1 = toWorld(bestMaxU, bestMinV);
  const c2 = toWorld(bestMaxU, bestMaxV);
  const c3 = toWorld(bestMinU, bestMaxV);

  const spanU = bestMaxU - bestMinU;
  const spanV = bestMaxV - bestMinV;
  const midU = (bestMinU + bestMaxU) * 0.5;
  const midV = (bestMinV + bestMaxV) * 0.5;

  const axisU: [Vec2, Vec2] = [toWorld(bestMinU, midV), toWorld(bestMaxU, midV)];
  const axisV: [Vec2, Vec2] = [toWorld(midU, bestMinV), toWorld(midU, bestMaxV)];

  if (spanU >= spanV) {
    return {
      lengthMm: spanU,
      widthMm: spanV,
      cornersMm: [c0, c1, c2, c3],
      majorAxisMm: axisU,
      minorAxisMm: axisV,
    };
  }
  return {
    lengthMm: spanV,
    widthMm: spanU,
    cornersMm: [c0, c1, c2, c3],
    majorAxisMm: axisV,
    minorAxisMm: axisU,
  };
}

// ============================================================================
// 4. Fast ArUco Marker Detector (Pure TypeScript)
// ============================================================================

function computeIntegralImage(gray: Uint8Array, w: number, h: number): Int32Array {
  const iw = w + 1;
  const integral = new Int32Array(iw * (h + 1));
  for (let y = 0; y < h; y++) {
    let rowSum = 0;
    const rowOff = y * w;
    const dstOff = (y + 1) * iw;
    const prevOff = y * iw;
    for (let x = 0; x < w; x++) {
      rowSum += gray[rowOff + x];
      integral[dstOff + x + 1] = integral[prevOff + x + 1] + rowSum;
    }
  }
  return integral;
}

function adaptiveThresholdDark(
  gray: Uint8Array,
  integral: Int32Array,
  w: number,
  h: number,
  radius: number,
  cOffset: number
): Uint8Array {
  const iw = w + 1;
  const bin = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const y0 = y - radius < 0 ? 0 : y - radius;
    const y1 = y + radius >= h ? h - 1 : y + radius;
    const r0 = y0 * iw;
    const r1 = (y1 + 1) * iw;
    const rowOff = y * w;
    for (let x = 0; x < w; x++) {
      const x0 = x - radius < 0 ? 0 : x - radius;
      const x1 = x + radius >= w ? w - 1 : x + radius;
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[r1 + x1 + 1] -
        integral[r0 + x1 + 1] -
        integral[r1 + x0] +
        integral[r0 + x0];
      bin[rowOff + x] = gray[rowOff + x] * area < sum - cOffset * area ? 1 : 0;
    }
  }
  return bin;
}

/**
 * Refine each of the 4 quad edges by fitting a line through the maximum-gradient
 * transitions along perpendicular normal samples, then intersecting the 4 lines
 * to obtain crisp sub-pixel corners (much steadier than raw binary hull corners!).
 */
function refineQuadCornersSubpix(
  gray: Uint8Array,
  w: number,
  h: number,
  quad: [Vec2, Vec2, Vec2, Vec2]
): [Vec2, Vec2, Vec2, Vec2] {
  const sampleGray = (x: number, y: number): number => {
    const xi = Math.max(0, Math.min(w - 2, Math.floor(x)));
    const yi = Math.max(0, Math.min(h - 2, Math.floor(y)));
    const fx = x - xi;
    const fy = y - yi;
    const i00 = yi * w + xi;
    const v00 = gray[i00];
    const v10 = gray[i00 + 1];
    const v01 = gray[i00 + w];
    const v11 = gray[i00 + w + 1];
    return (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy;
  };

  // Fit line a*x + b*y + c = 0 for each of the 4 edges
  const lines: Array<{ a: number; b: number; c: number }> = [];
  const cx = (quad[0].x + quad[1].x + quad[2].x + quad[3].x) * 0.25;
  const cy = (quad[0].y + quad[1].y + quad[2].y + quad[3].y) * 0.25;

  for (let e = 0; e < 4; e++) {
    const p1 = quad[e];
    const p2 = quad[(e + 1) % 4];
    const ex = p2.x - p1.x;
    const ey = p2.y - p1.y;
    const len = Math.hypot(ex, ey);
    if (len < 12) return quad;

    // Outward normal (pointing away from quad center toward white quiet zone)
    let nx = ey / len;
    let ny = -ex / len;
    const mx = (p1.x + p2.x) * 0.5;
    const my = (p1.y + p2.y) * 0.5;
    if ((mx - cx) * nx + (my - cy) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }

    const edgePts: Vec2[] = [];
    const numSamples = 12;
    for (let s = 1; s <= numSamples; s++) {
      const t = 0.14 + (0.72 * (s - 1)) / (numSamples - 1);
      const bx = p1.x + ex * t;
      const by = p1.y + ey * t;

      // Search along normal [-3.5 .. +3.5] px for steepest dark->light transition
      let bestGrad = -1;
      let bestShift = 0;
      for (let d = -3.5; d <= 3.5; d += 0.5) {
        const inner = sampleGray(bx + nx * (d - 0.75), by + ny * (d - 0.75));
        const outer = sampleGray(bx + nx * (d + 0.75), by + ny * (d + 0.75));
        const grad = outer - inner;
        if (grad > bestGrad) {
          bestGrad = grad;
          bestShift = d;
        }
      }
      if (bestGrad > 18) {
        edgePts.push({ x: bx + nx * bestShift, y: by + ny * bestShift });
      }
    }

    if (edgePts.length < 4) return quad;

    // Total least squares line fit via 2x2 covariance eigenvector
    let meanX = 0, meanY = 0;
    for (const p of edgePts) {
      meanX += p.x;
      meanY += p.y;
    }
    meanX /= edgePts.length;
    meanY /= edgePts.length;

    let sxx = 0, sxy = 0, syy = 0;
    for (const p of edgePts) {
      const dx = p.x - meanX;
      const dy = p.y - meanY;
      sxx += dx * dx;
      sxy += dx * dy;
      syy += dy * dy;
    }

    // Principal direction angle
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const a = -Math.sin(theta);
    const b = Math.cos(theta);
    const c = -(a * meanX + b * meanY);
    lines.push({ a, b, c });
  }

  // Intersect adjacent lines (line 3 & line 0 -> corner 0, etc.)
  const refined: Vec2[] = [];
  for (let i = 0; i < 4; i++) {
    const l1 = lines[(i + 3) % 4];
    const l2 = lines[i];
    const det = l1.a * l2.b - l2.a * l1.b;
    if (Math.abs(det) < 1e-6) return quad;
    const x = (l1.b * l2.c - l2.b * l1.c) / det;
    const y = (l2.a * l1.c - l1.a * l2.c) / det;
    // Safety guard: refined corner must stay within 5px of original corner
    if (Math.hypot(x - quad[i].x, y - quad[i].y) > 5.0) return quad;
    refined.push({ x, y });
  }

  return [refined[0], refined[1], refined[2], refined[3]];
}

function estimateTiltDegrees(corners: readonly Vec2[]): number {
  const e0 = Math.hypot(corners[1].x - corners[0].x, corners[1].y - corners[0].y);
  const e1 = Math.hypot(corners[2].x - corners[1].x, corners[2].y - corners[1].y);
  const e2 = Math.hypot(corners[3].x - corners[2].x, corners[3].y - corners[2].y);
  const e3 = Math.hypot(corners[0].x - corners[3].x, corners[0].y - corners[3].y);
  const horiz = (e0 + e2) * 0.5;
  const vert = (e1 + e3) * 0.5;
  const r1 = Math.min(horiz, vert) / Math.max(horiz, vert, 1e-6);
  const r2 = Math.min(e0, e2) / Math.max(e0, e2, 1e-6);
  const r3 = Math.min(e1, e3) / Math.max(e1, e3, 1e-6);
  const d1 = (Math.acos(Math.max(0, Math.min(1, r1))) * 180) / Math.PI;
  const d2 = (Math.acos(Math.max(0, Math.min(1, Math.min(r2, r3)))) * 180) / Math.PI;
  return Math.round(Math.max(d1, d2 * 0.85) * 10) / 10;
}

function tryDecodeQuadAsAruco(
  gray: Uint8Array,
  w: number,
  h: number,
  quad: [Vec2, Vec2, Vec2, Vec2],
  dictsToTry: PrintableArucoDict[],
  markerSizeMm: number
): DetectedAruco | null {
  const unitSq: Vec2[] = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ];
  const H_unit_to_px = computeHomography(unitSq, quad);
  if (!H_unit_to_px) return null;

  for (const dictName of dictsToTry) {
    const side = dictName === 'DICT_5X5_50' ? 5 : 4;
    const cells = side + 2; // includes 1-cell black border
    const cellMeans = new Float32Array(cells * cells);

    let minVal = 255;
    let maxVal = 0;

    // Sample 3x3 sub-grid inside central 50% of each cell for clean noise immunity
    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        let sum = 0;
        let cnt = 0;
        for (const dy of [-0.2, 0, 0.2]) {
          for (const dx of [-0.2, 0, 0.2]) {
            const u = (c + 0.5 + dx) / cells;
            const v = (r + 0.5 + dy) / cells;
            const pt = applyHomography(H_unit_to_px, u, v);
            const xi = Math.round(pt.x);
            const yi = Math.round(pt.y);
            if (xi >= 0 && xi < w && yi >= 0 && yi < h) {
              sum += gray[yi * w + xi];
              cnt++;
            }
          }
        }
        const mean = cnt > 0 ? sum / cnt : 0;
        cellMeans[r * cells + c] = mean;
        if (mean < minVal) minVal = mean;
        if (mean > maxVal) maxVal = mean;
      }
    }

    // Must have clear black-vs-white contrast inside marker
    if (maxVal - minVal < 40) continue;

    // Otsu-like midpoint threshold between border dark mean & inner bright max
    const thresh = (minVal + maxVal) * 0.5;

    // Verify outer 1-cell border is predominantly black (allow at most 1 noisy corner cell)
    let borderBad = 0;
    for (let r = 0; r < cells; r++) {
      for (let c = 0; c < cells; c++) {
        if (r === 0 || c === 0 || r === cells - 1 || c === cells - 1) {
          if (cellMeans[r * cells + c] > thresh) borderBad++;
        }
      }
    }
    if (borderBad > 1) continue;

    // Pack inner side x side bits
    let code = 0;
    for (let r = 1; r <= side; r++) {
      for (let c = 1; c <= side; c++) {
        const bit = cellMeans[r * cells + c] > thresh ? 1 : 0;
        code = (code << 1) | bit;
      }
    }

    const match = matchArucoCode(code, dictName);
    if (!match) continue;

    // Refine corners to sub-pixel edge intersections
    const refined = refineQuadCornersSubpix(gray, w, h, quad);

    // Align corners to canonical ArUco TL, TR, BR, BL using matched rotation
    // If observed code == rotateCW(canonical, rot), canonical TL sits at refined[(4 - rot) % 4]
    const shift = (4 - match.rot) % 4;
    const aligned: [Vec2, Vec2, Vec2, Vec2] = [
      refined[shift],
      refined[(shift + 1) % 4],
      refined[(shift + 2) % 4],
      refined[(shift + 3) % 4],
    ];

    const s = markerSizeMm;
    const worldSq: Vec2[] = [
      { x: 0, y: 0 },
      { x: s, y: 0 },
      { x: s, y: s },
      { x: 0, y: s },
    ];
    const H_px_to_mm = computeHomography(aligned, worldSq);
    if (!H_px_to_mm) continue;
    const H_mm_to_px = invertHomography(H_px_to_mm);
    if (!H_mm_to_px) continue;

    return {
      id: match.id,
      dictionary: dictName,
      corners: aligned,
      homographyPxToMm: H_px_to_mm,
      homographyMmToPx: H_mm_to_px,
      estimatedTiltDeg: estimateTiltDegrees(aligned),
      markerSizeMm: s,
    };
  }

  return null;
}

export function detectArucoInGray(
  gray: Uint8Array,
  w: number,
  h: number,
  markerSizeMm: number,
  dictionary: 'AUTO' | PrintableArucoDict = 'AUTO'
): DetectedAruco | null {
  const dictsToTry: PrintableArucoDict[] =
    dictionary === 'AUTO' ? ['DICT_4X4_50', 'DICT_5X5_50'] : [dictionary];

  const integral = computeIntegralImage(gray, w, h);

  // Try two adaptive window radii so both close-up and distant markers detect cleanly
  const passes: Array<[number, number]> = [
    [Math.max(9, Math.round(Math.min(w, h) / 42)), 7],
    [Math.max(17, Math.round(Math.min(w, h) / 22)), 9],
  ];

  const minSidePx = Math.max(20, Math.round(Math.min(w, h) * 0.045));
  const maxSidePx = Math.round(Math.max(w, h) * 0.78);
  const visited = new Uint8Array(w * h);
  const queueX = new Int16Array(w * h);
  const queueY = new Int16Array(w * h);
  const rowMinX = new Int16Array(h);
  const rowMaxX = new Int16Array(h);
  rowMinX.fill(-1);
  rowMaxX.fill(-1);

  for (const [radius, cOff] of passes) {
    const bin = adaptiveThresholdDark(gray, integral, w, h, radius, cOff);
    visited.fill(0);

    let bestMarker: DetectedAruco | null = null;
    let bestArea = 0;

    // Scan with stride 2 to spot dark components quickly, then BFS full component
    for (let sy = 2; sy < h - 2; sy += 2) {
      const rowOff = sy * w;
      for (let sx = 2; sx < w - 2; sx += 2) {
        const idx0 = rowOff + sx;
        if (bin[idx0] === 0 || visited[idx0] !== 0) continue;

        let head = 0;
        let tail = 0;
        queueX[tail] = sx;
        queueY[tail] = sy;
        tail++;
        visited[idx0] = 1;

        let minX = sx, maxX = sx, minY = sy, maxY = sy;
        rowMinX[sy] = sx;
        rowMaxX[sy] = sx;
        let count = 0;
        let aborted = false;
        const maxPixels = Math.floor(w * h * 0.35);

        while (head < tail) {
          const x = queueX[head];
          const y = queueY[head];
          head++;
          count++;

          if (count > maxPixels) {
            aborted = true;
            break;
          }

          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;

          // Update row extents for O(H) convex hull extraction
          if (rowMinX[y] === -1 || x < rowMinX[y]) rowMinX[y] = x;
          if (x > rowMaxX[y]) rowMaxX[y] = x;

          // 4-connected neighbors
          if (x + 1 < w) {
            const ni = y * w + (x + 1);
            if (bin[ni] === 1 && visited[ni] === 0) {
              visited[ni] = 1;
              if (y < minY || y > maxY) {
                rowMinX[y] = x + 1;
                rowMaxX[y] = x + 1;
              }
              queueX[tail] = x + 1;
              queueY[tail] = y;
              tail++;
            }
          }
          if (x - 1 >= 0) {
            const ni = y * w + (x - 1);
            if (bin[ni] === 1 && visited[ni] === 0) {
              visited[ni] = 1;
              queueX[tail] = x - 1;
              queueY[tail] = y;
              tail++;
            }
          }
          if (y + 1 < h) {
            const ni = (y + 1) * w + x;
            if (bin[ni] === 1 && visited[ni] === 0) {
              visited[ni] = 1;
              if (y + 1 > maxY) {
                rowMinX[y + 1] = x;
                rowMaxX[y + 1] = x;
              }
              queueX[tail] = x;
              queueY[tail] = y + 1;
              tail++;
            }
          }
          if (y - 1 >= 0) {
            const ni = (y - 1) * w + x;
            if (bin[ni] === 1 && visited[ni] === 0) {
              visited[ni] = 1;
              if (y - 1 < minY) {
                rowMinX[y - 1] = x;
                rowMaxX[y - 1] = x;
              }
              queueX[tail] = x;
              queueY[tail] = y - 1;
              tail++;
            }
          }
        }

        // Collect boundary points BEFORE resetting rowMinX/rowMaxX
        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        const shouldTest =
          !aborted &&
          count >= 140 &&
          bw >= minSidePx &&
          bh >= minSidePx &&
          bw <= maxSidePx &&
          bh <= maxSidePx &&
          Math.max(bw, bh) / Math.max(1, Math.min(bw, bh)) <= 3.2;

        let boundaryPts: Vec2[] | null = null;
        if (shouldTest) {
          boundaryPts = [];
          for (let y = minY; y <= maxY; y++) {
            if (rowMinX[y] !== -1) {
              boundaryPts.push({ x: rowMinX[y], y });
              if (rowMaxX[y] !== rowMinX[y]) {
                boundaryPts.push({ x: rowMaxX[y], y });
              }
            }
          }
        }

        // Reset touched rows
        for (let y = minY; y <= maxY; y++) {
          rowMinX[y] = -1;
          rowMaxX[y] = -1;
        }

        if (!boundaryPts || boundaryPts.length < 8) continue;

        const hull = convexHull(boundaryPts);
        const area = polygonArea(hull);
        if (area < 400 || area <= bestArea) continue;

        const quad = simplifyToQuad(hull);
        if (!quad) continue;

        const decoded = tryDecodeQuadAsAruco(gray, w, h, quad, dictsToTry, markerSizeMm);
        if (decoded) {
          bestMarker = decoded;
          bestArea = area;
        }
      }
    }

    if (bestMarker) return bestMarker;
  }

  return null;
}

// ============================================================================
// 5. Real-Time Stone Segmentation & Perspective-Corrected minAreaRect
// ============================================================================

export function segmentAndMeasureStoneRealtime(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  marker: DetectedAruco,
  sensitivity: number,
  focusPointNorm?: Vec2 | null,
  elevationMm = 0
): RealtimeStoneResult | null {
  // Work on a crisp 280px grid (~5ms on iPhone 15) for sharper stone edges & less halo bloat
  const targetMax = 280;
  const scale = Math.min(1, targetMax / Math.max(w, h));
  const sw = Math.max(80, Math.round(w * scale));
  const sh = Math.max(80, Math.round(h * scale));
  const invScaleX = w / sw;
  const invScaleY = h / sh;

  const sR = new Uint8Array(sw * sh);
  const sG = new Uint8Array(sw * sh);
  const sB = new Uint8Array(sw * sh);
  const excluded = new Uint8Array(sw * sh);

  const H_px_to_mm = marker.homographyPxToMm;
  const sMm = marker.markerSizeMm;
  // Exclude marker black square + white quiet-zone paper card (25% margin, capped at 11mm)
  const padMm = Math.min(sMm * 0.28, 11.0);
  const exclLo = -padMm;
  const exclHi = sMm + padMm;

  for (let y = 0; y < sh; y++) {
    const oy = Math.min(h - 1, Math.floor((y + 0.5) * invScaleY));
    const dstRow = y * sw;
    for (let x = 0; x < sw; x++) {
      const ox = Math.min(w - 1, Math.floor((x + 0.5) * invScaleX));
      const p4 = (oy * w + ox) * 4;
      sR[dstRow + x] = rgba[p4];
      sG[dstRow + x] = rgba[p4 + 1];
      sB[dstRow + x] = rgba[p4 + 2];

      const mm = applyHomography(H_px_to_mm, ox, oy);
      if (mm.x >= exclLo && mm.x <= exclHi && mm.y >= exclLo && mm.y <= exclHi) {
        excluded[dstRow + x] = 1;
      }
    }
  }

  // Estimate tabletop/paper background ONLY from the clean halo around the ArUco marker
  // (avoids polluting background stats with cutting mats / wood desks at the outer frame borders!)
  const bgRs: number[] = [];
  const bgGs: number[] = [];
  const bgBs: number[] = [];
  const edgeMargin = Math.max(4, Math.round(Math.min(sw, sh) * 0.05));
  const haloPad = padMm + Math.max(26.0, sMm * 0.95);
  const haloLo = -haloPad;
  const haloHi = sMm + haloPad;

  // Precompute luminance & chroma arrays on the compact seg grid
  const sY = new Float32Array(sw * sh);
  const sCb = new Float32Array(sw * sh);
  const sCr = new Float32Array(sw * sh);

  for (let y = 0; y < sh; y++) {
    const oy = Math.min(h - 1, Math.floor((y + 0.5) * invScaleY));
    const row = y * sw;
    for (let x = 0; x < sw; x++) {
      const idx = row + x;
      const r = sR[idx], g = sG[idx], b = sB[idx];
      const yv = 0.299 * r + 0.587 * g + 0.114 * b;
      sY[idx] = yv;
      sCb[idx] = b - yv;
      sCr[idx] = r - yv;

      if ((x & 1) === 0 && (y & 1) === 0 && excluded[idx] === 0) {
        const insideSafeFrame =
          x >= edgeMargin && x < sw - edgeMargin && y >= edgeMargin && y < sh - edgeMargin;
        if (insideSafeFrame) {
          const ox = Math.min(w - 1, Math.floor((x + 0.5) * invScaleX));
          const mm = applyHomography(H_px_to_mm, ox, oy);
          if (mm.x >= haloLo && mm.x <= haloHi && mm.y >= haloLo && mm.y <= haloHi) {
            bgRs.push(r);
            bgGs.push(g);
            bgBs.push(b);
          }
        }
      }
    }
  }

  // Fallback if marker sits right at the frame edge: sample interior safe region
  if (bgRs.length < 25) {
    for (let y = edgeMargin; y < sh - edgeMargin; y += 3) {
      const row = y * sw;
      for (let x = edgeMargin; x < sw - edgeMargin; x += 3) {
        const idx = row + x;
        if (excluded[idx] === 1) continue;
        bgRs.push(sR[idx]);
        bgGs.push(sG[idx]);
        bgBs.push(sB[idx]);
      }
    }
  }

  if (bgRs.length < 20) return null;

  const medianAndStd = (arr: number[], minStd: number, maxStd: number): [number, number] => {
    arr.sort((a, b) => a - b);
    const med = arr[arr.length >> 1];
    const devs = arr.map((v) => Math.abs(v - med)).sort((a, b) => a - b);
    const mad = devs[devs.length >> 1];
    const est = Math.max(minStd, Math.min(maxStd, mad * 1.4826));
    return [med, est];
  };

  // Cap std so dappled sunlight stripes on paper never blind foreground detection
  const [bgR, stdR] = medianAndStd(bgRs, 8.0, 22.0);
  const [bgG, stdG] = medianAndStd(bgGs, 8.0, 22.0);
  const [bgB, stdB] = medianAndStd(bgBs, 8.0, 22.0);

  const bgY = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
  const bgCb = bgB - bgY;
  const bgCr = bgR - bgY;
  const stdY = Math.max(10.0, Math.min(24.0, (stdR + stdG + stdB) / 3));
  const stdC = Math.max(6.0, Math.min(15.0, (stdR + stdG + stdB) / 4));
  const isLightNeutralPaper = bgY > 140 && Math.abs(bgCb) < 18 && Math.abs(bgCr) < 18;

  // Build local mean luminance via integral image on the 280px seg grid (<0.5ms)
  // and Sobel gradient magnitude to distinguish crisp stone rims from soft cast shadows
  const sGray = new Uint8Array(sw * sh);
  for (let i = 0; i < sw * sh; i++) sGray[i] = Math.max(0, Math.min(255, Math.round(sY[i])));
  const localInt = computeIntegralImage(sGray, sw, sh);
  const localR = Math.max(18, Math.round(Math.min(sw, sh) * 0.14));
  const iw = sw + 1;

  // Fast Sobel edge strength map (soft cast shadows have low gradient; stone edges have sharp gradient)
  const gradMag = new Float32Array(sw * sh);
  for (let y = 1; y < sh - 1; y++) {
    const r = y * sw;
    for (let x = 1; x < sw - 1; x++) {
      const gx =
        -sGray[r - sw + x - 1] +
        sGray[r - sw + x + 1] -
        2 * sGray[r + x - 1] +
        2 * sGray[r + x + 1] -
        sGray[r + sw + x - 1] +
        sGray[r + sw + x + 1];
      const gy =
        -sGray[r - sw + x - 1] -
        2 * sGray[r - sw + x] -
        sGray[r - sw + x + 1] +
        sGray[r + sw + x - 1] +
        2 * sGray[r + sw + x] +
        sGray[r + sw + x + 1];
      gradMag[r + x] = Math.abs(gx) + Math.abs(gy);
    }
  }

  // Foreground mask with chromaticity-invariant CAST SHADOW SUPPRESSION
  const sensClamped = Math.max(0.15, Math.min(0.9, sensitivity));
  const distThresh = 4.65 - 2.45 * sensClamped; // default 0.5 -> ~3.42
  const localDarkThresh = 52.0 - 24.0 * sensClamped; // default 0.5 -> 40 luminance drop
  // Shadow ratio cutoff: on light paper, neutral-gray pixels above this luminance fraction are cast shadows
  const shadowRatioFloor = 0.56 - 0.12 * (sensClamped - 0.5); // default 0.5 -> 0.56
  const fg = new Uint8Array(sw * sh);

  for (let y = 0; y < sh; y++) {
    const y0 = y - localR < 0 ? 0 : y - localR;
    const y1 = y + localR >= sh ? sh - 1 : y + localR;
    const r0 = y0 * iw;
    const r1 = (y1 + 1) * iw;
    const row = y * sw;

    for (let x = 0; x < sw; x++) {
      const idx = row + x;
      if (excluded[idx] === 1) continue;

      const yVal = sY[idx];
      const cb = sCb[idx];
      const cr = sCr[idx];

      // 1. On white/light paper with sunlight streaks, ignore pure bright neutral sunbeams
      const chromaDiff = Math.hypot(cb - bgCb, cr - bgCr);
      if (isLightNeutralPaper && yVal > bgY + 6 && chromaDiff < 14) {
        continue;
      }

      // 2. CAST SHADOW SUPPRESSION (Physical Illumination Invariance):
      // A cast shadow on white/light paper attenuates brightness moderately (ratio 0.52..0.94)
      // while preserving neutral paper chromaticity (low chromaDiff) and having a soft penumbra.
      if (isLightNeutralPaper) {
        const lumRatio = yVal / Math.max(bgY, 1);
        const isNeutralShadow =
          lumRatio > shadowRatioFloor &&
          lumRatio < 0.96 &&
          chromaDiff < 12.5 &&
          gradMag[idx] < 95;
        if (isNeutralShadow) {
          continue;
        }
      } else {
        // On colored/wood mats: cast shadow preserves normalized RGB ratios (r/Y, g/Y, b/Y)
        // while being moderately darker than bgY
        const lumRatio = yVal / Math.max(bgY, 1);
        if (lumRatio > 0.55 && lumRatio < 0.94) {
          const expectedCb = bgCb * lumRatio;
          const expectedCr = bgCr * lumRatio;
          const relChroma = Math.hypot(cb - expectedCb, cr - expectedCr);
          if (relChroma < 10.0 && gradMag[idx] < 90) {
            continue;
          }
        }
      }

      const dY = Math.abs(yVal - bgY) / (stdY * 1.3);
      const dCb = Math.abs(cb - bgCb) / (stdC * 0.85);
      const dCr = Math.abs(cr - bgCr) / (stdC * 0.85);
      // Weight chromaticity higher than luminance so shadows don't outweigh real stone color
      const globalScore = Math.sqrt(dY * dY * 0.72 + dCb * dCb * 1.45 + dCr * dCr * 1.45);

      if (globalScore > distThresh) {
        fg[idx] = 1;
        continue;
      }

      // Local contrast check (only triggers on strong stone body, never soft gray shadows)
      const x0 = x - localR < 0 ? 0 : x - localR;
      const x1 = x + localR >= sw ? sw - 1 : x + localR;
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const localMeanY =
        (localInt[r1 + x1 + 1] - localInt[r0 + x1 + 1] - localInt[r1 + x0] + localInt[r0 + x0]) /
        area;

      if (isLightNeutralPaper) {
        if (localMeanY - yVal > localDarkThresh && yVal < bgY * 0.68) {
          fg[idx] = 1;
        }
      } else if (Math.abs(localMeanY - yVal) > localDarkThresh * 1.15 && Math.abs(yVal - bgY) > 26) {
        fg[idx] = 1;
      }
    }
  }

  // Morphological cleanup:
  // 1) Opening first (erode -> dilate) to shave off thin shadow fringes & break shadow bridges
  // 2) Closing second (dilate -> erode) to fill bright specular highlights inside polished crystals
  const open1 = new Uint8Array(sw * sh);
  for (let y = 1; y < sh - 1; y++) {
    const r = y * sw;
    for (let x = 1; x < sw - 1; x++) {
      if (
        fg[r + x] &&
        fg[r + x - 1] &&
        fg[r + x + 1] &&
        fg[r - sw + x] &&
        fg[r + sw + x]
      ) {
        open1[r + x] = 1;
      }
    }
  }
  const open2 = new Uint8Array(sw * sh);
  for (let y = 1; y < sh - 1; y++) {
    const r = y * sw;
    for (let x = 1; x < sw - 1; x++) {
      if (excluded[r + x] === 1) continue;
      if (
        open1[r + x] ||
        open1[r + x - 1] ||
        open1[r + x + 1] ||
        open1[r - sw + x] ||
        open1[r + sw + x]
      ) {
        open2[r + x] = 1;
      }
    }
  }
  const close1 = new Uint8Array(sw * sh);
  for (let y = 1; y < sh - 1; y++) {
    const r = y * sw;
    for (let x = 1; x < sw - 1; x++) {
      if (excluded[r + x] === 1) continue;
      if (
        open2[r + x] ||
        open2[r + x - 1] ||
        open2[r + x + 1] ||
        open2[r - sw + x] ||
        open2[r + sw + x]
      ) {
        close1[r + x] = 1;
      }
    }
  }
  const closed = new Uint8Array(sw * sh);
  for (let y = 1; y < sh - 1; y++) {
    const r = y * sw;
    for (let x = 1; x < sw - 1; x++) {
      if (
        close1[r + x] &&
        close1[r + x - 1] &&
        close1[r + x + 1] &&
        close1[r - sw + x] &&
        close1[r + sw + x]
      ) {
        closed[r + x] = 1;
      }
    }
  }

  // Connected components to pick the best stone candidate
  const vis = new Uint8Array(sw * sh);
  const qx = new Int16Array(sw * sh);
  const qy = new Int16Array(sw * sh);

  const focusX = focusPointNorm ? focusPointNorm.x * sw : sw * 0.5;
  const focusY = focusPointNorm ? focusPointNorm.y * sh : sh * 0.5;
  const diag = Math.hypot(sw, sh) + 1e-6;
  const minBlobPx = Math.max(22, Math.round(sw * sh * 0.001));
  const maxBlobPx = Math.round(sw * sh * 0.42);

  let bestScore = -1;
  let bestBoundarySeg: Vec2[] | null = null;

  for (let sy = 2; sy < sh - 2; sy++) {
    for (let sx = 2; sx < sw - 2; sx++) {
      const i0 = sy * sw + sx;
      if (closed[i0] === 0 || vis[i0] !== 0) continue;

      let head = 0, tail = 0;
      qx[tail] = sx;
      qy[tail] = sy;
      tail++;
      vis[i0] = 1;

      let sumX = 0, sumY = 0, count = 0;
      let minX = sx, maxX = sx, minY = sy, maxY = sy;
      let containsFocus = false;
      const borderPts: Vec2[] = [];

      while (head < tail) {
        const x = qx[head];
        const y = qy[head];
        head++;
        count++;
        sumX += x;
        sumY += y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;

        if (
          focusPointNorm &&
          Math.abs(x - focusX) <= 8 &&
          Math.abs(y - focusY) <= 8
        ) {
          containsFocus = true;
        }

        let isEdge = false;
        const neighbors: [number, number][] = [
          [x + 1, y],
          [x - 1, y],
          [x, y + 1],
          [x, y - 1],
        ];
        for (const [nx, ny] of neighbors) {
          if (nx < 0 || nx >= sw || ny < 0 || ny >= sh) {
            isEdge = true;
            continue;
          }
          const ni = ny * sw + nx;
          if (closed[ni] === 0) {
            isEdge = true;
          } else if (vis[ni] === 0) {
            vis[ni] = 1;
            qx[tail] = nx;
            qy[tail] = ny;
            tail++;
          }
        }
        if (isEdge) {
          borderPts.push({ x, y });
        }
      }

      if (count < minBlobPx || count > maxBlobPx || borderPts.length < 8) continue;

      // Reject ANY blob touching the outer frame border (eliminates cutting mats, desks, hands!)
      // unless the user explicitly tapped inside it
      const touchesBorder = minX <= 2 || minY <= 2 || maxX >= sw - 3 || maxY >= sh - 3;
      if (touchesBorder && !containsFocus) continue;

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (Math.max(bw, bh) / Math.max(1, Math.min(bw, bh)) > 9.5) continue;

      const cx = sumX / count;
      const cy = sumY / count;
      const distNorm = Math.hypot(cx - focusX, cy - focusY) / diag;

      let score = count * (1.3 - 0.6 * Math.min(distNorm, 1.0));
      if (focusPointNorm) {
        score = containsFocus ? count * 1000 : count / Math.max(0.05, distNorm * 5);
      }

      if (score > bestScore) {
        bestScore = score;
        bestBoundarySeg = borderPts;
      }
    }
  }

  // If user tapped a stone (focusPointNorm) and auto mask still missed it (e.g., translucent quartz),
  // grow a localized seed-color region directly around the tapped pixel
  if (!bestBoundarySeg && focusPointNorm) {
    const fx = Math.max(3, Math.min(sw - 4, Math.round(focusX)));
    const fy = Math.max(3, Math.min(sh - 4, Math.round(focusY)));
    if (excluded[fy * sw + fx] === 0) {
      let sYr = 0, sCbr = 0, sCrr = 0, nSeed = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const i = (fy + dy) * sw + (fx + dx);
          sYr += sY[i];
          sCbr += sCb[i];
          sCrr += sCr[i];
          nSeed++;
        }
      }
      const seedY = sYr / nSeed;
      const seedCb = sCbr / nSeed;
      const seedCr = sCrr / nSeed;
      const seedVsBg = Math.hypot(seedY - bgY, (seedCb - bgCb) * 1.4, (seedCr - bgCr) * 1.4);

      if (seedVsBg > 16) {
        const seedVis = new Uint8Array(sw * sh);
        let head = 0, tail = 0;
        qx[tail] = fx;
        qy[tail] = fy;
        tail++;
        seedVis[fy * sw + fx] = 1;
        const borderPts: Vec2[] = [];
        let count = 0;

        while (head < tail && count < maxBlobPx) {
          const x = qx[head];
          const y = qy[head];
          head++;
          count++;
          let isEdge = false;
          const neighbors: [number, number][] = [
            [x + 1, y],
            [x - 1, y],
            [x, y + 1],
            [x, y - 1],
          ];
          for (const [nx, ny] of neighbors) {
            if (nx <= 1 || nx >= sw - 2 || ny <= 1 || ny >= sh - 2) {
              isEdge = true;
              continue;
            }
            const ni = ny * sw + nx;
            if (excluded[ni] === 1) {
              isEdge = true;
              continue;
            }
            const dSeed = Math.hypot(sY[ni] - seedY, (sCb[ni] - seedCb) * 1.4, (sCr[ni] - seedCr) * 1.4);
            const dBg = Math.hypot(sY[ni] - bgY, (sCb[ni] - bgCb) * 1.4, (sCr[ni] - bgCr) * 1.4);
            if (dSeed < dBg * 1.05 && dBg > 14) {
              if (seedVis[ni] === 0) {
                seedVis[ni] = 1;
                qx[tail] = nx;
                qy[tail] = ny;
                tail++;
              }
            } else {
              isEdge = true;
            }
          }
          if (isEdge) borderPts.push({ x, y });
        }

        if (count >= minBlobPx && borderPts.length >= 8) {
          bestBoundarySeg = borderPts;
        }
      }
    }
  }

  if (!bestBoundarySeg || bestBoundarySeg.length < 8) return null;

  // Use 3D elevated-plane homography at Z = elevationMm for accurate stone size
  // while keeping table-plane Z=0 homography for marker exclusion & halo sampling!
  const elevated = shiftHomographyToElevation(marker.homographyMmToPx, w, h, elevationMm);
  const H_stone_px_to_mm = elevated ? elevated.pxToMm : H_px_to_mm;
  const H_stone_mm_to_px = elevated ? elevated.mmToPx : marker.homographyMmToPx;

  // Project stone boundary points into flat real-world millimeter coordinates at stone elevation
  const mmPts: Vec2[] = [];
  for (let i = 0; i < bestBoundarySeg.length; i++) {
    const p = bestBoundarySeg[i];
    const ox = (p.x + 0.5) * invScaleX;
    const oy = (p.y + 0.5) * invScaleY;
    const mm = applyHomography(H_stone_px_to_mm, ox, oy);
    // Sanity bound: stone within 500mm of marker
    if (Math.abs(mm.x) < 500 && Math.abs(mm.y) < 500) {
      mmPts.push(mm);
    }
  }

  if (mmPts.length < 6) return null;

  const hullMm = convexHull(mmPts);
  const rectMm = minAreaRectFromHull(hullMm);
  if (!rectMm) return null;

  // Sanity guard against extreme perspective blow-up
  if (rectMm.lengthMm < 3 || rectMm.lengthMm > 450 || rectMm.widthMm < 2 || rectMm.widthMm > 450) {
    return null;
  }

  const boxCornersPx: [Vec2, Vec2, Vec2, Vec2] = [
    applyHomography(H_stone_mm_to_px, rectMm.cornersMm[0].x, rectMm.cornersMm[0].y),
    applyHomography(H_stone_mm_to_px, rectMm.cornersMm[1].x, rectMm.cornersMm[1].y),
    applyHomography(H_stone_mm_to_px, rectMm.cornersMm[2].x, rectMm.cornersMm[2].y),
    applyHomography(H_stone_mm_to_px, rectMm.cornersMm[3].x, rectMm.cornersMm[3].y),
  ];

  const majorAxisPx: [Vec2, Vec2] = [
    applyHomography(H_stone_mm_to_px, rectMm.majorAxisMm[0].x, rectMm.majorAxisMm[0].y),
    applyHomography(H_stone_mm_to_px, rectMm.majorAxisMm[1].x, rectMm.majorAxisMm[1].y),
  ];
  const minorAxisPx: [Vec2, Vec2] = [
    applyHomography(H_stone_mm_to_px, rectMm.minorAxisMm[0].x, rectMm.minorAxisMm[0].y),
    applyHomography(H_stone_mm_to_px, rectMm.minorAxisMm[1].x, rectMm.minorAxisMm[1].y),
  ];

  const contourPx = hullMm.map((p) => applyHomography(H_stone_mm_to_px, p.x, p.y));
  const centerPx: Vec2 = {
    x: (boxCornersPx[0].x + boxCornersPx[1].x + boxCornersPx[2].x + boxCornersPx[3].x) * 0.25,
    y: (boxCornersPx[0].y + boxCornersPx[1].y + boxCornersPx[2].y + boxCornersPx[3].y) * 0.25,
  };

  const lengthMm = Math.round(rectMm.lengthMm * 10) / 10;
  const widthMm = Math.round(rectMm.widthMm * 10) / 10;
  const lengthCm = Math.round((rectMm.lengthMm / 10) * 100) / 100;
  const widthCm = Math.round((rectMm.widthMm / 10) * 100) / 100;
  const areaCm2 = Math.round((polygonArea(hullMm) / 100) * 100) / 100;

  return {
    lengthMm,
    widthMm,
    lengthCm,
    widthCm,
    areaCm2,
    boxCornersPx,
    majorAxisPx,
    minorAxisPx,
    contourPx,
    centerPx,
    formattedCm: `${lengthCm.toFixed(2)} x ${widthCm.toFixed(2)} cm`,
    formattedMm: `${lengthMm.toFixed(1)} x ${widthMm.toFixed(1)} mm`,
  };
}

// ============================================================================
// 6. Stateful Real-Time Frame Processor (Calibration Cache + Rolling Median)
// ============================================================================

function lerpVec2(prev: Vec2, next: Vec2, alpha: number): Vec2 {
  return {
    x: prev.x + (next.x - prev.x) * alpha,
    y: prev.y + (next.y - prev.y) * alpha,
  };
}

export class RealtimeStoneTracker {
  private cachedMarker: DetectedAruco | null = null;
  private markerStaleFrames = 0;
  private readonly maxStaleFrames = 10;

  private lengthHistory: number[] = [];
  private widthHistory: number[] = [];
  private readonly medianWindow = 7;

  private smoothedStone: RealtimeStoneResult | null = null;
  private stoneMissFrames = 0;
  private grayBuf: Uint8Array | null = null;

  reset(): void {
    this.cachedMarker = null;
    this.markerStaleFrames = 0;
    this.lengthHistory = [];
    this.widthHistory = [];
    this.smoothedStone = null;
    this.stoneMissFrames = 0;
  }

  processFrame(
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    options: RealtimeOptions
  ): RealtimeFrameOutput {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    if (!this.grayBuf || this.grayBuf.length !== width * height) {
      this.grayBuf = new Uint8Array(width * height);
    }
    const gray = this.grayBuf;
    for (let i = 0, p = 0; i < gray.length; i++, p += 4) {
      gray[i] = (77 * rgba[p] + 150 * rgba[p + 1] + 29 * rgba[p + 2]) >> 8;
    }

    const foundMarker = detectArucoInGray(
      gray,
      width,
      height,
      options.markerSizeMm,
      options.dictionary
    );

    let activeMarker: DetectedAruco | null = null;
    let stale = false;

    if (foundMarker) {
      // Smooth marker corners slightly if same ID stayed close
      if (this.cachedMarker && this.cachedMarker.id === foundMarker.id) {
        const jump = Math.hypot(
          foundMarker.corners[0].x - this.cachedMarker.corners[0].x,
          foundMarker.corners[0].y - this.cachedMarker.corners[0].y
        );
        if (jump < 28) {
          const alpha = 0.55;
          const smoothCorners: [Vec2, Vec2, Vec2, Vec2] = [
            lerpVec2(this.cachedMarker.corners[0], foundMarker.corners[0], alpha),
            lerpVec2(this.cachedMarker.corners[1], foundMarker.corners[1], alpha),
            lerpVec2(this.cachedMarker.corners[2], foundMarker.corners[2], alpha),
            lerpVec2(this.cachedMarker.corners[3], foundMarker.corners[3], alpha),
          ];
          const s = options.markerSizeMm;
          const H_p2m = computeHomography(smoothCorners, [
            { x: 0, y: 0 },
            { x: s, y: 0 },
            { x: s, y: s },
            { x: 0, y: s },
          ]);
          const H_m2p = H_p2m ? invertHomography(H_p2m) : null;
          if (H_p2m && H_m2p) {
            foundMarker.corners = smoothCorners;
            foundMarker.homographyPxToMm = H_p2m;
            foundMarker.homographyMmToPx = H_m2p;
          }
        }
      }
      this.cachedMarker = foundMarker;
      this.markerStaleFrames = 0;
      activeMarker = foundMarker;
    } else if (this.cachedMarker && this.markerStaleFrames < this.maxStaleFrames) {
      this.markerStaleFrames++;
      activeMarker = this.cachedMarker;
      stale = true;
    } else {
      this.cachedMarker = null;
      this.lengthHistory = [];
      this.widthHistory = [];
      this.smoothedStone = null;
    }

    let finalStone: RealtimeStoneResult | null = null;

    if (activeMarker) {
      const rawStone = segmentAndMeasureStoneRealtime(
        rgba,
        width,
        height,
        activeMarker,
        options.sensitivity,
        options.focusPointNorm,
        options.elevationMm ?? 0
      );

      if (rawStone) {
        this.stoneMissFrames = 0;

        // Reset rolling median if user pointed camera at a very different stone
        if (
          this.smoothedStone &&
          Math.hypot(
            rawStone.centerPx.x - this.smoothedStone.centerPx.x,
            rawStone.centerPx.y - this.smoothedStone.centerPx.y
          ) >
            Math.min(width, height) * 0.25
        ) {
          this.lengthHistory = [];
          this.widthHistory = [];
          this.smoothedStone = null;
        }

        this.lengthHistory.push(rawStone.lengthMm);
        this.widthHistory.push(rawStone.widthMm);
        if (this.lengthHistory.length > this.medianWindow) this.lengthHistory.shift();
        if (this.widthHistory.length > this.medianWindow) this.widthHistory.shift();

        const sortedL = this.lengthHistory.slice().sort((a, b) => a - b);
        const sortedW = this.widthHistory.slice().sort((a, b) => a - b);
        const medL = sortedL[sortedL.length >> 1];
        const medW = sortedW[sortedW.length >> 1];

        const prev = this.smoothedStone;
        const alpha = 0.42;
        const boxCornersPx: [Vec2, Vec2, Vec2, Vec2] = prev
          ? [
              lerpVec2(prev.boxCornersPx[0], rawStone.boxCornersPx[0], alpha),
              lerpVec2(prev.boxCornersPx[1], rawStone.boxCornersPx[1], alpha),
              lerpVec2(prev.boxCornersPx[2], rawStone.boxCornersPx[2], alpha),
              lerpVec2(prev.boxCornersPx[3], rawStone.boxCornersPx[3], alpha),
            ]
          : rawStone.boxCornersPx;

        const majorAxisPx: [Vec2, Vec2] = prev
          ? [
              lerpVec2(prev.majorAxisPx[0], rawStone.majorAxisPx[0], alpha),
              lerpVec2(prev.majorAxisPx[1], rawStone.majorAxisPx[1], alpha),
            ]
          : rawStone.majorAxisPx;

        const minorAxisPx: [Vec2, Vec2] = prev
          ? [
              lerpVec2(prev.minorAxisPx[0], rawStone.minorAxisPx[0], alpha),
              lerpVec2(prev.minorAxisPx[1], rawStone.minorAxisPx[1], alpha),
            ]
          : rawStone.minorAxisPx;

        const lengthCm = Math.round((medL / 10) * 100) / 100;
        const widthCm = Math.round((medW / 10) * 100) / 100;

        finalStone = {
          ...rawStone,
          lengthMm: Math.round(medL * 10) / 10,
          widthMm: Math.round(medW * 10) / 10,
          lengthCm,
          widthCm,
          boxCornersPx,
          majorAxisPx,
          minorAxisPx,
          formattedCm: `${lengthCm.toFixed(2)} x ${widthCm.toFixed(2)} cm`,
          formattedMm: `${medL.toFixed(1)} x ${medW.toFixed(1)} mm`,
        };
        this.smoothedStone = finalStone;
      } else if (this.smoothedStone && this.stoneMissFrames < 5) {
        this.stoneMissFrames++;
        finalStone = this.smoothedStone;
      } else {
        this.smoothedStone = null;
      }
    }

    const t1 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      frameWidth: width,
      frameHeight: height,
      calibrated: Boolean(activeMarker),
      calibrationStale: stale,
      marker: activeMarker,
      stone: finalStone,
      processingMs: Math.round((t1 - t0) * 10) / 10,
    };
  }
}
