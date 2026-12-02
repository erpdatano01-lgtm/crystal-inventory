'use client';

import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  X,
  RefreshCw,
  Copy,
  Check,
  Pause,
  Play,
  SlidersHorizontal,
  Crosshair,
  Ruler,
  AlertCircle,
  Sparkles,
  Camera,
  Share2,
  Radio,
} from 'lucide-react';
import {
  RealtimeStoneTracker,
  RealtimeFrameOutput,
  Vec2,
  applyHomography,
} from '@/lib/realtimeVision';
import { PrintableArucoDict } from '@/lib/arucoMarker';
import { dataUrlToFileSync, shareImageFileOrDownload } from '@/lib/shareImage';
import {
  DEFAULT_MEASURE_ROOM,
  StreamLinkStatus,
  startLiveVideoSender,
} from '@/lib/measureWebRtc';

export interface CapturedRealtimeSnapshot {
  file: File;
  lengthMm?: number;
  widthMm?: number;
  formattedCm?: string;
}

interface RealtimeCameraScannerProps {
  isOpen: boolean;
  onClose: () => void;
  markerSizeMm: number;
  onChangeMarkerSizeMm: (sizeMm: number) => void;
  dictionary: 'AUTO' | PrintableArucoDict;
  sensitivity: number;
  onChangeSensitivity: (sens: number) => void;
  onCaptureToWorkspace?: (snapshot: CapturedRealtimeSnapshot) => void;
  autoBroadcastToMac?: boolean;
  streamRoomId?: string;
}

