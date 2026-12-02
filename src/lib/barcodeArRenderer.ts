/**
 * Real-Time AR Barcode Detection & Canvas Overlay Renderer
 *
 * Matches the precision AR aesthetic of Crystal's stone measurement scanner
 * (`arOverlayRenderer.ts` + `RealtimeCameraScanner.tsx`):
 *  - Exact `object-cover` video-to-canvas coordinate transform with Retina DPR
 *  - Hairline corner viewfinder brackets + subtle reduced-motion-aware scan beam
 *  - Live 4-corner polygon lock around detected barcodes / QR codes
 *  - Non-occluding external micro-pill badge (`drawMicroPill`) showing match status
 */

import { drawMicroPill } from './arOverlayRenderer';
import type { Vec2 } from './realtimeVision';

export interface NativeDetectedBarcode {
  rawValue?: string;
  format?: string;
  cornerPoints?: Array<{ x: number; y: number }>;
  boundingBox?: { x: number; y: number; width: number; height: number };
}

export interface BrowserBarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<NativeDetectedBarcode[]>;
}

export interface ZXingResultPoint {
  getX?: () => number;
  getY?: () => number;
  x?: number;
  y?: number;
}

export interface ZXingDecodeResult {
  getText(): string;
  getResultPoints?: () => ZXingResultPoint[];
}

export interface ZXingReaderInstance {
  decodeFromCanvas(canvas: HTMLCanvasElement): ZXingDecodeResult | null;
}

export interface PackingScannerWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
  BarcodeDetector?: new (options: { formats: string[] }) => BrowserBarcodeDetectorInstance;
  ZXing?: {
    BrowserMultiFormatReader: new () => ZXingReaderInstance;
  };
}

export interface DetectedBarcodeHit {
  rawValue: string;
  format?: string;
  corners: Vec2[];
  frameWidth: number;
  frameHeight: number;
  engine: 'native' | 'zxing';
}

export type ArMatchTone = 'success' | 'warning' | 'error' | 'info';

export interface TrackedBarcodeOverlay {
  code: string;
  label: string;
  tone: ArMatchTone;
  corners: Vec2[];
  frameWidth: number;
  frameHeight: number;
  detectedAt: number;
}

export type VideoRotationDeg = 0 | 90 | 180 | 270;

export interface CoverTransform {
  toScreen: (pt: Vec2) => Vec2;
}

export function getVideoScreenTransform(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  frameW: number,
  frameH: number,
  opts?: {
    fit?: 'cover' | 'contain';
    rotationDeg?: VideoRotationDeg;
    mirrorX?: boolean;
  }
): CoverTransform | null {
  if (!video.videoWidth || !video.videoHeight || !frameW || !frameH) return null;
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (!cw || !ch) return null;

  const vw = video.videoWidth;
  const vh = video.videoHeight;
  const rotationDeg = opts?.rotationDeg ?? 0;
  const mirrorX = opts?.mirrorX ?? false;
  const isRotatedSideways = rotationDeg === 90 || rotationDeg === 270;
  const fit = isRotatedSideways ? 'contain' : opts?.fit ?? 'cover';

  const boxW = isRotatedSideways ? ch : cw;
  const boxH = isRotatedSideways ? cw : ch;
  const scale =
    fit === 'cover' ? Math.max(boxW / vw, boxH / vh) : Math.min(boxW / vw, boxH / vh);
  const dispW = vw * scale;
  const dispH = vh * scale;

  return {
    toScreen: (pt: Vec2): Vec2 => {
      const x0 = (pt.x / frameW - 0.5) * dispW;
      const y0 = (pt.y / frameH - 0.5) * dispH;

      let rx = x0;
      let ry = y0;
      if (rotationDeg === 90) {
        rx = -y0;
        ry = x0;
      } else if (rotationDeg === 180) {
        rx = -x0;
        ry = -y0;
      } else if (rotationDeg === 270) {
        rx = y0;
        ry = -x0;
      }

      if (mirrorX) {
        rx = -rx;
      }

      return {
        x: cw / 2 + rx,
        y: ch / 2 + ry,
      };
    },
  };
}

