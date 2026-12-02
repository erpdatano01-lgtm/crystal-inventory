'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Radio,
  WifiOff,
  Pause,
  Play,
  Copy,
  Check,
  Camera,
  Ruler,
  Crosshair,
  Sparkles,
  Smartphone,
} from 'lucide-react';
import {
  RealtimeStoneTracker,
  RealtimeFrameOutput,
  Vec2,
  applyHomography,
} from '@/lib/realtimeVision';
import { PrintableArucoDict } from '@/lib/arucoMarker';
import {
  DEFAULT_MEASURE_ROOM,
  StreamLinkStatus,
  startLiveVideoReceiver,
} from '@/lib/measureWebRtc';

interface LiveRemoteReceiverProps {
  roomId?: string;
  markerSizeMm: number;
  dictionary: 'AUTO' | PrintableArucoDict;
  sensitivity: number;
  onCaptureFrame: (file: File) => void;
  onStop: () => void;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  cx: number,
  cy: number,
  bgColor: string,
  textColor = '#ffffff',
  fontSize = 13
) {
  ctx.save();
  ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  const metrics = ctx.measureText(text);
  const padX = 9;
  const padY = 5;
  const w = metrics.width + padX * 2;
  const h = fontSize + padY * 2;
  const x = cx - w / 2;
  const y = cy - h / 2;
  const r = 7;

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
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}

function drawAxis(
  ctx: CanvasRenderingContext2D,
  p1: Vec2,
  p2: Vec2,
  color: string,
  label: string,
  offsetSign: number
) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 6) return;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const tick = 9;

  ctx.save();
  ctx.lineCap = 'round';

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  ctx.strokeStyle = color;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  for (const pt of [p1, p2]) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(pt.x - nx * tick, pt.y - ny * tick);
    ctx.lineTo(pt.x + nx * tick, pt.y + ny * tick);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pt.x - nx * tick, pt.y - ny * tick);
    ctx.lineTo(pt.x + nx * tick, pt.y + ny * tick);
    ctx.stroke();
  }

  const mx = (p1.x + p2.x) * 0.5 + nx * 18 * offsetSign;
  const my = (p1.y + p2.y) * 0.5 + ny * 18 * offsetSign;
  drawPill(ctx, label, mx, my, 'rgba(24, 24, 27, 0.9)', '#ffffff', 12);
  ctx.restore();
}

