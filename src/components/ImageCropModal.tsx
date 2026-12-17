'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  Crop,
  FlipHorizontal2,
  Loader2,
  RotateCcw,
  RotateCw,
  Undo2,
  X,
} from 'lucide-react';

export interface ImageCropSource {
  kind: 'file' | 'url';
  file?: File;
  url?: string;
  name: string;
}

interface ImageCropModalProps {
  source: ImageCropSource | null;
  onClose: () => void;
  onConfirm: (croppedFile: File) => void | Promise<void>;
  confirmLabel?: string;
}

type AspectPreset = 'free' | '1:1' | '4:3' | '3:4';

interface NormalizedRect {
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
}

type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_CROP_FRACTION = 0.08;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function getAspectRatioValue(preset: AspectPreset): number | null {
  if (preset === '1:1') return 1;
  if (preset === '4:3') return 4 / 3;
  if (preset === '3:4') return 3 / 4;
  return null;
}

function buildDefaultCropForAspect(
  imgW: number,
  imgH: number,
  preset: AspectPreset
): NormalizedRect {
  const ratio = getAspectRatioValue(preset);
  if (!ratio || imgW <= 0 || imgH <= 0) {
    return { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  }

  const imgRatio = imgW / imgH;
  let w = 0.88;
  let h = (w * imgRatio) / ratio;
  if (h > 0.88) {
    h = 0.88;
    w = (h * ratio) / imgRatio;
  }

  return {
    x: (1 - w) / 2,
    y: (1 - h) / 2,
    w,
    h,
  };
}

function loadHtmlImage(src: string, crossOrigin?: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (crossOrigin) img.crossOrigin = crossOrigin;
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('ไม่สามารถโหลดรูปภาพสำหรับแก้ไขได้'));
    img.src = src;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

export default function ImageCropModal({
  source,
  onClose,
  onConfirm,
  confirmLabel = 'ใช้รูปที่ปรับแต่งแล้ว',
}: ImageCropModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [rotation, setRotation] = useState<number>(0); // 0, 90, 180, 270
  const [flipH, setFlipH] = useState(false);
  const [aspect, setAspect] = useState<AspectPreset>('free');
  const [crop, setCrop] = useState<NormalizedRect>({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });

  const dragStateRef = useRef<{
    handle: DragHandle;
    startClientX: number;
    startClientY: number;
    startCrop: NormalizedRect;
    stageW: number;
    stageH: number;
  } | null>(null);

  const rotatedDims = React.useMemo(() => {
    if (!loadedImg) return { w: 1, h: 1 };
    const iw = loadedImg.naturalWidth || loadedImg.width;
    const ih = loadedImg.naturalHeight || loadedImg.height;
    const swap = rotation % 180 !== 0;
    return { w: swap ? ih : iw, h: swap ? iw : ih };
  }, [loadedImg, rotation]);

  // Capture opener & focus dialog + Escape handling
  useEffect(() => {
    if (!source) return;
    openerRef.current = document.activeElement as HTMLElement | null;
    const timer = window.setTimeout(() => {
      dialogRef.current?.focus();
    }, 10);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
      openerRef.current?.focus?.();
    };
  }, [source, saving, onClose]);

  // Load source image safely (supports File, data:, blob:, and remote R2 via proxy fallback)
  useEffect(() => {
    if (!source) {
      setLoadedImg(null);
      setLoadError(null);
      return;
    }

    let cancelled = false;
    let objectUrlToRevoke: string | null = null;

    const run = async () => {
      setLoading(true);
      setLoadError(null);
      setRotation(0);
      setFlipH(false);
      setAspect('free');
      setCrop({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });

      try {
        let img: HTMLImageElement;

        if (source.kind === 'file' && source.file) {
          objectUrlToRevoke = URL.createObjectURL(source.file);
          img = await loadHtmlImage(objectUrlToRevoke);
        } else if (source.url) {
          if (source.url.startsWith('data:') || source.url.startsWith('blob:')) {
            img = await loadHtmlImage(source.url);
          } else {
            try {
              img = await loadHtmlImage(source.url, 'anonymous');
            } catch {
              const proxied = `/api/image-proxy?url=${encodeURIComponent(source.url)}`;
              img = await loadHtmlImage(proxied);
            }
          }
        } else {
          throw new Error('ไม่พบไฟล์รูปภาพ');
        }

        if (!cancelled) {
          setLoadedImg(img);
        }
      } catch (err: unknown) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : 'ไม่สามารถโหลดรูปภาพสำหรับแก้ไขได้'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      if (objectUrlToRevoke) URL.revokeObjectURL(objectUrlToRevoke);
    };
  }, [source]);

  // Render rotated/flipped preview onto display canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || !loadedImg) return;

    const maxPreview = 960;
    const scale = Math.min(1, maxPreview / Math.max(rotatedDims.w, rotatedDims.h));
    const cw = Math.max(1, Math.round(rotatedDims.w * scale));
    const ch = Math.max(1, Math.round(rotatedDims.h * scale));

    canvas.width = cw;
    canvas.height = ch;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, cw, ch);
    ctx.save();
    ctx.translate(cw / 2, ch / 2);
    ctx.rotate((rotation * Math.PI) / 180);
    ctx.scale(flipH ? -1 : 1, 1);

    const drawW = rotation % 180 !== 0 ? ch : cw;
    const drawH = rotation % 180 !== 0 ? cw : ch;
    ctx.drawImage(loadedImg, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }, [loadedImg, rotation, flipH, rotatedDims]);

  const handleSelectAspect = (next: AspectPreset) => {
    setAspect(next);
    if (next === 'free') return;
    setCrop(buildDefaultCropForAspect(rotatedDims.w, rotatedDims.h, next));
  };

  const handleRotate = (delta: number) => {
    const nextRot = (rotation + delta + 360) % 360;
    setRotation(nextRot);
    const swap = nextRot % 180 !== 0;
    const nextW = loadedImg ? (swap ? loadedImg.naturalHeight : loadedImg.naturalWidth) : 1;
    const nextH = loadedImg ? (swap ? loadedImg.naturalWidth : loadedImg.naturalHeight) : 1;
    if (aspect !== 'free') {
      setCrop(buildDefaultCropForAspect(nextW, nextH, aspect));
    }
  };

  const handleReset = () => {
    setRotation(0);
    setFlipH(false);
    setAspect('free');
    setCrop({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
  };

  const startDrag = (handle: DragHandle, e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragStateRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCrop: { ...crop },
      stageW: rect.width,
      stageH: rect.height,
    };
  };

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const drag = dragStateRef.current;
      if (!drag) return;

      const dx = (e.clientX - drag.startClientX) / drag.stageW;
      const dy = (e.clientY - drag.startClientY) / drag.stageH;
      const s = drag.startCrop;
      const lockedRatio = getAspectRatioValue(aspect);
      const imgRatio = rotatedDims.w / rotatedDims.h;

      if (drag.handle === 'move') {
        setCrop({
          ...s,
          x: clamp(s.x + dx, 0, 1 - s.w),
          y: clamp(s.y + dy, 0, 1 - s.h),
        });
        return;
      }

      let nx = s.x;
      let ny = s.y;
      let nw = s.w;
      let nh = s.h;

      if (drag.handle.includes('e')) {
        nw = clamp(s.w + dx, MIN_CROP_FRACTION, 1 - s.x);
      }
      if (drag.handle.includes('w')) {
        const right = s.x + s.w;
        nx = clamp(s.x + dx, 0, right - MIN_CROP_FRACTION);
        nw = right - nx;
      }
      if (drag.handle.includes('s')) {
        nh = clamp(s.h + dy, MIN_CROP_FRACTION, 1 - s.y);
      }
      if (drag.handle.includes('n')) {
        const bottom = s.y + s.h;
        ny = clamp(s.y + dy, 0, bottom - MIN_CROP_FRACTION);
        nh = bottom - ny;
      }

      if (lockedRatio) {
        // Derive height from width while staying inside [0..1]
        let targetH = (nw * imgRatio) / lockedRatio;
        const maxH = drag.handle.includes('n') ? s.y + s.h : 1 - ny;
        if (targetH > maxH) {
          targetH = maxH;
          const adjustedW = (targetH * lockedRatio) / imgRatio;
          if (drag.handle.includes('w')) {
            nx = s.x + s.w - adjustedW;
          }
          nw = adjustedW;
        }
        if (drag.handle.includes('n')) {
          ny = s.y + s.h - targetH;
        }
        nh = targetH;
      }

      setCrop({
        x: clamp(nx, 0, 1 - MIN_CROP_FRACTION),
        y: clamp(ny, 0, 1 - MIN_CROP_FRACTION),
        w: clamp(nw, MIN_CROP_FRACTION, 1),
        h: clamp(nh, MIN_CROP_FRACTION, 1),
      });
    },
    [aspect, rotatedDims]
  );

  const endDrag = () => {
    dragStateRef.current = null;
  };

  const outputPixelSize = React.useMemo(() => {
    const rawW = Math.max(1, Math.round(crop.w * rotatedDims.w));
    const rawH = Math.max(1, Math.round(crop.h * rotatedDims.h));
    const maxEdge = 1200;
    const longest = Math.max(rawW, rawH);
    if (longest > maxEdge) {
      const scale = maxEdge / longest;
      return {
        w: Math.max(1, Math.round(rawW * scale)),
        h: Math.max(1, Math.round(rawH * scale)),
      };
    }
    return { w: rawW, h: rawH };
  }, [crop, rotatedDims]);

  const handleApplyCrop = async () => {
    if (!loadedImg || !source || saving) return;
    setSaving(true);
    setLoadError(null);

    try {
      // 1. Render full rotated+flipped image onto an intermediate canvas
      const fullCanvas = document.createElement('canvas');
      fullCanvas.width = rotatedDims.w;
      fullCanvas.height = rotatedDims.h;
      const fullCtx = fullCanvas.getContext('2d');
      if (!fullCtx) throw new Error('ไม่สามารถสร้าง Canvas ได้');

      fullCtx.translate(rotatedDims.w / 2, rotatedDims.h / 2);
      fullCtx.rotate((rotation * Math.PI) / 180);
      fullCtx.scale(flipH ? -1 : 1, 1);
      const iw = loadedImg.naturalWidth || loadedImg.width;
      const ih = loadedImg.naturalHeight || loadedImg.height;
      fullCtx.drawImage(loadedImg, -iw / 2, -ih / 2, iw, ih);

      // 2. Extract cropped region & cap longest edge at 1200px
      const sx = Math.round(crop.x * rotatedDims.w);
      const sy = Math.round(crop.y * rotatedDims.h);
      const sw = Math.max(1, Math.round(crop.w * rotatedDims.w));
      const sh = Math.max(1, Math.round(crop.h * rotatedDims.h));

      const outCanvas = document.createElement('canvas');
      outCanvas.width = outputPixelSize.w;
      outCanvas.height = outputPixelSize.h;
      const outCtx = outCanvas.getContext('2d');
      if (!outCtx) throw new Error('ไม่สามารถสร้าง Canvas ผลลัพธ์ได้');

      outCtx.imageSmoothingEnabled = true;
      outCtx.imageSmoothingQuality = 'high';
      outCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, outputPixelSize.w, outputPixelSize.h);

      let blob = await canvasToBlob(outCanvas, 'image/webp', 0.82);
      let mimeType: 'image/webp' | 'image/jpeg' = 'image/webp';
      if (!blob || blob.type !== 'image/webp') {
        blob = await canvasToBlob(outCanvas, 'image/jpeg', 0.85);
        mimeType = 'image/jpeg';
      }
      if (!blob) throw new Error('ไม่สามารถบันทึกภาพที่ครอปได้');

      const baseName =
        source.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'stone';
      const ext = mimeType === 'image/jpeg' ? 'jpg' : 'webp';
      const outFile = new File([blob], `${baseName}_crop_${Date.now()}.${ext}`, {
        type: mimeType,
        lastModified: Date.now(),
      });

      await onConfirm(outFile);
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการครอปรูป');
    } finally {
      setSaving(false);
    }
  };

  if (!source) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-3 sm:p-5 backdrop-blur-xs"
      onClick={() => !saving && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[92vh] outline-none"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 sm:px-5 py-3.5 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100 text-purple-700">
              <Crop className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h3 id={titleId} className="text-sm font-bold text-slate-900 truncate">
                ครอปและปรับแต่งรูปหิน
              </h3>
              <p className="text-[11px] text-slate-500 truncate">{source.name}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="ปิดหน้าต่างครอปรูป"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Dark Stage for accurate crystal preview */}
        <div className="flex-1 min-h-0 bg-slate-950 flex items-center justify-center p-4 overflow-hidden select-none">
          {loading ? (
            <div className="flex flex-col items-center gap-2 text-slate-300 py-16">
              <Loader2 className="w-6 h-6 animate-spin text-purple-400" />
              <span className="text-xs">กำลังโหลดรูปภาพ...</span>
            </div>
          ) : loadError ? (
            <div className="text-center text-rose-300 text-xs px-4 py-12 max-w-sm space-y-2">
              <p className="font-semibold">ไม่สามารถเปิดรูปนี้ได้</p>
              <p className="text-rose-200/80">{loadError}</p>
            </div>
          ) : loadedImg ? (
            <div
              ref={stageRef}
              className="relative inline-block max-w-full max-h-[52vh] touch-none"
              style={{
                aspectRatio: `${rotatedDims.w} / ${rotatedDims.h}`,
              }}
            >
              <canvas
                ref={previewCanvasRef}
                className="block w-full h-full max-h-[52vh] object-contain rounded"
              />

              {/* Dimmed overlay outside crop rect using box-shadow */}
              <div
                role="presentation"
                onPointerDown={(e) => startDrag('move', e)}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                style={{
                  left: `${crop.x * 100}%`,
                  top: `${crop.y * 100}%`,
                  width: `${crop.w * 100}%`,
                  height: `${crop.h * 100}%`,
                  boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.62)',
                }}
                className="absolute border-2 border-white cursor-move"
              >
                {/* Rule-of-thirds grid */}
                <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/30" />
                <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/30" />
                <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/30" />
                <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/30" />

                {/* Corner Resize Handles */}
                {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => {
                  const posClass =
                    corner === 'nw'
                      ? '-top-2 -left-2 cursor-nwse-resize'
                      : corner === 'ne'
                      ? '-top-2 -right-2 cursor-nesw-resize'
                      : corner === 'sw'
                      ? '-bottom-2 -left-2 cursor-nesw-resize'
                      : '-bottom-2 -right-2 cursor-nwse-resize';

                  return (
                    <button
                      key={corner}
                      type="button"
                      aria-label={`ปรับขนาดมุม ${corner}`}
                      onPointerDown={(e) => startDrag(corner, e)}
                      onPointerMove={onPointerMove}
                      onPointerUp={endDrag}
                      onPointerCancel={endDrag}
                      className={`absolute ${posClass} w-4 h-4 rounded-full bg-white border-2 border-purple-600 shadow-md`}
                    />
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>

        {/* Controls Bar */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-white space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Aspect Ratio Presets */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] font-semibold text-slate-500 mr-1">
                สัดส่วน:
              </span>
              {(
                [
                  { id: 'free', label: 'อิสระ' },
                  { id: '1:1', label: '1:1 จัตุรัส' },
                  { id: '4:3', label: '4:3' },
                  { id: '3:4', label: '3:4 แนวตั้ง' },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectAspect(item.id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium transition ${
                    aspect === item.id
                      ? 'bg-purple-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            {/* Rotate / Flip / Reset */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleRotate(-90)}
                title="หมุนซ้าย 90°"
                aria-label="หมุนซ้าย 90 องศา"
                className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 transition"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleRotate(90)}
                title="หมุนขวา 90°"
                aria-label="หมุนขวา 90 องศา"
                className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 transition"
              >
                <RotateCw className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setFlipH((v) => !v)}
                title="พลิกแนวนอน"
                aria-label="พลิกภาพแนวนอน"
                className={`p-2 rounded-lg border transition ${
                  flipH
                    ? 'border-purple-300 bg-purple-50 text-purple-700'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <FlipHorizontal2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleReset}
                title="รีเซ็ตทั้งหมด"
                aria-label="รีเซ็ตกรอบครอปและการหมุน"
                className="p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 transition"
              >
                <Undo2 className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-slate-500 tabular-nums">
              ขนาดผลลัพธ์: {outputPixelSize.w} × {outputPixelSize.h} px
            </span>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-100 transition disabled:opacity-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                onClick={handleApplyCrop}
                disabled={loading || !!loadError || !loadedImg || saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition disabled:opacity-50"
              >
                {saving ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>กำลังบันทึก...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{confirmLabel}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
