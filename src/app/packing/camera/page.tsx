'use client';

import React, { useEffect, useRef, useState, Suspense, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  FlipHorizontal,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Sliders,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  DEFAULT_PACKING_ROOM,
  StreamLinkStatus,
  startLiveVideoSender,
} from '@/lib/measureWebRtc';

type RotationDeg = 0 | 90 | 180 | 270;

function RemoteCameraContent() {
  const searchParams = useSearchParams();
  const roomId =
    (searchParams.get('room') || DEFAULT_PACKING_ROOM).trim().toUpperCase() ||
    DEFAULT_PACKING_ROOM;
  const shouldAutostart = searchParams.get('autostart') === '1';

  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopSenderRef = useRef<(() => void) | null>(null);
  const transformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const transformRafRef = useRef<number | null>(null);
  const autostartDoneRef = useRef<boolean>(false);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [orientationMode, setOrientationMode] = useState<'landscape' | 'portrait'>('landscape');
  const [rotationDeg, setRotationDeg] = useState<RotationDeg>(0);
  const [mirrorX, setMirrorX] = useState<boolean>(false);
  const [micEnabled, setMicEnabled] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [status, setStatus] = useState<StreamLinkStatus>('idle');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveFps, setLiveFps] = useState<number>(0);
  const [videoRes, setVideoRes] = useState<string>('');

  const rotationRef = useRef<RotationDeg>(0);
  const mirrorRef = useRef<boolean>(false);

  useEffect(() => {
    rotationRef.current = rotationDeg;
  }, [rotationDeg]);

  useEffect(() => {
    mirrorRef.current = mirrorX;
  }, [mirrorX]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => setStageSize({ w: el.clientWidth, h: el.clientHeight });
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFullscreen, orientationMode]);

  // Measure live outgoing FPS & resolution (matches RealtimeCameraScanner)
  useEffect(() => {
    if (status === 'idle' || status === 'error') {
      setLiveFps(0);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let frames = 0;
    let lastTime = performance.now();
    let prevPresented = -1;

    const tick = () => {
      if (cancelled) return;
      const v = videoRef.current;
      const now = performance.now();

      if (v && v.readyState >= 2 && v.videoWidth > 0) {
        const resLabel = `${v.videoWidth}×${v.videoHeight}`;
        setVideoRes((prev) => (prev === resLabel ? prev : resLabel));

        const quality =
          typeof v.getVideoPlaybackQuality === 'function'
            ? v.getVideoPlaybackQuality()
            : null;
        if (quality && typeof quality.totalVideoFrames === 'number') {
          if (prevPresented < 0) prevPresented = quality.totalVideoFrames;
          if (now - lastTime >= 1000) {
            const delta = Math.max(0, quality.totalVideoFrames - prevPresented);
            const measured = Math.round((delta * 1000) / (now - lastTime));
            setLiveFps(measured);
            prevPresented = quality.totalVideoFrames;
            lastTime = now;
          }
        } else {
          frames++;
          if (now - lastTime >= 1000) {
            setLiveFps(Math.round((frames * 1000) / (now - lastTime)));
            frames = 0;
            lastTime = now;
          }
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [status]);

  const stopTransformLoop = useCallback(() => {
    if (transformRafRef.current !== null) {
      cancelAnimationFrame(transformRafRef.current);
      transformRafRef.current = null;
    }
  }, []);

  const cleanup = useCallback(() => {
    stopTransformLoop();
    if (stopSenderRef.current) {
      stopSenderRef.current();
      stopSenderRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, [stopTransformLoop]);

  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  // Build an optional rotated/mirrored outgoing stream only when rotation/mirror is active
  const buildOutgoingStream = useCallback(
    (rawStream: MediaStream, rot: RotationDeg, mir: boolean): MediaStream => {
      stopTransformLoop();
      if (rot === 0 && !mir) {
        return rawStream;
      }
      const video = videoRef.current;
      if (!video) return rawStream;
      if (!transformCanvasRef.current) {
        transformCanvasRef.current = document.createElement('canvas');
      }
      const canvas = transformCanvasRef.current;
      if (typeof canvas.captureStream !== 'function') {
        return rawStream;
      }

      const drawFrame = () => {
        const vw = video.videoWidth || 1920;
        const vh = video.videoHeight || 1080;
        const curRot = rotationRef.current;
        const curMir = mirrorRef.current;
        const sideways = curRot === 90 || curRot === 270;
        const tw = sideways ? vh : vw;
        const th = sideways ? vw : vh;

        if (canvas.width !== tw || canvas.height !== th) {
          canvas.width = tw;
          canvas.height = th;
        }
        const ctx = canvas.getContext('2d');
        if (ctx && video.readyState >= 2) {
          ctx.save();
          ctx.clearRect(0, 0, tw, th);
          ctx.translate(tw / 2, th / 2);
          if (curMir) ctx.scale(-1, 1);
          if (curRot !== 0) ctx.rotate((curRot * Math.PI) / 180);
          ctx.drawImage(video, -vw / 2, -vh / 2, vw, vh);
          ctx.restore();
        }
        transformRafRef.current = requestAnimationFrame(drawFrame);
      };
      drawFrame();

      const outStream = canvas.captureStream(30);
      rawStream.getAudioTracks().forEach((t) => outStream.addTrack(t));
      return outStream;
    },
    [stopTransformLoop]
  );

  const startStreaming = useCallback(
    async (
      facing: 'environment' | 'user' = facingMode,
      useMic = micEnabled,
      orient: 'landscape' | 'portrait' = orientationMode,
      rot: RotationDeg = rotationDeg,
      mir: boolean = mirrorX
    ) => {
      cleanup();
      setStatus('connecting');
      setErrorMsg(null);
      setStatusMsg('กำลังเปิดกล้องความละเอียด Full HD...');

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error(
            'เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง (กรุณาเปิดผ่าน HTTPS เช่น Safari / Chrome)'
          );
        }

        // Request Full HD 1920x1080 (same as /measure RealtimeCameraScanner)
        const idealW = orient === 'landscape' ? 1920 : 1080;
        const idealH = orient === 'landscape' ? 1080 : 1920;

        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: idealW },
            height: { ideal: idealH },
            frameRate: { ideal: 30 },
          },
          audio: useMic,
        });

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const outgoing = buildOutgoingStream(stream, rot, mir);
        stopSenderRef.current = startLiveVideoSender(
          outgoing,
          roomId,
          (st, msg) => {
            setStatus(st);
            if (msg) setStatusMsg(msg);
            if (st === 'error' && msg) setErrorMsg(msg);
          },
          { includeAudio: useMic }
        );
      } catch (err: any) {
        setStatus('error');
        setErrorMsg(err?.message || 'ไม่สามารถเปิดกล้องได้');
      }
    },
    [
      buildOutgoingStream,
      cleanup,
      facingMode,
      micEnabled,
      mirrorX,
      orientationMode,
      roomId,
      rotationDeg,
    ]
  );

  // Auto-start when navigated from /packing ("ส่งวีดีโอสดขึ้น Mac")
  useEffect(() => {
    if (shouldAutostart && !autostartDoneRef.current) {
      autostartDoneRef.current = true;
      void startStreaming('environment', false, 'landscape', 0, false);
    }
  }, [shouldAutostart, startStreaming]);

  const isSideways = rotationDeg === 90 || rotationDeg === 270;
  const transformParts: string[] = [];
  if (mirrorX) transformParts.push('scaleX(-1)');
  if (rotationDeg !== 0) transformParts.push(`rotate(${rotationDeg}deg)`);
  const videoTransform = transformParts.length > 0 ? transformParts.join(' ') : undefined;
  const videoStyle: React.CSSProperties =
    isSideways && stageSize.w > 0 && stageSize.h > 0
      ? {
          width: `${stageSize.h}px`,
          height: `${stageSize.w}px`,
          maxWidth: 'none',
          maxHeight: 'none',
          transform: videoTransform,
        }
      : { transform: videoTransform };

  return (
    <div
      className={`min-h-screen bg-zinc-950 text-white flex flex-col justify-between select-none ${
        isFullscreen ? 'p-0' : 'p-3.5 sm:p-4'
      }`}
    >
      {/* Top Bar */}
      {!isFullscreen && (
        <div className="flex items-center justify-between gap-2 bg-zinc-900 border border-zinc-800 rounded-2xl p-2.5 sm:p-3">
          <div className="flex items-center gap-2 min-w-0">
            <Link
              href="/packing"
              className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 shrink-0 transition"
              title="กลับหน้าแพ็คของ"
              aria-label="กลับหน้าแพ็คของ"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-tight truncate">
                ส่งภาพกล้องสดเข้า Mac
              </p>
              <p className="text-[11px] font-mono text-zinc-400 tabular-nums">
                {videoRes || '1920×1080'} · {liveFps > 0 ? `${liveFps} FPS` : '-- FPS'}
              </p>
            </div>
          </div>

          <div className="shrink-0 flex items-center gap-1.5">
            {status === 'connected' ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>กำลังแชร์สด</span>
              </span>
            ) : status === 'waiting' || status === 'connecting' ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-medium">
                <Wifi className="w-3.5 h-3.5 animate-pulse" />
                <span>รอ Mac รับ...</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-400 text-[11px] font-medium">
                <WifiOff className="w-3.5 h-3.5" />
                <span>ยังไม่เริ่ม</span>
              </span>
            )}
          </div>
        </div>
      )}

      {/* Camera Preview Stage */}
      <div
        ref={stageRef}
        className={`relative flex-1 bg-black flex items-center justify-center overflow-hidden ${
          isFullscreen ? 'w-full h-screen' : 'my-3 rounded-2xl border border-zinc-800'
        }`}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          style={videoStyle}
          className={isSideways ? 'object-contain shrink-0' : 'w-full h-full object-contain'}
        />

        {/* Telemetry FPS Badge inside Stage */}
        {status !== 'idle' && status !== 'error' && (
          <div className="absolute top-3 left-3 z-10 bg-zinc-950/75 backdrop-blur-sm border border-white/10 rounded-lg px-2.5 py-1 text-[11px] font-mono text-zinc-200 tabular-nums flex items-center gap-2">
            <span className="text-emerald-400 font-semibold">{liveFps} FPS</span>
            {videoRes && <span className="text-zinc-400">{videoRes}</span>}
          </div>
        )}

        {/* Fullscreen Floating Exit & Quick Flip Controls */}
        {isFullscreen && (
          <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const nextRot = ((rotationDeg + 90) % 360) as RotationDeg;
                setRotationDeg(nextRot);
                if (status !== 'idle') {
                  void startStreaming(facingMode, micEnabled, orientationMode, nextRot, mirrorX);
                }
              }}
              className="px-2.5 py-1.5 rounded-lg bg-zinc-900/85 border border-white/15 text-xs font-medium flex items-center gap-1"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{rotationDeg}°</span>
            </button>
            <button
              type="button"
              onClick={() => {
                const nextMir = !mirrorX;
                setMirrorX(nextMir);
                if (status !== 'idle') {
                  void startStreaming(facingMode, micEnabled, orientationMode, rotationDeg, nextMir);
                }
              }}
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 ${
                mirrorX ? 'bg-white text-zinc-900 border-white' : 'bg-zinc-900/85 border-white/15'
              }`}
            >
              <FlipHorizontal className="w-3.5 h-3.5" />
              <span>สลับข้าง</span>
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="px-3 py-1.5 rounded-lg bg-white text-zinc-900 text-xs font-semibold flex items-center gap-1"
            >
              <Minimize2 className="w-3.5 h-3.5" />
              <span>ย่อจอ</span>
            </button>
          </div>
        )}

        {status !== 'idle' && status !== 'error' && statusMsg && (
          <div className="absolute bottom-3 left-3 right-3 bg-zinc-950/80 backdrop-blur-sm border border-white/10 rounded-xl px-3 py-2 text-[11px] text-zinc-200 text-center">
            {statusMsg}
          </div>
        )}

        {status === 'idle' && (
          <div className="absolute inset-0 bg-zinc-950/90 flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">
              <Camera className="w-7 h-7 text-emerald-400" />
            </div>
            <div className="space-y-1 max-w-xs">
              <h2 className="text-base font-semibold">แชร์ภาพกล้องสดเข้า Mac (Full HD)</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                กดปุ่มด้านล่างเพื่อเปิดกล้อง แล้วบน Mac กด &ldquo;รอรับภาพสด (Mac)&rdquo; ได้ทันทีโดยไม่ต้องสแกน QR
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                startStreaming(facingMode, micEnabled, orientationMode, rotationDeg, mirrorX)
              }
              className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition flex items-center gap-2"
            >
              <Radio className="w-4 h-4" />
              <span>เปิดกล้อง &amp; แชร์ภาพสดเข้า Mac</span>
            </button>
          </div>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 bg-zinc-950/95 flex flex-col items-center justify-center p-6 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-rose-400" />
            <p className="text-sm font-semibold text-rose-300">เกิดข้อผิดพลาด</p>
            <p className="text-xs text-zinc-300 max-w-xs">{errorMsg}</p>
            <button
              type="button"
              onClick={() =>
                startStreaming(facingMode, micEnabled, orientationMode, rotationDeg, mirrorX)
              }
              className="px-5 py-2.5 rounded-xl bg-white text-zinc-900 font-semibold text-xs"
            >
              ลองใหม่อีกครั้ง
            </button>
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      {!isFullscreen && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-2.5 space-y-2">
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const nextOrient = orientationMode === 'landscape' ? 'portrait' : 'landscape';
                setOrientationMode(nextOrient);
                if (status !== 'idle') {
                  void startStreaming(facingMode, micEnabled, nextOrient, rotationDeg, mirrorX);
                }
              }}
              className="py-2 px-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{orientationMode === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextRot = ((rotationDeg + 90) % 360) as RotationDeg;
                setRotationDeg(nextRot);
                if (status !== 'idle') {
                  void startStreaming(facingMode, micEnabled, orientationMode, nextRot, mirrorX);
                }
              }}
              className={`py-2 px-2.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 ${
                rotationDeg !== 0
                  ? 'bg-white text-zinc-900'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
              }`}
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span className="tabular-nums">หมุน {rotationDeg}°</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextMir = !mirrorX;
                setMirrorX(nextMir);
                if (status !== 'idle') {
                  void startStreaming(facingMode, micEnabled, orientationMode, rotationDeg, nextMir);
                }
              }}
              className={`py-2 px-2.5 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 ${
                mirrorX
                  ? 'bg-white text-zinc-900'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
              }`}
            >
              <FlipHorizontal className="w-3.5 h-3.5" />
              <span>สลับข้าง</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = facingMode === 'environment' ? 'user' : 'environment';
                setFacingMode(next);
                if (status !== 'idle') {
                  void startStreaming(next, micEnabled, orientationMode, rotationDeg, mirrorX);
                }
              }}
              className="flex-1 py-2.5 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium flex items-center justify-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{facingMode === 'environment' ? 'กล้องหลัง' : 'กล้องหน้า'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextMic = !micEnabled;
                setMicEnabled(nextMic);
                if (status !== 'idle') {
                  void startStreaming(facingMode, nextMic, orientationMode, rotationDeg, mirrorX);
                }
              }}
              className={`py-2.5 px-3 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 ${
                micEnabled ? 'bg-white text-zinc-900' : 'bg-zinc-800 text-zinc-300'
              }`}
            >
              {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              aria-label="ขยายเต็มจอ"
              className="py-2.5 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium flex items-center justify-center gap-1"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>เต็มจอ</span>
            </button>

            <button
              type="button"
              onClick={() =>
                startStreaming(facingMode, micEnabled, orientationMode, rotationDeg, mirrorX)
              }
              className="py-2.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>เชื่อมใหม่</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function RemoteCameraPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 text-white flex items-center justify-center text-sm">
          กำลังโหลดกล้อง...
        </div>
      }
    >
      <RemoteCameraContent />
    </Suspense>
  );
}