export default function LiveRemoteReceiver({
  roomId = DEFAULT_MEASURE_ROOM,
  markerSizeMm,
  dictionary,
  sensitivity,
  onCaptureFrame,
  onStop,
}: LiveRemoteReceiverProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackerRef = useRef<RealtimeStoneTracker>(new RealtimeStoneTracker());
  const lastOutRef = useRef<RealtimeFrameOutput | null>(null);
  const rafRef = useRef<number | null>(null);

  const [linkStatus, setLinkStatus] = useState<StreamLinkStatus>('waiting');
  const [linkMsg, setLinkMsg] = useState<string>(
    'เปิดรับสัญญาณแล้ว — กด "ส่งวิดีโอสดขึ้น Mac" บนมือถือได้เลย'
  );
  const [hasStream, setHasStream] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [focusPointNorm, setFocusPointNorm] = useState<Vec2 | null>(null);
  const [manualAbMode, setManualAbMode] = useState(false);
  const [manualPtsWork, setManualPtsWork] = useState<Vec2[]>([]);
  const [manualDistMm, setManualDistMm] = useState<number | null>(null);

  const [hud, setHud] = useState<{
    calibrated: boolean;
    markerId: number | null;
    tiltDeg: number | null;
    lengthMm: number | null;
    widthMm: number | null;
    lengthCm: number | null;
    widthCm: number | null;
    formattedCm: string | null;
  }>({
    calibrated: false,
    markerId: null,
    tiltDeg: null,
    lengthMm: null,
    widthMm: null,
    lengthCm: null,
    widthCm: null,
    formattedCm: null,
  });

  const optsRef = useRef({
    markerSizeMm,
    dictionary,
    sensitivity,
    frozen,
    focusPointNorm,
    manualAbMode,
    manualPtsWork,
  });

  useEffect(() => {
    optsRef.current = {
      markerSizeMm,
      dictionary,
      sensitivity,
      frozen,
      focusPointNorm,
      manualAbMode,
      manualPtsWork,
    };
  }, [markerSizeMm, dictionary, sensitivity, frozen, focusPointNorm, manualAbMode, manualPtsWork]);

  // Exact mapping for object-contain video inside stage container
  const getContainTransform = useCallback((workW: number, workH: number) => {
    const video = videoRef.current;
    const canvas = overlayRef.current;
    if (!video || !canvas || !video.videoWidth || !video.videoHeight) return null;

    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const cw = canvas.clientWidth;
    const ch = canvas.clientHeight;
    const scale = Math.min(cw / vw, ch / vh);
    const offsetX = (cw - vw * scale) / 2;
    const offsetY = (ch - vh * scale) / 2;

    return {
      toScreen: (pt: Vec2): Vec2 => ({
        x: (pt.x / workW) * vw * scale + offsetX,
        y: (pt.y / workH) * vh * scale + offsetY,
      }),
      screenToWork: (sx: number, sy: number): Vec2 => ({
        x: Math.max(0, Math.min(workW, ((sx - offsetX) / (vw * scale)) * workW)),
        y: Math.max(0, Math.min(workH, ((sy - offsetY) / (vh * scale)) * workH)),
      }),
      screenToNorm: (sx: number, sy: number): Vec2 => ({
        x: Math.max(0, Math.min(1, (sx - offsetX) / (vw * scale))),
        y: Math.max(0, Math.min(1, (sy - offsetY) / (vh * scale))),
      }),
    };
  }, []);

  const drawOverlay = useCallback(
    (out: RealtimeFrameOutput) => {
      const canvas = overlayRef.current;
      if (!canvas) return;
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      if (!cw || !ch) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const tw = Math.round(cw * dpr);
      const th = Math.round(ch * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, cw, ch);

      const xform = getContainTransform(out.frameWidth, out.frameHeight);
      if (!xform || !out.calibrated || !out.marker) {
        ctx.restore();
        return;
      }

      // ArUco lock box
      const mPts = out.marker.corners.map(xform.toScreen);
      const mColor = out.calibrationStale ? '#f59e0b' : '#34d399';
      ctx.strokeStyle = mColor;
      ctx.fillStyle = out.calibrationStale
        ? 'rgba(245, 158, 11, 0.14)'
        : 'rgba(52, 211, 153, 0.14)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(mPts[0].x, mPts[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(mPts[i].x, mPts[i].y);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      const mCx = (mPts[0].x + mPts[1].x + mPts[2].x + mPts[3].x) * 0.25;
      const mTopY = Math.min(mPts[0].y, mPts[1].y, mPts[2].y, mPts[3].y) - 16;
      drawPill(
        ctx,
        `ArUco #${out.marker.id} · ${out.marker.markerSizeMm}mm`,
        mCx,
        Math.max(20, mTopY),
        'rgba(6, 95, 70, 0.9)',
        '#ffffff',
        11
      );

      // Auto stone overlay
      if (!optsRef.current.manualAbMode && out.stone) {
        const s = out.stone;
        if (s.contourPx.length >= 3) {
          const cPts = s.contourPx.map(xform.toScreen);
          ctx.fillStyle = 'rgba(168, 85, 247, 0.18)';
          ctx.strokeStyle = 'rgba(216, 180, 254, 0.9)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(cPts[0].x, cPts[0].y);
          for (let i = 1; i < cPts.length; i++) ctx.lineTo(cPts[i].x, cPts[i].y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        const bPts = s.boxCornersPx.map(xform.toScreen);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(bPts[0].x, bPts[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(bPts[i].x, bPts[i].y);
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);

        drawAxis(
          ctx,
          xform.toScreen(s.majorAxisPx[0]),
          xform.toScreen(s.majorAxisPx[1]),
          '#10b981',
          `L ${s.lengthMm.toFixed(1)}mm (${s.lengthCm.toFixed(2)}cm)`,
          -1
        );
        drawAxis(
          ctx,
          xform.toScreen(s.minorAxisPx[0]),
          xform.toScreen(s.minorAxisPx[1]),
          '#f59e0b',
          `W ${s.widthMm.toFixed(1)}mm (${s.widthCm.toFixed(2)}cm)`,
          1
        );
      }

      if (!optsRef.current.manualAbMode && optsRef.current.focusPointNorm) {
        const fp = optsRef.current.focusPointNorm;
        const sc = xform.toScreen({ x: fp.x * out.frameWidth, y: fp.y * out.frameHeight });
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, 16, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Manual A-B caliper on Mac screen
      if (optsRef.current.manualAbMode && optsRef.current.manualPtsWork.length > 0) {
        const pts = optsRef.current.manualPtsWork;
        const sPts = pts.map(xform.toScreen);
        if (pts.length === 1) {
          ctx.fillStyle = '#a855f7';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(sPts[0].x, sPts[0].y, 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          drawPill(ctx, 'จุด A — คลิกวางจุด B', sPts[0].x, sPts[0].y - 22, 'rgba(88, 28, 135, 0.92)', '#fff', 12);
        } else if (pts.length === 2) {
          const mmA = applyHomography(out.marker.homographyPxToMm, pts[0].x, pts[0].y);
          const mmB = applyHomography(out.marker.homographyPxToMm, pts[1].x, pts[1].y);
          const dMm = Math.hypot(mmB.x - mmA.x, mmB.y - mmA.y);
          drawAxis(
            ctx,
            sPts[0],
            sPts[1],
            '#a855f7',
            `A–B ${dMm.toFixed(1)}mm (${(dMm / 10).toFixed(2)}cm)`,
            -1
          );
        }
      }

      ctx.restore();
    },
    [getContainTransform]
  );

  // Start WebRTC Receiver + Real-time CV processing loop
  useEffect(() => {
    trackerRef.current.reset();
    if (!workCanvasRef.current) {
      workCanvasRef.current = document.createElement('canvas');
    }

    const stopReceiver = startLiveVideoReceiver(roomId, {
      onStatus: (st, msg) => {
        setLinkStatus(st);
        if (msg) setLinkMsg(msg);
      },
      onStream: (stream) => {
        setHasStream(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      },
    });

    let cancelled = false;
    let lastHud = 0;

    const loop = () => {
      if (cancelled) return;
      const v = videoRef.current;
      const wc = workCanvasRef.current;

      if (v && wc && v.readyState >= 2 && v.videoWidth > 0 && !optsRef.current.frozen) {
        const maxWork = 600;
        const scale = Math.min(1, maxWork / Math.max(v.videoWidth, v.videoHeight));
        const ww = Math.max(160, Math.round(v.videoWidth * scale));
        const wh = Math.max(160, Math.round(v.videoHeight * scale));
        if (wc.width !== ww || wc.height !== wh) {
          wc.width = ww;
          wc.height = wh;
        }
        const wctx = wc.getContext('2d', { willReadFrequently: true });
        if (wctx) {
          wctx.drawImage(v, 0, 0, ww, wh);
          const imgData = wctx.getImageData(0, 0, ww, wh);
          const out = trackerRef.current.processFrame(imgData.data, ww, wh, {
            markerSizeMm: optsRef.current.markerSizeMm,
            dictionary: optsRef.current.dictionary,
            sensitivity: optsRef.current.sensitivity,
            focusPointNorm: optsRef.current.focusPointNorm,
          });
          lastOutRef.current = out;
          drawOverlay(out);

          const now = performance.now();
          if (now - lastHud > 95) {
            lastHud = now;
            setHud({
              calibrated: out.calibrated,
              markerId: out.marker?.id ?? null,
              tiltDeg: out.marker?.estimatedTiltDeg ?? null,
              lengthMm: out.stone?.lengthMm ?? null,
              widthMm: out.stone?.widthMm ?? null,
              lengthCm: out.stone?.lengthCm ?? null,
              widthCm: out.stone?.widthCm ?? null,
              formattedCm: out.stone?.formattedCm ?? null,
            });
          }
        }
      } else if (optsRef.current.frozen && lastOutRef.current) {
        drawOverlay(lastOutRef.current);
      }

      rafRef.current = requestAnimationFrame(loop);
    };

    rafRef.current = requestAnimationFrame(loop);

    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      stopReceiver();
    };
  }, [roomId, drawOverlay]);

  const handleToggleFreeze = () => {
    const v = videoRef.current;
    if (!v) return;
    if (!frozen) {
      v.pause();
      setFrozen(true);
    } else {
      v.play().catch(() => {});
      setFrozen(false);
    }
  };

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const out = lastOutRef.current;
    const canvas = overlayRef.current;
    if (!out || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const xform = getContainTransform(out.frameWidth, out.frameHeight);
    if (!xform) return;

    if (manualAbMode) {
      if (!out.marker) return;
      const pt = xform.screenToWork(sx, sy);
      setManualPtsWork((prev) => {
        const next = prev.length >= 2 ? [pt] : [...prev, pt];
        if (next.length === 2 && out.marker) {
          const mmA = applyHomography(out.marker.homographyPxToMm, next[0].x, next[0].y);
          const mmB = applyHomography(out.marker.homographyPxToMm, next[1].x, next[1].y);
          setManualDistMm(Math.round(Math.hypot(mmB.x - mmA.x, mmB.y - mmA.y) * 10) / 10);
        } else {
          setManualDistMm(null);
        }
        return next;
      });
      return;
    }

    setFocusPointNorm(xform.screenToNorm(sx, sy));
  };

  const handleCaptureSnapshot = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, c.width, c.height);
    c.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `live-iphone-stream-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        onCaptureFrame(file);
      },
      'image/jpeg',
      0.95
    );
  };

  const activeCopyText =
    manualAbMode && manualDistMm !== null
      ? `${(manualDistMm / 10).toFixed(2)} cm`
      : hud.formattedCm;

  const handleCopy = async () => {
    if (!activeCopyText) return;
    try {
      await navigator.clipboard.writeText(activeCopyText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-3">
      {/* Live Receiver Status Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-900 text-white rounded-xl px-3.5 py-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              linkStatus === 'connected'
                ? 'bg-emerald-400 animate-pulse'
                : linkStatus === 'error'
                ? 'bg-rose-400'
                : 'bg-amber-400 animate-pulse'
            }`}
          />
          <div className="min-w-0">
            <div className="text-xs font-semibold flex items-center gap-2">
              <span>รับวิดีโอกล้องสดจากมือถือ (WebRTC)</span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-zinc-200">
                ห้อง {roomId}
              </span>
            </div>
            <p className="text-[11px] text-zinc-300 truncate">{linkMsg}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onStop}
          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white shrink-0 transition"
        >
          <WifiOff className="w-3.5 h-3.5" />
          <span>หยุดรับสัญญาณ</span>
        </button>
      </div>

      {/* Live Video + Real-Time AR Canvas Stage */}
      <div className="relative rounded-xl overflow-hidden bg-zinc-950 border border-zinc-200 aspect-[4/3] sm:aspect-[16/10] flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-contain ${hasStream ? 'block' : 'hidden'}`}
        />

        {hasStream && (
          <canvas
            ref={overlayRef}
            onClick={handleCanvasClick}
            className="absolute inset-0 w-full h-full cursor-crosshair"
          />
        )}

        {!hasStream && (
          <div className="p-6 text-center max-w-md space-y-3 text-white">
            <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center mx-auto">
              <Smartphone className="w-6 h-6 text-emerald-400" />
            </div>
            <h3 className="text-sm font-semibold">พร้อมรับสัญญาณวิดีโอสดจาก iPhone แล้ว</h3>
            <p className="text-xs text-zinc-400 leading-relaxed">
              เปิดหน้า <strong className="text-white">/measure</strong> บนมือถือ iPhone แล้วกดปุ่ม{' '}
              <strong className="text-emerald-300">&ldquo;ส่งวิดีโอสดขึ้น Mac&rdquo;</strong>{' '}
              ภาพกล้องสดพร้อมเส้นวัดขนาดจะเชื่อมต่อเข้ามาอัตโนมัติใน 1–2 วินาที
            </p>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[11px] font-medium">
              <Radio className="w-3.5 h-3.5 animate-pulse" />
              <span>กำลังรอสัญญาณบนห้อง {roomId}...</span>
            </div>
          </div>
        )}
      </div>

      {/* Live Controls & Readout Bar when receiving video */}
      {hasStream && (
        <div className="bg-zinc-50 border border-zinc-200 rounded-xl p-3 space-y-3">
          {/* Top row: mode switch + live mm/cm numbers */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setManualAbMode(false);
                  setManualPtsWork([]);
                  setManualDistMm(null);
                }}
                className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium border transition ${
                  !manualAbMode
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>จับขอบหินอัตโนมัติ</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setManualAbMode(true);
                  setManualPtsWork([]);
                  setManualDistMm(null);
                }}
                className={`inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-lg text-xs font-medium border transition ${
                  manualAbMode
                    ? 'bg-purple-700 text-white border-purple-700'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                }`}
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>คลิกวัดจุด A–B สด</span>
              </button>

              {!manualAbMode && focusPointNorm && (
                <button
                  type="button"
                  onClick={() => setFocusPointNorm(null)}
                  className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg text-xs bg-purple-50 text-purple-800 border border-purple-200"
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>ล้างโฟกัส</span>
                </button>
              )}
            </div>

            {/* Live Readout Pill */}
            <div className="font-mono tabular-nums text-xs sm:text-sm font-semibold text-zinc-900">
              {manualAbMode ? (
                manualDistMm !== null ? (
                  <span className="text-purple-700">
                    A–B: {manualDistMm.toFixed(1)} mm ({(manualDistMm / 10).toFixed(2)} cm)
                  </span>
                ) : (
                  <span className="text-zinc-500 font-sans font-normal text-xs">
                    คลิกจุด A และ B บนภาพสดเพื่อวัดระยะ
                  </span>
                )
              ) : hud.lengthMm !== null && hud.widthMm !== null ? (
                <span>
                  L {hud.lengthMm.toFixed(1)} × W {hud.widthMm.toFixed(1)} mm{' '}
                  <span className="text-emerald-700">({hud.formattedCm})</span>
                </span>
              ) : (
                <span className="text-zinc-500 font-sans font-normal text-xs">
                  {hud.calibrated
                    ? 'ล็อก ArUco แล้ว — วางหินในเฟรมหรือคลิกลงบนหิน'
                    : 'กำลังรอเห็นแผ่น ArUco ในกล้องมือถือ...'}
                </span>
              )}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCaptureSnapshot}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-medium transition"
            >
              <Camera className="w-4 h-4" />
              <span>จับภาพนี้ส่งวัดละเอียด (Top-Down + Manual A–B)</span>
            </button>

            <button
              type="button"
              onClick={handleToggleFreeze}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-white hover:bg-zinc-100 text-zinc-800 border border-zinc-300 text-xs font-medium transition"
            >
              {frozen ? (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>รับภาพต่อ</span>
                </>
              ) : (
                <>
                  <Pause className="w-3.5 h-3.5" />
                  <span>หยุดภาพค้าง</span>
                </>
              )}
            </button>

            <button
              type="button"
              disabled={!activeCopyText}
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-white text-xs font-medium transition"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span>คัดลอกแล้ว</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>คัดลอก cm</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
