/**
 * Shared Precision AR Overlay Renderer (iPhone Fullscreen Scanner & Mac Live Receiver).
 *
 * Designed so lines and numbers NEVER obscure the stone:
 *  - Hairline 1.4px caliper axes with 4.5px end-cap ticks
 *  - Subtle 1.2px contour outline + 8% tint so stone surface stays crisp
 *  - Compact 9.5px micro-pills placed OUTSIDE the stone bounding box via
 *    outward normal/axis projection (zero overlap with the stone or each other)
 */

import { RealtimeFrameOutput, Vec2, applyHomography } from './realtimeVision';

export interface OverlayTransform {
  toScreen: (pt: Vec2) => Vec2;
}

export interface OverlayRenderOptions {
  cw: number;
  ch: number;
  markerSizeMm: number;
  manualAbMode: boolean;
  manualPtsWork: Vec2[];
  focusPointNorm: Vec2 | null;
  topSafeY?: number; // e.g. 76px on iPhone below top HUD, 16px on Mac stage
  bottomSafeY?: number; // e.g. ch - 195 on iPhone above bottom HUD, ch - 16 on Mac
}

export function drawMicroPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  bgColor: string,
  textColor = '#ffffff',
  fontSize = 9.5,
  bounds?: { minX: number; maxX: number; minY: number; maxY: number }
): { cx: number; cy: number; w: number; h: number } {
  ctx.save();
  ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const metrics = ctx.measureText(text);
  const padX = 5;
  const padY = 2.5;
  const w = metrics.width + padX * 2;
  const h = fontSize + padY * 2;

  let finalCx = cx;
  let finalCy = cy;
  if (bounds) {
    finalCx = Math.max(bounds.minX + w / 2, Math.min(bounds.maxX - w / 2, finalCx));
    finalCy = Math.max(bounds.minY + h / 2, Math.min(bounds.maxY - h / 2, finalCy));
  }

  const x = finalCx - w / 2;
  const y = finalCy - h / 2;
  const r = 4.5;

  ctx.fillStyle = bgColor;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, finalCx, finalCy + 0.4);
  ctx.restore();

  return { cx: finalCx, cy: finalCy, w, h };
}

function measureMicroPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontSize = 9.5
): { w: number; h: number } {
  ctx.save();
  ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const w = ctx.measureText(text).width + 10;
  const h = fontSize + 5;
  ctx.restore();
  return { w, h };
}

function drawFineCaliperLine(
  ctx: CanvasRenderingContext2D,
  p1: Vec2,
  p2: Vec2,
  color: string
) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 5) return;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const tickLen = 4.5;

  ctx.save();
  ctx.lineCap = 'round';

  // Crisp subtle halo so hairline stays legible over both dark & light stones
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  // Hairline colored caliper shaft
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  // Compact perpendicular end-cap ticks + tiny dots
  for (const pt of [p1, p2]) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pt.x - nx * tickLen, pt.y - ny * tickLen);
    ctx.lineTo(pt.x + nx * tickLen, pt.y + ny * tickLen);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 1.35;
    ctx.beginPath();
    ctx.moveTo(pt.x - nx * tickLen, pt.y - ny * tickLen);
    ctx.lineTo(pt.x + nx * tickLen, pt.y + ny * tickLen);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Place a micro-pill cleanly OUTSIDE the stone box edge `anchor` pointing away from `center`.
 */
function placeExternalAxisPill(
  ctx: CanvasRenderingContext2D,
  anchor: Vec2,
  center: Vec2,
  text: string,
  dotColor: string,
  bounds: { minX: number; maxX: number; minY: number; maxY: number },
  fontSize = 9.5
): Vec2 {
  let dx = anchor.x - center.x;
  let dy = anchor.y - center.y;
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;

  const { w, h } = measureMicroPill(ctx, text, fontSize);
  // Distance along unit ray so the pill rectangle clears the anchor point completely
  const clearance = Math.abs(dx) * (w * 0.5) + Math.abs(dy) * (h * 0.5) + 7;
  const targetCx = anchor.x + dx * clearance;
  const targetCy = anchor.y + dy * clearance;

  // Hairline leader tick from anchor toward pill
  ctx.save();
  ctx.strokeStyle = dotColor;
  ctx.globalAlpha = 0.8;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 2]);
  ctx.beginPath();
  ctx.moveTo(anchor.x, anchor.y);
  ctx.lineTo(anchor.x + dx * 6, anchor.y + dy * 6);
  ctx.stroke();
  ctx.restore();

  const placed = drawMicroPill(
    ctx,
    text,
    targetCx,
    targetCy,
    'rgba(24, 24, 27, 0.84)',
    '#ffffff',
    fontSize,
    bounds
  );
  return { x: placed.cx, y: placed.cy };
}

