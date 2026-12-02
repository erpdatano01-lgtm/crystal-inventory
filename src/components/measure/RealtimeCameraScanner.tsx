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
import { drawMicroPill, renderArMeasureOverlay } from '@/lib/arOverlayRenderer';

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
  elevationMm: number;
  onChangeElevationMm: (elevMm: number) => void;
  onCaptureToWorkspace?: (snapshot: CapturedRealtimeSnapshot) => void;
  autoBroadcastToMac?: boolean;
  streamRoomId?: string;
}

export default function RealtimeCameraScanner({
  isOpen,
  onClose,
  markerSizeMm,
  onChangeMarkerSizeMm,
  dictionary,
  sensitivity,
  onChangeSensitivity,
  elevationMm,
  onChangeElevationMm,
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
    elevationMm,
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
  const [caliperTrueMm, setCaliperTrueMm] = useState<string>('');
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
    optionsRef.current.elevationMm = elevationMm;
    optionsRef.current.focusPointNorm = focusPointNorm;
    optionsRef.current.frozen = frozen;
    optionsRef.current.manualAbMode = manualAbMode;
    optionsRef.current.manualPtsWork = manualPtsWork;
  }, [markerSizeMm, dictionary, sensitivity, elevationMm, focusPointNorm, frozen, manualAbMode, manualPtsWork]);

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
      if (xform) {
        renderArMeasureOverlay(ctx, out, xform, {
          cw,
          ch,
          markerSizeMm: optionsRef.current.markerSizeMm,
          manualAbMode: optionsRef.current.manualAbMode,
          manualPtsWork: optionsRef.current.manualPtsWork,
          focusPointNorm: optionsRef.current.focusPointNorm,
          topSafeY: 72,
          bottomSafeY: ch - 195,
        });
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
                elevationMm: optionsRef.current.elevationMm,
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
        drawMicroPill(ctx, readingText, cw / 2, ch - 24, 'rgba(24, 24, 27, 0.88)', '#ffffff', 11);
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
            <div className="absolute top-[calc(4.25rem+env(safe-area-inset-top))] right-3.5 left-3.5 sm:left-auto sm:w-80 bg-zinc-900/95 backdrop-blur-md border border-white/15 rounded-2xl p-4 space-y-3.5 z-20 max-h-[65dvh] overflow-y-auto">
              {/* 1. True Printed Marker Size */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>ขนาดสี่เหลี่ยมดำ ArUco จริง</span>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min={5}
                      max={200}
                      step={0.1}
                      value={markerSizeMm}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!isNaN(v) && v >= 5) onChangeMarkerSizeMm(Math.round(v * 10) / 10);
                      }}
                      className="w-16 px-2 py-0.5 rounded bg-zinc-800 border border-white/20 text-right font-mono text-xs text-white"
                    />
                    <span className="text-[11px] text-zinc-400">mm</span>
                  </div>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[27, 30, 40, 50].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => onChangeMarkerSizeMm(v)}
                      className={`min-h-[34px] rounded-lg text-xs font-mono tabular-nums border transition ${
                        Math.abs(markerSizeMm - v) < 0.15
                          ? 'bg-white text-zinc-900 border-white font-semibold'
                          : 'bg-zinc-800/80 text-zinc-200 border-white/10'
                      }`}
                    >
                      {v}mm
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Stone Thickness / Elevation Parallax Compensation */}
              <div className="space-y-1.5 pt-2 border-t border-white/10">
                <div className="flex items-center justify-between text-xs text-zinc-300">
                  <span>ชดเชยความหนาหิน/ทรง Tower</span>
                  <span className="font-mono tabular-nums font-semibold text-emerald-300">
                    +{elevationMm} mm
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { label: 'แบน', val: 0 },
                    { label: 'Palm', val: 8 },
                    { label: 'Tower', val: 16 },
                    { label: 'สูงมาก', val: 24 },
                  ].map((preset) => (
                    <button
                      key={preset.val}
                      type="button"
                      onClick={() => onChangeElevationMm(preset.val)}
                      className={`min-h-[34px] rounded-lg text-[11px] border transition ${
                        elevationMm === preset.val
                          ? 'bg-emerald-500 text-zinc-950 border-emerald-400 font-semibold'
                          : 'bg-zinc-800/80 text-zinc-200 border-white/10'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                <input
                  type="range"
                  min={0}
                  max={36}
                  step={1}
                  value={elevationMm}
                  onChange={(e) => onChangeElevationMm(parseInt(e.target.value, 10))}
                  className="w-full accent-emerald-400"
                />
              </div>

              {/* 3. One-Tap Caliper Reference Calibration */}
              {(hud.lengthMm !== null || manualDistMm !== null) && (
                <div className="space-y-1.5 pt-2 border-t border-white/10">
                  <div className="text-[11px] text-zinc-300">
                    เทียบสเกลจากเวอร์เนีย (ตอนนี้อ่านได้{' '}
                    <span className="font-mono text-white">
                      {(manualAbMode && manualDistMm !== null ? manualDistMm : hud.lengthMm)?.toFixed(1)}
                    </span>{' '}
                    mm)
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step={0.1}
                      placeholder="ค่าจริงจากเวอร์เนีย เช่น 87.5"
                      value={caliperTrueMm}
                      onChange={(e) => setCaliperTrueMm(e.target.value)}
                      className="flex-1 min-w-0 h-8 px-2.5 rounded-lg bg-zinc-800 border border-white/20 text-xs font-mono text-white placeholder:text-zinc-500"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const measured =
                          manualAbMode && manualDistMm !== null ? manualDistMm : hud.lengthMm;
                        const actual = parseFloat(caliperTrueMm);
                        if (measured && actual > 5 && measured > 5) {
                          const calibrated = Math.round(markerSizeMm * (actual / measured) * 10) / 10;
                          onChangeMarkerSizeMm(Math.max(5, Math.min(200, calibrated)));
                          setCaliperTrueMm('');
                        }
                      }}
                      className="h-8 px-2.5 rounded-lg bg-purple-600 text-white text-xs font-medium shrink-0"
                    >
                      ปรับเทียบ
                    </button>
                  </div>
                </div>
              )}

              {/* 4. Sensitivity */}
              <div className="space-y-1.5 pt-2 border-t border-white/10">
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
