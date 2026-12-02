'use client';

import React, { useEffect, useRef, useState, Suspense, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Compass,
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
  ZoomIn,
} from 'lucide-react';
import {
  DEFAULT_PACKING_ROOM,
  StreamLinkStatus,
  startLiveVideoSender,
} from '@/lib/measureWebRtc';

type RotationDeg = 0 | 90 | 180 | 270;

interface ZoomCapabilityRange {
  min: number;
  max: number;
  step: number;
}

interface DeviceOrientationEventWithPermission {
  requestPermission?: () => Promise<'granted' | 'denied'>;
}

function formatLensShortLabel(label: string, idx: number): string {
  const l = label.toLowerCase();
  if (l.includes('ultra') || l.includes('0.5')) return '0.5x Ultra';
  if (l.includes('tele') || l.includes('zoom')) return '2x+ Tele';
  if (l.includes('dual') || l.includes('triple')) return '1x Multi';
  if (l.includes('wide') || l.includes('back')) return `1x เลนส์ ${idx + 1}`;
  if (l.includes('front') || l.includes('facetime')) return 'กล้องหน้า';
  return label ? label.slice(0, 14) : `เลนส์ ${idx + 1}`;
}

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
  const [sensorFps, setSensorFps] = useState<number | null>(null);
  const [maxSensorFps, setMaxSensorFps] = useState<number | null>(null);
  const [videoRes, setVideoRes] = useState<string>('');

  // Lens & Hardware Zoom State
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('auto');
  const [zoomRange, setZoomRange] = useState<ZoomCapabilityRange | null>(null);
  const [zoomValue, setZoomValue] = useState<number>(1);

  // Camera Tilt / Angle Sensor & Auto-Landscape State
  const [autoRotateEnabled, setAutoRotateEnabled] = useState<boolean>(true);
  const [tiltAngleDeg, setTiltAngleDeg] = useState<number | null>(null);
  const [pitchAngleDeg, setPitchAngleDeg] = useState<number | null>(null);
  const [sensorNeedsPermission, setSensorNeedsPermission] = useState<boolean>(false);
  const [sensorActive, setSensorActive] = useState<boolean>(false);

  const rotationRef = useRef<RotationDeg>(0);
  const mirrorRef = useRef<boolean>(false);
  const autoRotateRef = useRef<boolean>(true);
  const statusRef = useRef<StreamLinkStatus>('idle');

  useEffect(() => {
    rotationRef.current = rotationDeg;
  }, [rotationDeg]);

  useEffect(() => {
    mirrorRef.current = mirrorX;
  }, [mirrorX]);

  useEffect(() => {
    autoRotateRef.current = autoRotateEnabled;
  }, [autoRotateEnabled]);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => setStageSize({ w: el.clientWidth, h: el.clientHeight });
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFullscreen, orientationMode]);

  // Check if iOS requires explicit permission for DeviceOrientationEvent
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const DOE = window.DeviceOrientationEvent as unknown as
      | DeviceOrientationEventWithPermission
      | undefined;
    if (DOE && typeof DOE.requestPermission === 'function') {
      setSensorNeedsPermission(true);
    } else if ('DeviceOrientationEvent' in window) {
      setSensorActive(true);
    }
  }, []);

  const requestOrientationSensor = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const DOE = window.DeviceOrientationEvent as unknown as
      | DeviceOrientationEventWithPermission
      | undefined;
    if (DOE && typeof DOE.requestPermission === 'function') {
      try {
        const res = await DOE.requestPermission();
        if (res === 'granted') {
          setSensorNeedsPermission(false);
          setSensorActive(true);
        }
      } catch {
        // User declined or unavailable
      }
    } else {
      setSensorActive(true);
    }
  }, []);

  // Measure true video frame rate via requestVideoFrameCallback (fallback to playbackQuality/rAF)
  useEffect(() => {
    if (status === 'idle' || status === 'error') {
      setLiveFps(0);
      return;
    }

    let cancelled = false;
    let rafId = 0;
    let rvfcId = 0;
    let frames = 0;
    let lastTime = performance.now();
    let prevPresented = -1;

    const v = videoRef.current as
      | (HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: (now: number, meta: { presentedFrames?: number }) => void) => number;
          cancelVideoFrameCallback?: (id: number) => void;
        })
      | null;

    if (v && typeof v.requestVideoFrameCallback === 'function') {
      const onFrame = (now: number) => {
        if (cancelled) return;
        if (v.videoWidth > 0) {
          const resLabel = `${v.videoWidth}×${v.videoHeight}`;
          setVideoRes((prev) => (prev === resLabel ? prev : resLabel));
        }
        frames++;
        if (now - lastTime >= 1000) {
          setLiveFps(Math.round((frames * 1000) / (now - lastTime)));
          frames = 0;
          lastTime = now;
        }
        rvfcId = v.requestVideoFrameCallback!(onFrame);
      };
      rvfcId = v.requestVideoFrameCallback(onFrame);
      return () => {
        cancelled = true;
        if (typeof v.cancelVideoFrameCallback === 'function') {
          v.cancelVideoFrameCallback(rvfcId);
        }
      };
    }

    const tick = () => {
      if (cancelled) return;
      const vid = videoRef.current;
      const now = performance.now();

      if (vid && vid.readyState >= 2 && vid.videoWidth > 0) {
        const resLabel = `${vid.videoWidth}×${vid.videoHeight}`;
        setVideoRes((prev) => (prev === resLabel ? prev : resLabel));

        const quality =
          typeof vid.getVideoPlaybackQuality === 'function'
            ? vid.getVideoPlaybackQuality()
            : null;
        if (quality && typeof quality.totalVideoFrames === 'number') {
          if (prevPresented < 0) prevPresented = quality.totalVideoFrames;
          if (now - lastTime >= 1000) {
            const delta = Math.max(0, quality.totalVideoFrames - prevPresented);
            setLiveFps(Math.round((delta * 1000) / (now - lastTime)));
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

  // Enumerate physical camera lenses once permission is granted
  const refreshLenses = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const devices = await navigator.mediaDevices.enumerateDevices();
      const vids = devices.filter((d) => d.kind === 'videoinput');
      setVideoDevices(vids);
    } catch {
      // ignore
    }
  }, []);

  // Apply optical/sensor zoom on active video track
  const applyTrackZoom = useCallback(async (nextZoom: number) => {
    setZoomValue(nextZoom);
    const stream = streamRef.current;
    const track = stream?.getVideoTracks()?.[0];
    if (!track || typeof track.applyConstraints !== 'function') return;
    try {
      await track.applyConstraints({
        advanced: [{ zoom: nextZoom } as MediaTrackConstraintSet],
      });
    } catch {
      // Fallback: CSS preview zoom still gives visual feedback if driver rejects
    }
  }, []);

  // Build an optional rotated/mirrored outgoing stream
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

      const outStream = canvas.captureStream(60);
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
      mir: boolean = mirrorX,
      deviceId: string = selectedDeviceId
    ) => {
      cleanup();
      setStatus('connecting');
      setErrorMsg(null);
      setStatusMsg('กำลังเปิดกล้อง Full HD...');

      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error(
            'เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง (กรุณาเปิดผ่าน HTTPS เช่น Safari / Chrome)'
          );
        }

        const idealW = orient === 'landscape' ? 1920 : 1080;
        const idealH = orient === 'landscape' ? 1080 : 1920;
        const hd720W = orient === 'landscape' ? 1280 : 720;
        const hd720H = orient === 'landscape' ? 720 : 1280;

        const baseTarget: MediaTrackConstraints =
          deviceId && deviceId !== 'auto'
            ? { deviceId: { exact: deviceId } }
            : { facingMode: { ideal: facing } };

        // Try every 60fps preset in priority order: 1080p60 -> 720p60 -> 480p60 -> flexible ideal:60
        const attempts: MediaTrackConstraints[] = [
          { ...baseTarget, width: { ideal: idealW }, height: { ideal: idealH }, frameRate: { exact: 60 } },
          { ...baseTarget, width: { ideal: hd720W }, height: { ideal: hd720H }, frameRate: { exact: 60 } },
          { ...baseTarget, width: { ideal: idealW }, height: { ideal: idealH }, frameRate: { min: 50, ideal: 60 } },
          { ...baseTarget, width: { ideal: hd720W }, height: { ideal: hd720H }, frameRate: { min: 50, ideal: 60 } },
          { ...baseTarget, width: { ideal: idealW }, height: { ideal: idealH }, frameRate: { ideal: 60 } },
        ];

        let stream: MediaStream | null = null;
        let lastGetErr: unknown = null;
        for (const vConstraint of attempts) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: vConstraint,
              audio: useMic,
            });
            break;
          } catch (e) {
            lastGetErr = e;
          }
        }
        if (!stream) {
          throw lastGetErr instanceof Error ? lastGetErr : new Error('ไม่สามารถเปิดกล้องได้');
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }

        const vTrack = stream.getVideoTracks()[0];
        if (vTrack && typeof vTrack.getCapabilities === 'function') {
          try {
            const caps = vTrack.getCapabilities() as MediaTrackCapabilities & {
              frameRate?: { min?: number; max?: number };
              zoom?: { min?: number; max?: number; step?: number };
            };
            const capMaxFps = typeof caps.frameRate?.max === 'number' ? Math.round(caps.frameRate.max) : null;
            setMaxSensorFps(capMaxFps);

            // If sensor supports >30fps but opened at 30fps, force applyConstraints to 60fps
            const curFps = vTrack.getSettings?.().frameRate;
            if (capMaxFps && capMaxFps >= 50 && (!curFps || curFps < 50)) {
              try {
                await vTrack.applyConstraints({ frameRate: { min: 50, ideal: 60 } });
              } catch {
                // ignore if driver rejects dynamic fps switch
              }
            }

            if (caps.zoom && typeof caps.zoom.max === 'number' && caps.zoom.max > 1) {
              setZoomRange({
                min: caps.zoom.min ?? 1,
                max: Math.min(8, caps.zoom.max),
                step: caps.zoom.step ?? 0.1,
              });
              setZoomValue(Math.max(caps.zoom.min ?? 1, 1));
            } else {
              setZoomRange(null);
            }
          } catch {
            setZoomRange(null);
          }
        }

        if (vTrack && typeof vTrack.getSettings === 'function') {
          const settings = vTrack.getSettings();
          if (typeof settings.frameRate === 'number' && settings.frameRate > 0) {
            setSensorFps(Math.round(settings.frameRate));
          }
        }

        void refreshLenses();

        const outgoing = buildOutgoingStream(stream, rot, mir);
        stopSenderRef.current = startLiveVideoSender(
          outgoing,
          roomId,
          (st, msg) => {
            setStatus(st);
            if (msg) setStatusMsg(msg);
            if (st === 'error' && msg) setErrorMsg(msg);
          },
          { includeAudio: useMic, preferHighFps: true }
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
      refreshLenses,
      roomId,
      rotationDeg,
      selectedDeviceId,
    ]
  );

  // Listen to physical screen orientation & tilt angle sensor (Auto-Landscape when phone is rotated!)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const syncScreenOrientation = () => {
      if (!autoRotateRef.current) return;
      const isLandscape =
        window.screen?.orientation?.type?.startsWith('landscape') ||
        window.innerWidth > window.innerHeight;
      const nextOrient = isLandscape ? 'landscape' : 'portrait';
      setOrientationMode((prev) => {
        if (prev !== nextOrient && statusRef.current !== 'idle') {
          void startStreaming(
            facingMode,
            micEnabled,
            nextOrient,
            0,
            mirrorX,
            selectedDeviceId
          );
        }
        return nextOrient;
      });
      if (isLandscape) {
        setRotationDeg(0);
      }
    };

    const handleDeviceOrientation = (ev: DeviceOrientationEvent) => {
      if (ev.beta === null && ev.gamma === null) return;
      const beta = Math.round(ev.beta ?? 0);
      const gamma = Math.round(ev.gamma ?? 0);
      setPitchAngleDeg(beta);
      setTiltAngleDeg(gamma);
      setSensorActive(true);

      if (!autoRotateRef.current) return;
      // When phone has Portrait Lock ON and user turns it sideways:
      // |gamma| > 50 and |beta| < 40 means phone is physically horizontal!
      const screenIsPortrait = window.innerHeight >= window.innerWidth;
      if (screenIsPortrait) {
        if (gamma > 50 && Math.abs(beta) < 40 && rotationRef.current !== 270) {
          setRotationDeg(270);
          if (statusRef.current !== 'idle') {
            void startStreaming(
              facingMode,
              micEnabled,
              orientationMode,
              270,
              mirrorX,
              selectedDeviceId
            );
          }
        } else if (gamma < -50 && Math.abs(beta) < 40 && rotationRef.current !== 90) {
          setRotationDeg(90);
          if (statusRef.current !== 'idle') {
            void startStreaming(
              facingMode,
              micEnabled,
              orientationMode,
              90,
              mirrorX,
              selectedDeviceId
            );
          }
        } else if (
          Math.abs(gamma) < 30 &&
          Math.abs(beta) > 45 &&
          rotationRef.current !== 0
        ) {
          setRotationDeg(0);
          if (statusRef.current !== 'idle') {
            void startStreaming(
              facingMode,
              micEnabled,
              orientationMode,
              0,
              mirrorX,
              selectedDeviceId
            );
          }
        }
      }
    };

    window.addEventListener('orientationchange', syncScreenOrientation);
    window.screen?.orientation?.addEventListener?.('change', syncScreenOrientation);
    window.addEventListener('deviceorientation', handleDeviceOrientation);

    return () => {
      window.removeEventListener('orientationchange', syncScreenOrientation);
      window.screen?.orientation?.removeEventListener?.('change', syncScreenOrientation);
      window.removeEventListener('deviceorientation', handleDeviceOrientation);
    };
  }, [facingMode, micEnabled, mirrorX, orientationMode, selectedDeviceId, startStreaming]);

  // Auto-start when navigated from /packing ("ส่งวีดีโอสดขึ้น Mac")
  useEffect(() => {
    if (shouldAutostart && !autostartDoneRef.current) {
      autostartDoneRef.current = true;
      const isLandscapeNow =
        typeof window !== 'undefined' && window.innerWidth > window.innerHeight;
      void startStreaming(
        'environment',
        false,
        isLandscapeNow ? 'landscape' : 'portrait',
        0,
        false,
        'auto'
      );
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

  const isLevel = tiltAngleDeg !== null && Math.abs(tiltAngleDeg) <= 3;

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
                {sensorFps
                  ? ` (กล้อง ${sensorFps}Hz${maxSensorFps && maxSensorFps <= 30 ? ' · Safari จำกัด 30Hz' : ''})`
                  : ''}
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

        {/* Top-Left Telemetry HUD: FPS + Resolution + Tilt Angle Sensor */}
        {status !== 'idle' && status !== 'error' && (
          <div className="absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5">
            <div className="bg-zinc-950/75 backdrop-blur-sm border border-white/10 rounded-lg px-2.5 py-1 text-[11px] font-mono text-zinc-200 tabular-nums flex items-center gap-2">
              <span className="text-emerald-400 font-semibold">{liveFps} FPS</span>
              {videoRes && <span className="text-zinc-400">{videoRes}</span>}
            </div>

            {tiltAngleDeg !== null ? (
              <div
                className={`bg-zinc-950/75 backdrop-blur-sm border rounded-lg px-2.5 py-1 text-[11px] font-mono tabular-nums flex items-center gap-1.5 ${
                  isLevel
                    ? 'border-emerald-500/40 text-emerald-300'
                    : 'border-white/10 text-zinc-200'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>
                  เอียง {tiltAngleDeg}°{pitchAngleDeg !== null ? ` · ก้ม ${pitchAngleDeg}°` : ''}
                </span>
              </div>
            ) : sensorNeedsPermission ? (
              <button
                type="button"
                onClick={requestOrientationSensor}
                className="bg-zinc-950/80 border border-amber-400/40 text-amber-300 rounded-lg px-2.5 py-1 text-[11px] font-medium flex items-center gap-1"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>เปิดจับองศา</span>
              </button>
            ) : null}
          </div>
        )}

        {/* Fullscreen Floating Exit & Quick Flip Controls */}
        {isFullscreen && (
          <div className="absolute top-3 right-3 z-20 flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setAutoRotateEnabled(false);
                const nextRot = ((rotationDeg + 90) % 360) as RotationDeg;
                setRotationDeg(nextRot);
                if (status !== 'idle') {
                  void startStreaming(
                    facingMode,
                    micEnabled,
                    orientationMode,
                    nextRot,
                    mirrorX,
                    selectedDeviceId
                  );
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
                  void startStreaming(
                    facingMode,
                    micEnabled,
                    orientationMode,
                    rotationDeg,
                    nextMir,
                    selectedDeviceId
                  );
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
                กดปุ่มด้านล่างเพื่อเปิดกล้อง จับองศาอัตโนมัติ และส่งภาพสดเข้า Mac ทันที
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                void requestOrientationSensor();
                void startStreaming(
                  facingMode,
                  micEnabled,
                  orientationMode,
                  rotationDeg,
                  mirrorX,
                  selectedDeviceId
                );
              }}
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
                startStreaming(
                  facingMode,
                  micEnabled,
                  orientationMode,
                  rotationDeg,
                  mirrorX,
                  selectedDeviceId
                )
              }
              className="px-5 py-2.5 rounded-xl bg-white text-zinc-900 font-semibold text-xs"
            >
              ลองใหม่อีกครั้ง
            </button>
          </div>
        )}
      </div>

      {/* Bottom Controls: Lens/Zoom + Auto-Rotate + Orientation/Flip */}
      {!isFullscreen && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-2.5 space-y-2">
          {/* Lens Selector & Optical Zoom Strip */}
          {(videoDevices.length > 1 || zoomRange) && (
            <div className="flex flex-wrap items-center gap-1.5 pb-1.5 border-b border-zinc-800">
              {videoDevices.length > 1 && (
                <select
                  value={selectedDeviceId}
                  aria-label="เลือกเลนส์กล้อง"
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedDeviceId(nextId);
                    if (status !== 'idle') {
                      void startStreaming(
                        facingMode,
                        micEnabled,
                        orientationMode,
                        rotationDeg,
                        mirrorX,
                        nextId
                      );
                    }
                  }}
                  className="flex-1 min-w-[130px] px-2.5 py-1.5 rounded-xl bg-zinc-800 border border-zinc-700 text-xs font-medium text-white focus:outline-none"
                >
                  <option value="auto">เลนส์อัตโนมัติ</option>
                  {videoDevices.map((d, idx) => (
                    <option key={d.deviceId || idx} value={d.deviceId}>
                      {formatLensShortLabel(d.label, idx)}
                    </option>
                  ))}
                </select>
              )}

              {zoomRange && (
                <div className="flex items-center gap-1.5 bg-zinc-800 rounded-xl px-2.5 py-1">
                  <ZoomIn className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <input
                    type="range"
                    min={zoomRange.min}
                    max={zoomRange.max}
                    step={zoomRange.step}
                    value={zoomValue}
                    onChange={(e) => void applyTrackZoom(parseFloat(e.target.value))}
                    aria-label="ปรับซูมเลนส์"
                    className="w-20 sm:w-28 accent-emerald-500"
                  />
                  <span className="text-[11px] font-mono text-zinc-200 tabular-nums w-8 text-right">
                    {zoomValue.toFixed(1)}x
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = !autoRotateEnabled;
                setAutoRotateEnabled(next);
                if (next && sensorNeedsPermission) {
                  void requestOrientationSensor();
                }
              }}
              className={`py-2 px-2 rounded-xl text-[11px] font-medium flex items-center justify-center gap-1 ${
                autoRotateEnabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-300'
              }`}
              title="หมุนภาพแนวนอนอัตโนมัติตามการเอียงมือถือ"
            >
              <Compass className="w-3.5 h-3.5" />
              <span>{autoRotateEnabled ? 'Auto' : 'ล็อกมุม'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAutoRotateEnabled(false);
                const nextOrient = orientationMode === 'landscape' ? 'portrait' : 'landscape';
                setOrientationMode(nextOrient);
                if (status !== 'idle') {
                  void startStreaming(
                    facingMode,
                    micEnabled,
                    nextOrient,
                    rotationDeg,
                    mirrorX,
                    selectedDeviceId
                  );
                }
              }}
              className="py-2 px-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-[11px] font-medium flex items-center justify-center gap-1"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{orientationMode === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setAutoRotateEnabled(false);
                const nextRot = ((rotationDeg + 90) % 360) as RotationDeg;
                setRotationDeg(nextRot);
                if (status !== 'idle') {
                  void startStreaming(
                    facingMode,
                    micEnabled,
                    orientationMode,
                    nextRot,
                    mirrorX,
                    selectedDeviceId
                  );
                }
              }}
              className={`py-2 px-2 rounded-xl text-[11px] font-medium flex items-center justify-center gap-1 ${
                rotationDeg !== 0
                  ? 'bg-white text-zinc-900'
                  : 'bg-zinc-800 hover:bg-zinc-700 text-zinc-200'
              }`}
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span className="tabular-nums">{rotationDeg}°</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextMir = !mirrorX;
                setMirrorX(nextMir);
                if (status !== 'idle') {
                  void startStreaming(
                    facingMode,
                    micEnabled,
                    orientationMode,
                    rotationDeg,
                    nextMir,
                    selectedDeviceId
                  );
                }
              }}
              className={`py-2 px-2 rounded-xl text-[11px] font-medium flex items-center justify-center gap-1 ${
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
                setSelectedDeviceId('auto');
                if (status !== 'idle') {
                  void startStreaming(
                    next,
                    micEnabled,
                    orientationMode,
                    rotationDeg,
                    mirrorX,
                    'auto'
                  );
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
                  void startStreaming(
                    facingMode,
                    nextMic,
                    orientationMode,
                    rotationDeg,
                    mirrorX,
                    selectedDeviceId
                  );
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
                startStreaming(
                  facingMode,
                  micEnabled,
                  orientationMode,
                  rotationDeg,
                  mirrorX,
                  selectedDeviceId
                )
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