export function renderArMeasureOverlay(
  ctx: CanvasRenderingContext2D,
  out: RealtimeFrameOutput,
  xform: OverlayTransform,
  opts: OverlayRenderOptions
): void {
  const { cw, ch, markerSizeMm, manualAbMode, manualPtsWork, focusPointNorm } = opts;
  const topY = opts.topSafeY ?? 14;
  const bottomY = opts.bottomSafeY ?? ch - 14;
  const bounds = { minX: 8, maxX: cw - 8, minY: topY, maxY: bottomY };
  const fontSize = cw < 420 ? 9 : 9.5;

  // 1. Uncalibrated reticle
  if (!out.calibrated || !out.marker) {
    const margin = Math.min(cw, ch) * 0.14;
    const rx = margin;
    const ry = Math.max(topY + 14, ch * 0.18);
    const rw = cw - margin * 2;
    const rh = Math.max(100, bottomY - ry - 38);
    const corner = 20;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 1.8;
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

    drawMicroPill(
      ctx,
      `ส่องให้เห็นแผ่น ArUco (${markerSizeMm}mm) คู่กับก้อนหิน`,
      cw / 2,
      Math.min(bottomY - 14, ry + rh + 20),
      'rgba(24, 24, 27, 0.78)',
      '#f4f4f5',
      11,
      bounds
    );
    return;
  }

  // 2. ArUco Calibration Lock Quad (hairline border + compact tag)
  const mPts = out.marker.corners.map(xform.toScreen);
  const markerColor = out.calibrationStale ? '#f59e0b' : '#34d399';

  ctx.strokeStyle = markerColor;
  ctx.fillStyle = out.calibrationStale
    ? 'rgba(245, 158, 11, 0.10)'
    : 'rgba(52, 211, 153, 0.10)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(mPts[0].x, mPts[0].y);
  for (let i = 1; i < 4; i++) ctx.lineTo(mPts[i].x, mPts[i].y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  for (const p of mPts) {
    ctx.fillStyle = markerColor;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2.4, 0, Math.PI * 2);
    ctx.fill();
  }

  const mCx = (mPts[0].x + mPts[1].x + mPts[2].x + mPts[3].x) * 0.25;
  const mCy = (mPts[0].y + mPts[1].y + mPts[2].y + mPts[3].y) * 0.25;
  const mTopY = Math.min(mPts[0].y, mPts[1].y, mPts[2].y, mPts[3].y) - 11;
  drawMicroPill(
    ctx,
    `#${out.marker.id} · ${out.marker.markerSizeMm}mm`,
    mCx,
    mTopY,
    out.calibrationStale ? 'rgba(180, 83, 9, 0.86)' : 'rgba(6, 95, 70, 0.86)',
    '#ffffff',
    fontSize,
    bounds
  );

  // 3. Auto Stone Contour + Fine Caliper Lines + External Non-Occluding Micro-Pills
  if (!manualAbMode && out.stone) {
    const s = out.stone;

    if (s.contourPx.length >= 3) {
      const cPts = s.contourPx.map(xform.toScreen);
      ctx.fillStyle = 'rgba(168, 85, 247, 0.08)';
      ctx.strokeStyle = 'rgba(216, 180, 254, 0.78)';
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(cPts[0].x, cPts[0].y);
      for (let i = 1; i < cPts.length; i++) ctx.lineTo(cPts[i].x, cPts[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    const bPts = s.boxCornersPx.map(xform.toScreen);
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.lineWidth = 1.05;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(bPts[0].x, bPts[0].y);
    for (let i = 1; i < 4; i++) ctx.lineTo(bPts[i].x, bPts[i].y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();

    const maj1 = xform.toScreen(s.majorAxisPx[0]);
    const maj2 = xform.toScreen(s.majorAxisPx[1]);
    const min1 = xform.toScreen(s.minorAxisPx[0]);
    const min2 = xform.toScreen(s.minorAxisPx[1]);
    const stoneCenter = xform.toScreen(s.centerPx);

    drawFineCaliperLine(ctx, maj1, maj2, '#10b981');
    drawFineCaliperLine(ctx, min1, min2, '#f59e0b');

    // Pick major endpoint farther from ArUco marker & prefer upper side -> place L pill OUTSIDE box
    const scoreMaj1 =
      Math.hypot(maj1.x - mCx, maj1.y - mCy) - (maj1.y < maj2.y ? 20 : 0);
    const scoreMaj2 =
      Math.hypot(maj2.x - mCx, maj2.y - mCy) - (maj2.y < maj1.y ? 20 : 0);
    const majAnchor = scoreMaj1 >= scoreMaj2 ? maj1 : maj2;

    const lLabelPos = placeExternalAxisPill(
      ctx,
      majAnchor,
      stoneCenter,
      `L ${s.lengthMm.toFixed(1)}mm`,
      '#10b981',
      bounds,
      fontSize
    );

    // Pick minor endpoint farther from both L pill and ArUco marker -> place W pill OUTSIDE box
    const scoreMin1 =
      Math.hypot(min1.x - lLabelPos.x, min1.y - lLabelPos.y) +
      0.5 * Math.hypot(min1.x - mCx, min1.y - mCy);
    const scoreMin2 =
      Math.hypot(min2.x - lLabelPos.x, min2.y - lLabelPos.y) +
      0.5 * Math.hypot(min2.x - mCx, min2.y - mCy);
    const minAnchor = scoreMin1 >= scoreMin2 ? min1 : min2;

    placeExternalAxisPill(
      ctx,
      minAnchor,
      stoneCenter,
      `W ${s.widthMm.toFixed(1)}mm`,
      '#f59e0b',
      bounds,
      fontSize
    );
  }

  // 4. Optional Live Tap-Focus Reticle (smaller & subtle)
  if (!manualAbMode && focusPointNorm) {
    const fp = focusPointNorm;
    const sc = xform.toScreen({ x: fp.x * out.frameWidth, y: fp.y * out.frameHeight });
    ctx.strokeStyle = 'rgba(192, 132, 252, 0.85)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(sc.x, sc.y, 10, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 5. Live Manual A-B Caliper Line (label offset perpendicularly so line stays clear)
  if (manualAbMode && manualPtsWork.length > 0) {
    const sPts = manualPtsWork.map(xform.toScreen);
    if (manualPtsWork.length === 1) {
      ctx.fillStyle = '#a855f7';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(sPts[0].x, sPts[0].y, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      drawMicroPill(
        ctx,
        'จุด A — แตะวางจุด B',
        sPts[0].x,
        sPts[0].y - 16,
        'rgba(88, 28, 135, 0.88)',
        '#fff',
        fontSize,
        bounds
      );
    } else if (manualPtsWork.length === 2) {
      const mmA = applyHomography(out.marker.homographyPxToMm, manualPtsWork[0].x, manualPtsWork[0].y);
      const mmB = applyHomography(out.marker.homographyPxToMm, manualPtsWork[1].x, manualPtsWork[1].y);
      const dMm = Math.hypot(mmB.x - mmA.x, mmB.y - mmA.y);

      drawFineCaliperLine(ctx, sPts[0], sPts[1], '#a855f7');

      const dx = sPts[1].x - sPts[0].x;
      const dy = sPts[1].y - sPts[0].y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const mx = (sPts[0].x + sPts[1].x) * 0.5 + nx * 14;
      const my = (sPts[0].y + sPts[1].y) * 0.5 + ny * 14;
      drawMicroPill(
        ctx,
        `A–B ${dMm.toFixed(1)}mm`,
        mx,
        my,
        'rgba(88, 28, 135, 0.88)',
        '#ffffff',
        fontSize,
        bounds
      );
    }
  }
}