function drawRoundedPill(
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

function drawCaliperAxis(
  ctx: CanvasRenderingContext2D,
  p1: Vec2,
  p2: Vec2,
  color: string,
  label: string,
  labelOffsetSign: number
) {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  const len = Math.hypot(dx, dy);
  if (len < 6) return;

  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const tickLen = 9;

  ctx.save();
  ctx.lineCap = 'round';

  // White contrast halo
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  // Main colored caliper line
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(p1.x, p1.y);
  ctx.lineTo(p2.x, p2.y);
  ctx.stroke();

  // End-cap perpendicular caliper ticks + dots
  for (const pt of [p1, p2]) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.moveTo(pt.x - nx * tickLen, pt.y - ny * tickLen);
    ctx.lineTo(pt.x + nx * tickLen, pt.y + ny * tickLen);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(pt.x - nx * tickLen, pt.y - ny * tickLen);
    ctx.lineTo(pt.x + nx * tickLen, pt.y + ny * tickLen);
    ctx.stroke();

    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Midpoint pill label slightly offset perpendicular to line
  const mx = (p1.x + p2.x) * 0.5 + nx * 18 * labelOffsetSign;
  const my = (p1.y + p2.y) * 0.5 + ny * 18 * labelOffsetSign;
  drawRoundedPill(ctx, label, mx, my, 'rgba(24, 24, 27, 0.9)', '#ffffff', 12);
  ctx.restore();
}

export default function RealtimeCameraScanner({
  isOpen,
  onClose,
  markerSizeMm,
  onChangeMarkerSizeMm,
  dictionary,
  sensitivity,
  onChangeSensitivity,
  onCaptureToWorkspace,
  autoBroadcastToMac = false,
  streamRoomId = DEFAULT_MEASURE_ROOM,
}: RealtimeCameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const trackerRef = useRef<RealtimeStoneTracker>(new RealtimeStoneTracker());
  const rafRef = useRef<number | null>(null);
  const lastResultRef = useRef<RealtimeFrameOutput | null>(null);
  const fpsCounterRef = useRef<{ frames: number; lastTime: number }>({
    frames: 0,
    lastTime: 0,
  });

  // Latest props synced to refs so rAF loop never restarts on slider changes
  const optionsRef = useRef({
    markerSizeMm,
    dictionary,
    sensitivity,
    focusPointNorm: null as Vec2 | null,
    frozen: false,
    manualAbMode: false,
    manualPtsWork: [] as Vec2[],
  });

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [frozen, setFrozen] = useState(false);
  const [showControls, setShowControls] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<string | null>(null);
  const [fps, setFps] = useState(0);

  // Live WebRTC Video Broadcast to Mac state
  const stopSenderRef = useRef<(() => void) | null>(null);
  const [broadcastStatus, setBroadcastStatus] = useState<StreamLinkStatus>('idle');
  const [broadcastMsg, setBroadcastMsg] = useState<string | null>(null);

  const stopBroadcast = useCallback(() => {
    if (stopSenderRef.current) {
      stopSenderRef.current();
      stopSenderRef.current = null;
    }
    setBroadcastStatus('idle');
    setBroadcastMsg(null);
  }, []);

  const startBroadcast = useCallback(() => {
    const stream = streamRef.current;
    if (!stream) return;
    if (stopSenderRef.current) {
      stopSenderRef.current();
      stopSenderRef.current = null;
    }
    stopSenderRef.current = startLiveVideoSender(stream, streamRoomId, (st, msg) => {
      setBroadcastStatus(st);
      setBroadcastMsg(msg || null);
    });
  }, [streamRoomId]);

  const toggleBroadcast = () => {
    if (broadcastStatus !== 'idle') {
      stopBroadcast();
    } else {
      startBroadcast();
    }
  };

  // Interactive modes inside live AR
  const [focusPointNorm, setFocusPointNorm] = useState<Vec2 | null>(null);
  const [manualAbMode, setManualAbMode] = useState(false);
  const [manualPtsWork, setManualPtsWork] = useState<Vec2[]>([]);
  const [manualDistMm, setManualDistMm] = useState<number | null>(null);

  // HUD live telemetry state (throttled neatly by rAF)
  const [hud, setHud] = useState<{
    calibrated: boolean;
    stale: boolean;
    markerId: number | null;
    markerDict: string | null;
    tiltDeg: number | null;
    lengthMm: number | null;
    widthMm: number | null;
    lengthCm: number | null;
    widthCm: number | null;
    formattedCm: string | null;
  }>({
    calibrated: false,
    stale: false,
    markerId: null,
    markerDict: null,
    tiltDeg: null,
    lengthMm: null,
    widthMm: null,
    lengthCm: null,
    widthCm: null,
    formattedCm: null,
  });

  useEffect(() => {
    optionsRef.current.markerSizeMm = markerSizeMm;
    optionsRef.current.dictionary = dictionary;
    optionsRef.current.sensitivity = sensitivity;
    optionsRef.current.focusPointNorm = focusPointNorm;
    optionsRef.current.frozen = frozen;
    optionsRef.current.manualAbMode = manualAbMode;
    optionsRef.current.manualPtsWork = manualPtsWork;
  }, [markerSizeMm, dictionary, sensitivity, focusPointNorm, frozen, manualAbMode, manualPtsWork]);

  // Helper: map working frame coordinate <-> screen CSS coordinate under object-cover
  const getCoverTransform = useCallback(
    (workW: number, workH: number) => {
      const video = videoRef.current;
      const canvas = overlayCanvasRef.current;
      if (!video || !canvas || !video.videoWidth || !video.videoHeight) return null;

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const cw = canvas.clientWidth;
      const ch = canvas.clientHeight;
      const scale = Math.max(cw / vw, ch / vh);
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
    },
    []
  );

  // Render live AR overlay onto Retina-scaled <canvas>
  const renderOverlay = useCallback(
    (out: RealtimeFrameOutput) => {
      const canvas = overlayCanvasRef.current;
      if (!canvas) return;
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

      const xform = getCoverTransform(out.frameWidth, out.frameHeight);
      if (!xform) {
        ctx.restore();
        return;
      }

      // 1. If not yet calibrated, show clean corner alignment reticle
      if (!out.calibrated || !out.marker) {
        const margin = Math.min(cw, ch) * 0.14;
        const rx = margin;
        const ry = Math.max(96, ch * 0.18);
        const rw = cw - margin * 2;
        const rh = ch - ry - Math.max(190, ch * 0.25);
        const corner = 24;

        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 2.5;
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

        drawRoundedPill(
          ctx,
          `ส่องให้เห็นแผ่น ArUco (${optionsRef.current.markerSizeMm}mm) คู่กับก้อนหิน`,
          cw / 2,
          ry + rh + 24,
          'rgba(24, 24, 27, 0.78)',
          '#f4f4f5',
          12
        );
        ctx.restore();
        return;
      }

      // 2. Draw Live ArUco Calibration Lock Polygon
      const mPts = out.marker.corners.map(xform.toScreen);
      const markerColor = out.calibrationStale ? '#f59e0b' : '#34d399';

      ctx.strokeStyle = markerColor;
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

      // Corner dots on ArUco
      for (const p of mPts) {
        ctx.fillStyle = markerColor;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      const mCx = (mPts[0].x + mPts[1].x + mPts[2].x + mPts[3].x) * 0.25;
      const mTopY = Math.min(mPts[0].y, mPts[1].y, mPts[2].y, mPts[3].y) - 16;
      drawRoundedPill(
        ctx,
        `ArUco #${out.marker.id} · ${out.marker.markerSizeMm}mm`,
        mCx,
        Math.max(82, mTopY),
        out.calibrationStale ? 'rgba(180, 83, 9, 0.9)' : 'rgba(6, 95, 70, 0.9)',
        '#ffffff',
        11
      );

      // 3. Draw Auto Stone Contour + Perspective Bounding Box + Real-Time Measurement Lines
      if (!optionsRef.current.manualAbMode && out.stone) {
        const s = out.stone;

        // Translucent stone silhouette highlight
        if (s.contourPx.length >= 3) {
          const cPts = s.contourPx.map(xform.toScreen);
          ctx.fillStyle = 'rgba(168, 85, 247, 0.18)';
          ctx.strokeStyle = 'rgba(216, 180, 254, 0.85)';
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(cPts[0].x, cPts[0].y);
          for (let i = 1; i < cPts.length; i++) ctx.lineTo(cPts[i].x, cPts[i].y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }

        // Perspective-corrected rotated bounding box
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

        // Major Axis (Length) — Emerald
        const maj1 = xform.toScreen(s.majorAxisPx[0]);
        const maj2 = xform.toScreen(s.majorAxisPx[1]);
        drawCaliperAxis(
          ctx,
          maj1,
          maj2,
          '#10b981',
          `L ${s.lengthMm.toFixed(1)}mm (${s.lengthCm.toFixed(2)}cm)`,
          -1
        );

        // Minor Axis (Width) — Amber
        const min1 = xform.toScreen(s.minorAxisPx[0]);
        const min2 = xform.toScreen(s.minorAxisPx[1]);
        drawCaliperAxis(
          ctx,
          min1,
          min2,
          '#f59e0b',
          `W ${s.widthMm.toFixed(1)}mm (${s.widthCm.toFixed(2)}cm)`,
          1
        );
      }

      // 4. Optional Live Tap-Focus Reticle
      if (!optionsRef.current.manualAbMode && optionsRef.current.focusPointNorm) {
        const fp = optionsRef.current.focusPointNorm;
        const sc = xform.toScreen({ x: fp.x * out.frameWidth, y: fp.y * out.frameHeight });
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sc.x, sc.y, 16, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 5. Optional Live Manual Tap A-B Line on Calibrated Plane
      if (optionsRef.current.manualAbMode && optionsRef.current.manualPtsWork.length > 0) {
        const pts = optionsRef.current.manualPtsWork;
        const sPts = pts.map(xform.toScreen);

        if (pts.length === 1) {
          ctx.fillStyle = '#a855f7';
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(sPts[0].x, sPts[0].y, 8, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          drawRoundedPill(ctx, 'จุด A — แตะวางจุด B', sPts[0].x, sPts[0].y - 24, 'rgba(88, 28, 135, 0.92)', '#fff', 12);
        } else if (pts.length === 2) {
          const mmA = applyHomography(out.marker.homographyPxToMm, pts[0].x, pts[0].y);
          const mmB = applyHomography(out.marker.homographyPxToMm, pts[1].x, pts[1].y);
          const dMm = Math.hypot(mmB.x - mmA.x, mmB.y - mmA.y);
          drawCaliperAxis(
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
    [getCoverTransform]
  );

  // Start / stop iPhone rear camera + real-time rAF processing loop
  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setCameraError(null);
    setCameraReady(false);
    setFrozen(false);
    setFocusPointNorm(null);
    setManualAbMode(false);
    setManualPtsWork([]);
    setManualDistMm(null);
    trackerRef.current.reset();

    if (!workCanvasRef.current) {
      workCanvasRef.current = document.createElement('canvas');
    }

    async function initCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error(
            'เบราว์เซอร์ไม่รองรับการเปิดกล้อง หรือไม่ได้เข้าผ่าน HTTPS (บน iPhone ต้องเข้าผ่านลิงก์ HTTPS ของ Vercel)'
          );
        }

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
            frameRate: { ideal: 30 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
          setCameraReady(true);
        }

        if (autoBroadcastToMac && !cancelled) {
          stopSenderRef.current = startLiveVideoSender(stream, streamRoomId, (st, msg) => {
            setBroadcastStatus(st);
            setBroadcastMsg(msg || null);
          });
        }

        fpsCounterRef.current = { frames: 0, lastTime: performance.now() };
        let lastHudUpdate = 0;

        const loop = () => {
          if (cancelled) return;
          const v = videoRef.current;
          const wc = workCanvasRef.current;

          if (v && wc && v.readyState >= 2 && v.videoWidth > 0 && !optionsRef.current.frozen) {
            // Downscale to crisp ~560px longest side for fast 20–30 FPS on iPhone Safari
            const maxWork = 560;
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
                markerSizeMm: optionsRef.current.markerSizeMm,
                dictionary: optionsRef.current.dictionary,
                sensitivity: optionsRef.current.sensitivity,
                focusPointNorm: optionsRef.current.focusPointNorm,
              });

              lastResultRef.current = out;
              renderOverlay(out);

              // Compute live manual A-B distance if 2 points placed
              if (
                optionsRef.current.manualAbMode &&
                optionsRef.current.manualPtsWork.length === 2 &&
                out.marker
              ) {
                const [pA, pB] = optionsRef.current.manualPtsWork;
                const mmA = applyHomography(out.marker.homographyPxToMm, pA.x, pA.y);
                const mmB = applyHomography(out.marker.homographyPxToMm, pB.x, pB.y);
                setManualDistMm(Math.round(Math.hypot(mmB.x - mmA.x, mmB.y - mmA.y) * 10) / 10);
              }

              // Update FPS counter once per second
              const now = performance.now();
              fpsCounterRef.current.frames++;
              if (now - fpsCounterRef.current.lastTime >= 1000) {
                setFps(
                  Math.round(
                    (fpsCounterRef.current.frames * 1000) /
                      (now - fpsCounterRef.current.lastTime)
                  )
                );
                fpsCounterRef.current.frames = 0;
                fpsCounterRef.current.lastTime = now;
              }

              // Throttle React HUD state updates to ~10 Hz (smooth UI, zero React overhead)
              if (now - lastHudUpdate > 95) {
                lastHudUpdate = now;
                setHud({
                  calibrated: out.calibrated,
                  stale: out.calibrationStale,
                  markerId: out.marker?.id ?? null,
                  markerDict: out.marker?.dictionary ?? null,
                  tiltDeg: out.marker?.estimatedTiltDeg ?? null,
                  lengthMm: out.stone?.lengthMm ?? null,
                  widthMm: out.stone?.widthMm ?? null,
                  lengthCm: out.stone?.lengthCm ?? null,
                  widthCm: out.stone?.widthCm ?? null,
                  formattedCm: out.stone?.formattedCm ?? null,
                });
              }
            }
          } else if (optionsRef.current.frozen && lastResultRef.current) {
            // Re-render overlay on frozen frame (e.g., when user places manual A-B points)
            renderOverlay(lastResultRef.current);
          }

          rafRef.current = requestAnimationFrame(loop);
        };

        rafRef.current = requestAnimationFrame(loop);
      } catch (err) {
        if (cancelled) return;
        setCameraError(err instanceof Error ? err.message : 'ไม่สามารถเปิดกล้องได้');
      }
    }

    initCamera();

    return () => {
      cancelled = true;
      if (stopSenderRef.current) {
        stopSenderRef.current();
        stopSenderRef.current = null;
      }
      setBroadcastStatus('idle');
      setBroadcastMsg(null);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen, facingMode, renderOverlay, autoBroadcastToMac, streamRoomId]);

  // Freeze / resume native video playback cleanly
  const toggleFreeze = () => {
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

  // Tap on live screen: either place Manual A-B point or lock auto-focus onto tapped stone
  const handleOverlayTap = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const last = lastResultRef.current;
    const canvas = overlayCanvasRef.current;
    if (!last || !canvas) return;

    const rect = canvas.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const xform = getCoverTransform(last.frameWidth, last.frameHeight);
    if (!xform) return;

    if (manualAbMode) {
      if (!last.marker) return;
      const ptWork = xform.screenToWork(sx, sy);
      setManualPtsWork((prev) => {
        const next = prev.length >= 2 ? [ptWork] : [...prev, ptWork];
        if (next.length === 2 && last.marker) {
          const mmA = applyHomography(last.marker.homographyPxToMm, next[0].x, next[0].y);
          const mmB = applyHomography(last.marker.homographyPxToMm, next[1].x, next[1].y);
          setManualDistMm(Math.round(Math.hypot(mmB.x - mmA.x, mmB.y - mmA.y) * 10) / 10);
        } else {
          setManualDistMm(null);
        }
        return next;
      });
      return;
    }

    // Tap-to-focus stone in Auto AR mode
    const norm = xform.screenToNorm(sx, sy);
    setFocusPointNorm(norm);
  };

  const handleCopyReading = async () => {
    const textToCopy =
      manualAbMode && manualDistMm !== null
        ? `${(manualDistMm / 10).toFixed(2)} cm`
        : hud.formattedCm;
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleSendHighResSnapshot = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !onCaptureToWorkspace) return;

    const snap = document.createElement('canvas');
    snap.width = video.videoWidth;
    snap.height = video.videoHeight;
    const ctx = snap.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, snap.width, snap.height);
    snap.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `iphone-realtime-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        onCaptureToWorkspace({
          file,
          lengthMm: hud.lengthMm ?? undefined,
          widthMm: hud.widthMm ?? undefined,
          formattedCm: hud.formattedCm ?? undefined,
        });
        onClose();
      },
      'image/jpeg',
      0.95
    );
  };

  const buildSnapshotFileSync = (includeOverlay: boolean): File | null => {
    const video = videoRef.current;
    const overlay = overlayCanvasRef.current;
    if (!video || !video.videoWidth) return null;

    const outCanvas = document.createElement('canvas');

    if (!includeOverlay || !overlay) {
      // Full native camera sensor resolution (ideal for AirDropping raw photo to Mac!)
      outCanvas.width = video.videoWidth;
      outCanvas.height = video.videoHeight;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(video, 0, 0, outCanvas.width, outCanvas.height);
    } else {
      const cw = overlay.clientWidth || 1080;
      const ch = overlay.clientHeight || 1920;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      outCanvas.width = Math.round(cw * dpr);
      outCanvas.height = Math.round(ch * dpr);
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return null;

      // Draw object-cover video frame
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const scale = Math.max(outCanvas.width / vw, outCanvas.height / vh);
      const drawW = vw * scale;
      const drawH = vh * scale;
      const dx = (outCanvas.width - drawW) / 2;
      const dy = (outCanvas.height - drawH) / 2;
      ctx.drawImage(video, dx, dy, drawW, drawH);

      // Composite Retina AR overlay lines on top
      ctx.drawImage(overlay, 0, 0, outCanvas.width, outCanvas.height);

      // Stamp clean measurement summary badge at bottom-left so shared image is self-documenting
      const readingText =
        manualAbMode && manualDistMm !== null
          ? `Vivida Crystal | A-B ${manualDistMm.toFixed(1)} mm (${(manualDistMm / 10).toFixed(2)} cm)`
          : hud.lengthMm !== null && hud.widthMm !== null
          ? `Vivida Crystal | ${hud.lengthMm.toFixed(1)} x ${hud.widthMm.toFixed(1)} mm (${hud.formattedCm})`
          : null;

      if (readingText) {
        ctx.save();
        ctx.scale(dpr, dpr);
        drawRoundedPill(ctx, readingText, cw / 2, ch - 28, 'rgba(24, 24, 27, 0.88)', '#ffffff', 13);
        ctx.restore();
      }
    }

    const dataUrl = outCanvas.toDataURL('image/jpeg', 0.94);
    const suffix = includeOverlay ? 'measured' : 'raw';
    return dataUrlToFileSync(dataUrl, `crystal-stone-${suffix}-${Date.now()}.jpg`);
  };

  const handleSharePhoto = async (includeOverlay: boolean) => {
    const file = buildSnapshotFileSync(includeOverlay);
    if (!file) return;

    const text =
      manualAbMode && manualDistMm !== null
        ? `ขนาดหิน (A–B): ${manualDistMm.toFixed(1)} mm (${(manualDistMm / 10).toFixed(2)} cm)`
        : hud.formattedCm
        ? `ขนาดหิน: ${hud.lengthMm?.toFixed(1)} × ${hud.widthMm?.toFixed(1)} mm (${hud.formattedCm})`
        : 'ภาพวัดขนาดหิน Vivida Crystal';

    const outcome = await shareImageFileOrDownload(file, {
      title: 'ผลวัดขนาดหิน Vivida Crystal',
      text,
    });

    if (outcome === 'shared') {
      setShareFeedback('เปิดหน้าแชร์แล้ว');
      setTimeout(() => setShareFeedback(null), 1800);
    } else if (outcome === 'downloaded') {
      setShareFeedback('บันทึกรูปแล้ว');
      setTimeout(() => setShareFeedback(null), 1800);
    }
  };

  if (!isOpen) return null;

  const activeCopyLabel =
    manualAbMode && manualDistMm !== null
      ? `${(manualDistMm / 10).toFixed(2)} cm`
      : hud.formattedCm;

  return (
    <div
      className="fixed inset-0 z-50 bg-black text-white h-[100dvh] w-screen overflow-hidden select-none"
      role="dialog"
      aria-modal="true"
      aria-label="สแกนกล้องสดวัดขนาดหินแบบ Real-Time"
    >
      {/* Fullscreen Live Camera Stream */}
      {cameraError ? (
        <div className="h-full w-full flex flex-col items-center justify-center p-6 text-center space-y-3 bg-zinc-950">
          <AlertCircle className="w-10 h-10 text-amber-400" />
          <h2 className="text-base font-semibold">ไม่สามารถเปิดกล้องสดได้</h2>
          <p className="text-xs text-zinc-400 max-w-sm leading-relaxed">{cameraError}</p>
          <button
            type="button"
            onClick={onClose}
            className="mt-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-white text-zinc-900 font-medium text-sm"
          >
            กลับไปหน้าอัปโหลดรูป
          </button>
        </div>
      ) : (
        <>
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            className="absolute inset-0 w-full h-full object-cover"
          />

          {/* Real-Time AR Measurement Canvas Overlay */}
          <canvas
            ref={overlayCanvasRef}
            onClick={handleOverlayTap}
            className="absolute inset-0 w-full h-full touch-none"
          />

          {/* TOP HUD BAR (iPhone Dynamic Island / Notch Safe Area) */}
          <div className="absolute top-0 left-0 right-0 pt-[max(0.75rem,env(safe-area-inset-top))] px-3.5 pb-3 bg-gradient-to-b from-black/75 via-black/35 to-transparent flex items-center justify-between gap-2 pointer-events-none">
            {/* Live Calibration Telemetry Pill */}
            <div className="flex items-center gap-2 pointer-events-auto min-w-0">
              <div
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium backdrop-blur-md border ${
                  hud.calibrated
                    ? hud.stale
                      ? 'bg-amber-950/75 border-amber-400/50 text-amber-200'
                      : 'bg-emerald-950/75 border-emerald-400/50 text-emerald-200'
                    : 'bg-zinc-900/75 border-white/15 text-zinc-200'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    hud.calibrated
                      ? hud.stale
                        ? 'bg-amber-400'
                        : 'bg-emerald-400 animate-pulse'
                      : 'bg-zinc-400'
                  }`}
                />
                <span className="truncate">
                  {hud.calibrated
                    ? `ArUco #${hud.markerId} · เอียง ${hud.tiltDeg?.toFixed(0) ?? 0}°`
                    : cameraReady
                    ? 'กำลังหา ArUco...'
                    : 'กำลังเปิดกล้อง...'}
                </span>
                {fps > 0 && !frozen && (
                  <span className="font-mono tabular-nums text-[10px] opacity-75 pl-1 border-l border-white/20">
                    {fps} FPS
                  </span>
                )}
              </div>
            </div>

            {/* Top-Right Quick Action Icons */}
            <div className="flex items-center gap-2 pointer-events-auto shrink-0">
              <button
                type="button"
                onClick={() => setShowControls((v) => !v)}
                className={`w-10 h-10 rounded-full backdrop-blur-md border flex items-center justify-center transition ${
                  showControls
                    ? 'bg-purple-600 border-purple-400 text-white'
                    : 'bg-zinc-900/75 border-white/15 text-zinc-100'
                }`}
                aria-label="ตั้งค่าสเกลและความไว"
                title="ตั้งค่าขนาด ArUco & ความไว"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
                className="w-10 h-10 rounded-full bg-zinc-900/75 backdrop-blur-md border border-white/15 flex items-center justify-center text-zinc-100"
                aria-label="สลับกล้องหน้า/หลัง"
              >
                <RefreshCw className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onClose}
                className="w-10 h-10 rounded-full bg-zinc-900/75 backdrop-blur-md border border-white/15 flex items-center justify-center text-zinc-100"
                aria-label="ปิดกล้องสแกน"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* EXPANDABLE SETTINGS DRAWER OVERLAY */}
          {showControls && (
            <div className="absolute top-[calc(4.25rem+env(safe-area-inset-top))] right-3.5 left-3.5 sm:left-auto sm:w-80 bg-zinc-900/92 backdrop-blur-md border border-white/15 rounded-2xl p-4 space-y-3.5 z-20">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>ขนาดสี่เหลี่ยมดำ ArUco</span>
                  <span className="font-mono tabular-nums font-semibold text-white">
                    {markerSizeMm} mm
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[20, 30, 40, 50].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => onChangeMarkerSizeMm(v)}
                      className={`min-h-[38px] rounded-lg text-xs font-mono tabular-nums border transition ${
                        markerSizeMm === v
                          ? 'bg-white text-zinc-900 border-white font-semibold'
                          : 'bg-zinc-800/80 text-zinc-200 border-white/10'
                      }`}
                    >
                      {v}mm
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>ความไวจับขอบหิน (หินสีอ่อน/ใส)</span>
                  <span className="font-mono tabular-nums text-white">
                    {Math.round(sensitivity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.15}
                  max={0.9}
                  step={0.05}
                  value={sensitivity}
                  onChange={(e) => onChangeSensitivity(parseFloat(e.target.value))}
                  className="w-full accent-purple-400"
                />
              </div>
            </div>
          )}

          {/* BOTTOM FLOATING INSTRUMENT HUD (iPhone Home Bar Safe Area) */}
          <div className="absolute bottom-0 left-0 right-0 pb-[max(0.85rem,env(safe-area-inset-bottom))] pt-5 px-3.5 bg-gradient-to-t from-black/90 via-black/65 to-transparent space-y-2.5">
            {/* Mode chips row */}
            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setManualAbMode(false);
                  setManualPtsWork([]);
                  setManualDistMm(null);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border backdrop-blur-md transition ${
                  !manualAbMode
                    ? 'bg-white text-zinc-900 border-white'
                    : 'bg-zinc-900/75 text-zinc-200 border-white/15'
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
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border backdrop-blur-md transition ${
                  manualAbMode
                    ? 'bg-purple-600 text-white border-purple-400'
                    : 'bg-zinc-900/75 text-zinc-200 border-white/15'
                }`}
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>แตะวัดจุด A–B สด</span>
              </button>

              {!manualAbMode && focusPointNorm && (
                <button
                  type="button"
                  onClick={() => setFocusPointNorm(null)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs bg-purple-950/80 border border-purple-400/50 text-purple-200"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>ล้างโฟกัส</span>
                </button>
              )}

              {cameraReady && (
                <button
                  type="button"
                  onClick={toggleBroadcast}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border backdrop-blur-md transition ${
                    broadcastStatus === 'connected'
                      ? 'bg-emerald-600 border-emerald-400 text-white'
                      : broadcastStatus === 'waiting' || broadcastStatus === 'connecting'
                      ? 'bg-amber-600/90 border-amber-300 text-white'
                      : 'bg-zinc-900/80 border-white/25 text-white'
                  }`}
                  title={broadcastMsg || 'ส่งวิดีโอกล้องสดขึ้นหน้าจอ Mac แบบเรียลไทม์'}
                >
                  <Radio
                    className={`w-3.5 h-3.5 ${
                      broadcastStatus === 'connected' || broadcastStatus === 'waiting'
                        ? 'animate-pulse'
                        : ''
                    }`}
                  />
                  <span>
                    {broadcastStatus === 'connected'
                      ? 'LIVE → Mac (แตะหยุด)'
                      : broadcastStatus === 'waiting' || broadcastStatus === 'connecting'
                      ? 'รอ Mac รับสัญญาณ...'
                      : 'ส่งวิดีโอสดขึ้น Mac'}
                  </span>
                </button>
              )}
            </div>

            {/* Live Numeric Readout Card */}
            <div className="max-w-lg mx-auto bg-zinc-900/85 backdrop-blur-md border border-white/15 rounded-2xl p-3.5 space-y-3">
              {manualAbMode ? (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-[11px] text-purple-300 font-medium">
                      ระยะวัดมือ A–B บนระนาบ ArUco
                    </div>
                    {manualDistMm !== null ? (
                      <div className="flex items-baseline gap-2 mt-0.5 font-mono tabular-nums">
                        <span className="text-2xl font-semibold text-white">
                          {manualDistMm.toFixed(1)}
                          <span className="text-xs font-normal text-zinc-400 ml-1">mm</span>
                        </span>
                        <span className="text-sm font-semibold text-purple-300">
                          {(manualDistMm / 10).toFixed(2)} cm
                        </span>
                      </div>
                    ) : (
                      <p className="text-xs text-zinc-400 mt-1">
                        {hud.calibrated
                          ? manualPtsWork.length === 1
                            ? 'แตะวางจุด B บนขอบอีกด้านของหิน'
                            : 'แตะจุด A และจุด B บนหน้าจอเพื่อวัดระยะทันที (กดหยุดภาพค้างก่อนแตะจะแม่นขึ้น)'
                          : 'ส่องให้เห็นแผ่น ArUco เพื่อล็อกสเกลก่อนแตะวัด'}
                      </p>
                    )}
                  </div>
                  {manualPtsWork.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setManualPtsWork([]);
                        setManualDistMm(null);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-zinc-800 text-xs text-zinc-200 border border-white/10 shrink-0"
                    >
                      แตะใหม่
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-white/5 border border-white/10 px-3 py-2">
                    <div className="text-[11px] text-emerald-300 font-medium">ความยาว (Length)</div>
                    <div className="mt-0.5 font-mono tabular-nums flex items-baseline gap-1.5">
                      <span className="text-xl sm:text-2xl font-semibold text-white">
                        {hud.lengthMm !== null ? hud.lengthMm.toFixed(1) : '—'}
                      </span>
                      <span className="text-xs text-zinc-400">mm</span>
                      {hud.lengthCm !== null && (
                        <span className="text-xs font-semibold text-emerald-300 ml-auto">
                          {hud.lengthCm.toFixed(2)} cm
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl bg-white/5 border border-white/10 px-3 py-2">
                    <div className="text-[11px] text-amber-300 font-medium">ความกว้าง (Width)</div>
                    <div className="mt-0.5 font-mono tabular-nums flex items-baseline gap-1.5">
                      <span className="text-xl sm:text-2xl font-semibold text-white">
                        {hud.widthMm !== null ? hud.widthMm.toFixed(1) : '—'}
                      </span>
                      <span className="text-xs text-zinc-400">mm</span>
                      {hud.widthCm !== null && (
                        <span className="text-xs font-semibold text-amber-300 ml-auto">
                          {hud.widthCm.toFixed(2)} cm
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Primary Bottom Action Row */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={!activeCopyLabel}
                  onClick={handleCopyReading}
                  className="min-h-[44px] rounded-xl bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 border border-white/10 transition"
                >
                  {copied ? (
                    <>
                      <Check className="w-4 h-4 text-emerald-400" />
                      <span>คัดลอกแล้ว</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4" />
                      <span>คัดลอก cm</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={toggleFreeze}
                  className={`min-h-[44px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
                    frozen
                      ? 'bg-emerald-500 text-zinc-950 hover:bg-emerald-400'
                      : 'bg-white text-zinc-950 hover:bg-zinc-200'
                  }`}
                >
                  {frozen ? (
                    <>
                      <Play className="w-4 h-4" />
                      <span>สแกนต่อ</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-4 h-4" />
                      <span>หยุดภาพค้าง</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!cameraReady}
                  onClick={() => {
                    if (onCaptureToWorkspace) {
                      handleSendHighResSnapshot();
                    } else {
                      handleSharePhoto(true);
                    }
                  }}
                  className="min-h-[44px] rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 transition"
                >
                  {onCaptureToWorkspace ? (
                    <>
                      <Camera className="w-4 h-4" />
                      <span>ส่งวัดละเอียด</span>
                    </>
                  ) : (
                    <>
                      <Share2 className="w-4 h-4" />
                      <span>{shareFeedback || 'แชร์ / AirDrop'}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