function buildQuadFromZxingPoints(
  points: ZXingResultPoint[],
  frameW: number,
  frameH: number
): Vec2[] {
  const coords: Vec2[] = points
    .map((p) => ({
      x: typeof p.getX === 'function' ? p.getX() : Number(p.x ?? 0),
      y: typeof p.getY === 'function' ? p.getY() : Number(p.y ?? 0),
    }))
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));

  if (coords.length === 0) {
    // Fallback centered box
    const bx = frameW * 0.25;
    const by = frameH * 0.35;
    const bw = frameW * 0.5;
    const bh = frameH * 0.3;
    return [
      { x: bx, y: by },
      { x: bx + bw, y: by },
      { x: bx + bw, y: by + bh },
      { x: bx, y: by + bh },
    ];
  }

  if (coords.length === 2) {
    // 1D barcode scanline: expand perpendicular to form a clean barcode rectangle
    const [a, b] = coords;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const halfH = Math.max(16, Math.min(44, len * 0.22));
    const nx = (-dy / len) * halfH;
    const ny = (dx / len) * halfH;
    return [
      { x: a.x + nx, y: a.y + ny },
      { x: b.x + nx, y: b.y + ny },
      { x: b.x - nx, y: b.y - ny },
      { x: a.x - nx, y: a.y - ny },
    ];
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of coords) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const pad = 10;
  return [
    { x: Math.max(0, minX - pad), y: Math.max(0, minY - pad) },
    { x: Math.min(frameW, maxX + pad), y: Math.max(0, minY - pad) },
    { x: Math.min(frameW, maxX + pad), y: Math.min(frameH, maxY + pad) },
    { x: Math.max(0, minX - pad), y: Math.min(frameH, maxY + pad) },
  ];
}

export async function detectBarcodeFrame(
  video: HTMLVideoElement,
  workCanvas: HTMLCanvasElement,
  refs: {
    nativeDetector: BrowserBarcodeDetectorInstance | null;
    zxingReader: ZXingReaderInstance | null;
  }
): Promise<DetectedBarcodeHit | null> {
  if (typeof window === 'undefined' || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    return null;
  }

  const win = window as PackingScannerWindow;

  // Strategy A: Native BarcodeDetector (Chrome, Edge, macOS/iOS Safari, Android Chrome)
  if (win.BarcodeDetector) {
    try {
      if (!refs.nativeDetector) {
        refs.nativeDetector = new win.BarcodeDetector({
          formats: ['code_128', 'code_39', 'ean_13', 'ean_8', 'qr_code', 'codabar', 'itf'],
        });
      }
      const hits = await refs.nativeDetector.detect(video);
      if (hits && hits.length > 0) {
        const hit = hits.find((h) => Boolean(h.rawValue && h.rawValue.trim()));
        if (hit && hit.rawValue) {
          let corners: Vec2[] = [];
          if (Array.isArray(hit.cornerPoints) && hit.cornerPoints.length >= 4) {
            corners = hit.cornerPoints.slice(0, 4).map((p) => ({ x: p.x, y: p.y }));
          } else if (hit.boundingBox) {
            const { x, y, width, height } = hit.boundingBox;
            corners = [
              { x, y },
              { x: x + width, y },
              { x: x + width, y: y + height },
              { x, y: y + height },
            ];
          }
          return {
            rawValue: hit.rawValue.trim(),
            format: hit.format,
            corners,
            frameWidth: video.videoWidth,
            frameHeight: video.videoHeight,
            engine: 'native',
          };
        }
      }
    } catch {
      // Fall back to ZXing below
    }
  }

  // Strategy B: ZXing Javascript Decoder fallback using reused work canvas
  if (win.ZXing) {
    try {
      if (!refs.zxingReader) {
        refs.zxingReader = new win.ZXing.BrowserMultiFormatReader();
      }
      const maxSide = 720;
      const scale = Math.min(1, maxSide / Math.max(video.videoWidth, video.videoHeight));
      const ww = Math.max(160, Math.round(video.videoWidth * scale));
      const wh = Math.max(120, Math.round(video.videoHeight * scale));
      if (workCanvas.width !== ww || workCanvas.height !== wh) {
        workCanvas.width = ww;
        workCanvas.height = wh;
      }
      const wctx = workCanvas.getContext('2d', { willReadFrequently: true });
      if (wctx) {
        wctx.drawImage(video, 0, 0, ww, wh);
        const res = refs.zxingReader.decodeFromCanvas(workCanvas);
        if (res && res.getText()) {
          const rawPts = typeof res.getResultPoints === 'function' ? res.getResultPoints() || [] : [];
          return {
            rawValue: res.getText().trim(),
            corners: buildQuadFromZxingPoints(rawPts, ww, wh),
            frameWidth: ww,
            frameHeight: wh,
            engine: 'zxing',
          };
        }
      }
    } catch {
      // No barcode in frame
    }
  }

  return null;
}

