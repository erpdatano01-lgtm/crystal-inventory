'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, X, AlertCircle } from 'lucide-react';

interface CameraCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCaptureFile: (file: File) => void;
}

export default function CameraCaptureModal({
  isOpen,
  onClose,
  onCaptureFile,
}: CameraCaptureModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setError(null);
    setReady(false);

    async function startCamera() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('เบราว์เซอร์นี้ไม่รองรับการเปิดกล้อง หรือไม่ได้เข้าผ่าน HTTPS/localhost');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 3840 },
            height: { ideal: 2160 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          setReady(true);
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : 'ไม่สามารถเปิดกล้องได้';
        setError(msg);
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [isOpen, facingMode]);

  if (!isOpen) return null;

  const handleCapture = () => {
    const video = videoRef.current;
    if (!video || !ready) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1920;
    canvas.height = video.videoHeight || 1080;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `camera-stone-${Date.now()}.jpg`, {
          type: 'image/jpeg',
        });
        onCaptureFile(file);
        onClose();
      },
      'image/jpeg',
      0.95
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/80 flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-modal-title"
    >
      <div
        className="w-full max-w-2xl bg-zinc-900 text-white rounded-2xl border border-zinc-800 overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-800">
          <div>
            <h2 id="camera-modal-title" className="text-sm font-semibold">
              ถ่ายภาพวัดขนาดหิน
            </h2>
            <p className="text-xs text-zinc-400">
              วางแผ่น ArUco ให้อยู่ในเฟรมเดียวกับก้อนหินบนพื้นเรียบ
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              className="w-10 h-10 rounded-xl bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-200 transition"
              aria-label="สลับกล้องหน้า/หลัง"
              title="สลับกล้อง"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-10 h-10 rounded-xl bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-200 transition"
              aria-label="ปิดกล้อง"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="relative bg-black aspect-[4/3] flex items-center justify-center overflow-hidden">
          {error ? (
            <div className="p-6 text-center max-w-sm space-y-2">
              <AlertCircle className="w-8 h-8 text-amber-400 mx-auto" />
              <p className="text-sm font-medium text-white">ไม่สามารถเปิดกล้องได้</p>
              <p className="text-xs text-zinc-400">{error}</p>
              <p className="text-xs text-zinc-500 pt-1">
                บน iPhone 15 แนะนำใช้ปุ่ม &ldquo;อัปโหลดรูปความละเอียดสูง&rdquo; เพื่อภาพคมชัดระดับ 12MP–48MP
              </p>
            </div>
          ) : (
            <>
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {/* Subtle framing guide */}
              <div className="pointer-events-none absolute inset-6 border border-white/25 rounded-xl">
                <div className="absolute top-3 left-3 text-[11px] bg-zinc-950/70 text-zinc-200 px-2.5 py-1 rounded-md">
                  วาง ArUco + หินให้อยู่ในกรอบ
                </div>
              </div>
            </>
          )}
        </div>

        <div className="px-4 py-3.5 bg-zinc-900 border-t border-zinc-800 flex items-center justify-between gap-3">
          <span className="text-xs text-zinc-400">
            {ready ? 'กล้องพร้อมถ่ายภาพ' : error ? 'ตรวจสอบสิทธิ์กล้อง' : 'กำลังเชื่อมต่อกล้อง...'}
          </span>
          <button
            type="button"
            disabled={!ready || Boolean(error)}
            onClick={handleCapture}
            className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-white text-zinc-900 font-semibold text-sm hover:bg-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <Camera className="w-4 h-4" />
            <span>ถ่ายภาพและวัดขนาด</span>
          </button>
        </div>
      </div>
    </div>
  );
}
