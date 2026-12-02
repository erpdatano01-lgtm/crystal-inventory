'use client';

import React, { useEffect, useRef, useState, Suspense, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Camera,
  RefreshCw,
  Wifi,
  WifiOff,
  Mic,
  MicOff,
  FlipHorizontal,
  AlertCircle,
  CheckCircle2,
  Radio,
} from 'lucide-react';
import {
  DEFAULT_PACKING_ROOM,
  StreamLinkStatus,
  startLiveVideoSender,
} from '@/lib/measureWebRtc';

function RemoteCameraContent() {
  const searchParams = useSearchParams();
  const roomId =
    (searchParams.get('room') || DEFAULT_PACKING_ROOM).trim().toUpperCase() ||
    DEFAULT_PACKING_ROOM;

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const stopSenderRef = useRef<(() => void) | null>(null);

  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [micEnabled, setMicEnabled] = useState<boolean>(false);
  const [status, setStatus] = useState<StreamLinkStatus>('idle');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cleanup = useCallback(() => {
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
  }, []);

  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  const startStreaming = async (
    facing: 'environment' | 'user' = facingMode,
    useMic = micEnabled
  ) => {
    cleanup();
    setStatus('connecting');
    setErrorMsg(null);
    setStatusMsg('กำลังเปิดกล้องมือถือ...');

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง (กรุณาเปิดผ่าน HTTPS เช่น Safari / Chrome)'
        );
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: facing },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30 },
        },
        audio: useMic,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      stopSenderRef.current = startLiveVideoSender(
        stream,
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
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex flex-col justify-between p-4 select-none">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 bg-zinc-900 border border-zinc-800 rounded-2xl p-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-zinc-800 border border-zinc-700 flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold tracking-tight truncate">
              Vivida Packing Live Camera
            </p>
            <p className="text-[11px] font-mono text-zinc-400">ห้อง: {roomId}</p>
          </div>
        </div>

        <div className="shrink-0">
          {status === 'connected' ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>กำลังส่งภาพสด</span>
            </span>
          ) : status === 'waiting' || status === 'connecting' ? (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-medium">
              <Wifi className="w-3.5 h-3.5 animate-pulse" />
              <span>รอ Mac รับสัญญาณ...</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-400 text-[11px] font-medium">
              <WifiOff className="w-3.5 h-3.5" />
              <span>ยังไม่เริ่ม</span>
            </span>
          )}
        </div>
      </div>

      {/* Camera Preview */}
      <div className="relative flex-1 my-3 rounded-2xl overflow-hidden bg-black border border-zinc-800 flex items-center justify-center">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className="w-full h-full object-cover"
        />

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
              <h2 className="text-base font-semibold">ส่งวิดีโอสดเข้าหน้าแพ็คของบน Mac</h2>
              <p className="text-xs text-zinc-400 leading-relaxed">
                กดปุ่มด้านล่างเพื่อเปิดกล้องหลัง แล้วบน Mac กด &ldquo;รับสัญญาณกล้องสด&rdquo; ภาพจะเชื่อมต่อกันทันที
              </p>
            </div>
            <button
              type="button"
              onClick={() => startStreaming(facingMode, micEnabled)}
              className="px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition flex items-center gap-2"
            >
              <Radio className="w-4 h-4" />
              <span>เปิดกล้อง &amp; ส่งภาพสดเข้า Mac</span>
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
              onClick={() => startStreaming(facingMode, micEnabled)}
              className="px-5 py-2.5 rounded-xl bg-white text-zinc-900 font-semibold text-xs"
            >
              ลองใหม่อีกครั้ง
            </button>
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            const next = facingMode === 'environment' ? 'user' : 'environment';
            setFacingMode(next);
            if (status !== 'idle') startStreaming(next, micEnabled);
          }}
          className="flex-1 py-2.5 px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-xs font-medium flex items-center justify-center gap-1.5"
        >
          <FlipHorizontal className="w-4 h-4" />
          <span>{facingMode === 'environment' ? 'กล้องหลัง' : 'กล้องหน้า'}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            const nextMic = !micEnabled;
            setMicEnabled(nextMic);
            if (status !== 'idle') startStreaming(facingMode, nextMic);
          }}
          className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-medium flex items-center justify-center gap-1.5 ${
            micEnabled ? 'bg-white text-zinc-900' : 'bg-zinc-800 text-zinc-300'
          }`}
        >
          {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
          <span>{micEnabled ? 'เปิดไมค์' : 'ปิดไมค์'}</span>
        </button>

        <button
          type="button"
          onClick={() => startStreaming(facingMode, micEnabled)}
          className="py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
        >
          <RefreshCw className="w-4 h-4" />
          <span>เชื่อมใหม่</span>
        </button>
      </div>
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