const TONE_PALETTE: Record<
  ArMatchTone,
  { stroke: string; fill: string; pillBg: string; dot: string }
> = {
  success: {
    stroke: '#34d399',
    fill: 'rgba(52, 211, 153, 0.14)',
    pillBg: 'rgba(6, 95, 70, 0.9)',
    dot: '#34d399',
  },
  warning: {
    stroke: '#f59e0b',
    fill: 'rgba(245, 158, 11, 0.14)',
    pillBg: 'rgba(180, 83, 9, 0.9)',
    dot: '#fbbf24',
  },
  error: {
    stroke: '#fb7185',
    fill: 'rgba(251, 113, 133, 0.14)',
    pillBg: 'rgba(159, 18, 57, 0.9)',
    dot: '#fb7185',
  },
  info: {
    stroke: '#a78bfa',
    fill: 'rgba(167, 139, 250, 0.14)',
    pillBg: 'rgba(24, 24, 27, 0.88)',
    dot: '#c4b5fd',
  },
};

export interface BarcodeArOverlayOptions {
  video: HTMLVideoElement;
  canvas: HTMLCanvasElement;
  tracked: TrackedBarcodeOverlay | null;
  guidanceText: string;
  autoScanEnabled: boolean;
  prefersReducedMotion: boolean;
  nowMs: number;
  fit?: 'cover' | 'contain';
  rotationDeg?: VideoRotationDeg;
  mirrorX?: boolean;
}

const TRACK_TTL_MS = 1450;
const TRACK_FADE_MS = 450;

export function renderBarcodeArOverlay(opts: BarcodeArOverlayOptions): void {
  const {
    video,
    canvas,
    tracked,
    guidanceText,
    autoScanEnabled,
    prefersReducedMotion,
    nowMs,
    fit = 'cover',
    rotationDeg = 0,
    mirrorX = false,
  } = opts;
  const cw = canvas.clientWidth;
  const ch = canvas.clientHeight;
  if (!cw || !ch) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.round(cw * dpr);
  const targetH = Math.round(ch * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, cw, ch);

  const topSafeY = 54;
  const bottomSafeY = ch - 48;
  const bounds = { minX: 12, maxX: cw - 12, minY: topSafeY, maxY: bottomSafeY };

  // Compute active tracked overlay alpha (smooth decay like stone measurement stale state)
  let activeAlpha = 0;
  if (tracked) {
    const age = nowMs - tracked.detectedAt;
    if (age >= 0 && age < TRACK_TTL_MS) {
      activeAlpha =
        age > TRACK_TTL_MS - TRACK_FADE_MS
          ? Math.max(0, (TRACK_TTL_MS - age) / TRACK_FADE_MS)
          : 1;
    }
  }

  // 1. Subtle Precision Corner Reticle (mirrors arOverlayRenderer.ts)
  const marginX = Math.max(36, cw * 0.14);
  const marginY = Math.max(topSafeY + 14, ch * 0.19);
  const rw = Math.max(120, cw - marginX * 2);
  const rh = Math.max(96, Math.min(ch - marginY * 2, bottomSafeY - marginY - 26));
  const rx = (cw - rw) / 2;
  const ry = Math.max(topSafeY + 12, (ch - rh) / 2 - 4);
  const corner = Math.min(22, Math.max(14, Math.min(rw, rh) * 0.14));

  const reticleStroke =
    activeAlpha > 0.25 && tracked
      ? TONE_PALETTE[tracked.tone].stroke
      : autoScanEnabled
      ? 'rgba(255, 255, 255, 0.52)'
      : 'rgba(255, 255, 255, 0.24)';

  ctx.save();
  ctx.strokeStyle = reticleStroke;
  ctx.lineWidth = activeAlpha > 0.25 ? 2 : 1.6;
  ctx.lineCap = 'round';

  const drawCorner = (x: number, y: number, dx: number, dy: number) => {
    ctx.beginPath();
    ctx.moveTo(x + dx * corner, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * corner);
    ctx.stroke();
  };
  drawCorner(rx, ry, 1, 1);
  drawCorner(rx + rw, ry, -1, 1);
  drawCorner(rx + rw, ry + rh, -1, -1);
  drawCorner(rx, ry + rh, 1, -1);

  // Subtle hairline scan sweep inside reticle while actively searching
  if (autoScanEnabled && activeAlpha === 0 && !prefersReducedMotion) {
    const period = 2400;
    const phase = (nowMs % period) / period;
    // Smooth triangle wave 0 -> 1 -> 0
    const yNorm = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
    const sweepY = ry + 10 + yNorm * (rh - 20);
    const grad = ctx.createLinearGradient(rx + 12, sweepY, rx + rw - 12, sweepY);
    grad.addColorStop(0, 'rgba(52, 211, 153, 0)');
    grad.addColorStop(0.5, 'rgba(52, 211, 153, 0.65)');
    grad.addColorStop(1, 'rgba(52, 211, 153, 0)');
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(rx + 12, sweepY);
    ctx.lineTo(rx + rw - 12, sweepY);
    ctx.stroke();
  }
  ctx.restore();

  // 2. Live AR Tracked Barcode Quad + Non-Occluding Micro-Pill
  if (tracked && activeAlpha > 0.02) {
    const palette = TONE_PALETTE[tracked.tone];
    const xform = getVideoScreenTransform(
      video,
      canvas,
      tracked.frameWidth,
      tracked.frameHeight,
      { fit, rotationDeg, mirrorX }
    );
    let screenPts: Vec2[] = [];

    if (xform && tracked.corners.length >= 3) {
      screenPts = tracked.corners.map(xform.toScreen);
    } else {
      // Fallback centered quad inside reticle when decoder returned no corner points
      screenPts = [
        { x: rx + rw * 0.2, y: ry + rh * 0.3 },
        { x: rx + rw * 0.8, y: ry + rh * 0.3 },
        { x: rx + rw * 0.8, y: ry + rh * 0.7 },
        { x: rx + rw * 0.2, y: ry + rh * 0.7 },
      ];
    }

    ctx.save();
    ctx.globalAlpha = activeAlpha;

    // Translucent quad fill + crisp hairline polygon border (same visual grammar as ArUco lock)
    ctx.fillStyle = palette.fill;
    ctx.strokeStyle = palette.stroke;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(screenPts[0].x, screenPts[0].y);
    for (let i = 1; i < screenPts.length; i++) {
      ctx.lineTo(screenPts[i].x, screenPts[i].y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Precision corner vertices
    for (const pt of screenPts) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 3.6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.dot;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Place compact non-occluding micro-pill cleanly above the detected barcode quad
    const cx = screenPts.reduce((acc, p) => acc + p.x, 0) / screenPts.length;
    const minY = Math.min(...screenPts.map((p) => p.y));
    const maxY = Math.max(...screenPts.map((p) => p.y));
    const labelY = minY - 14 >= topSafeY + 12 ? minY - 14 : maxY + 14;

    drawMicroPill(
      ctx,
      tracked.label,
      cx,
      labelY,
      palette.pillBg,
      '#ffffff',
      cw < 420 ? 10 : 11,
      bounds
    );

    ctx.restore();
  } else if (guidanceText) {
    // 3. Minimal external guidance pill below reticle
    drawMicroPill(
      ctx,
      guidanceText,
      cw / 2,
      Math.min(bottomSafeY - 8, ry + rh + 22),
      'rgba(24, 24, 27, 0.78)',
      '#f4f4f5',
      cw < 420 ? 10 : 11,
      bounds
    );
  }

  ctx.restore();
}
