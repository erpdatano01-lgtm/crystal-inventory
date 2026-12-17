'use client';

import React, { useState, useRef } from 'react';
import {
  Camera,
  UploadCloud,
  X,
  CheckCircle2,
  Sparkles,
  AlertCircle,
  Crop,
  Loader2,
} from 'lucide-react';
import { compressAndConvertToWebP, formatFileSize } from '@/utils/imageCompression';
import ImageCropModal, { ImageCropSource } from '@/components/ImageCropModal';

interface ImageUploaderProps {
  images: string[];
  onChange: (images: string[]) => void;
  maxFiles?: number;
  label?: string;
  allowCamera?: boolean;
  folder?: 'receipts' | 'products';
  sku?: string;
}

interface UploadingState {
  id: string;
  originalName: string;
  progress: number;
  originalSize: number;
  compressedSize?: number;
  reductionPercentage?: number;
  usedOriginal?: boolean;
  formatLabel?: string;
  status: 'compressing' | 'uploading' | 'done' | 'error';
  errorMessage?: string;
}

export default function ImageUploader({
  images,
  onChange,
  maxFiles = 5,
  label = 'รูปภาพ (แปลง WebP อัตโนมัติ)',
  allowCamera = true,
  folder = 'products',
  sku,
}: ImageUploaderProps) {
  const [uploadingFiles, setUploadingFiles] = useState<UploadingState[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [cropBeforeUpload, setCropBeforeUpload] = useState(false);
  const [pendingCropQueue, setPendingCropQueue] = useState<File[]>([]);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const uploadSingleFile = async (
    file: File,
    replaceIndex?: number
  ): Promise<string | null> => {
    const uploadId = `${file.name}-${Date.now()}-${Math.random()}`;
    const initialUploadState: UploadingState = {
      id: uploadId,
      originalName: file.name,
      progress: 10,
      originalSize: file.size,
      status: 'compressing',
    };

    setUploadingFiles((prev) => [...prev, initialUploadState]);

    try {
      // Step 1: Compress & convert to .webp client-side (Max 1200px longest edge, never enlarges)
      const compression = await compressAndConvertToWebP(file, 1200, 0.8);

      setUploadingFiles((prev) =>
        prev.map((item) =>
          item.id === uploadId
            ? {
                ...item,
                compressedSize: compression.compressedSize,
                reductionPercentage: compression.reductionPercentage,
                usedOriginal: compression.usedOriginal,
                formatLabel: compression.formatLabel,
                progress: 50,
                status: 'uploading',
              }
            : item
        )
      );

      // Step 2: Upload to Cloudflare R2 / Server API with folder & sku
      const formData = new FormData();
      formData.append('file', compression.file);
      formData.append('folder', folder);
      if (sku) formData.append('sku', sku);

      const res = await fetch('/api/upload', {
        method: 'POST',
        body: formData,
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Upload failed');
      }

      const data = await res.json();
      const uploadedUrl = data.url as string;

      if (typeof replaceIndex === 'number') {
        const next = [...images];
        next[replaceIndex] = uploadedUrl;
        onChange(next);
      }

      setUploadingFiles((prev) =>
        prev.map((item) =>
          item.id === uploadId ? { ...item, progress: 100, status: 'done' } : item
        )
      );

      setTimeout(() => {
        setUploadingFiles((prev) =>
          prev.filter((item) => item.id !== uploadId || item.status !== 'done')
        );
      }, 2200);

      return uploadedUrl;
    } catch (err: unknown) {
      console.error('Image processing/upload error:', err);
      const message =
        err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการอัปโหลด';
      setUploadingFiles((prev) =>
        prev.map((item) =>
          item.id === uploadId
            ? {
                ...item,
                status: 'error',
                errorMessage: message,
              }
            : item
        )
      );
      return null;
    }
  };

  const handleProcessFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files).filter((f) => {
      if (!f.type.startsWith('image/')) {
        alert(`ไฟล์ ${f.name} ไม่ใช่รูปภาพ`);
        return false;
      }
      return true;
    });
    if (!fileArray.length) return;

    if (images.length + fileArray.length > maxFiles) {
      alert(`สามารถอัปโหลดได้สูงสุด ${maxFiles} รูป`);
      return;
    }

    if (cropBeforeUpload) {
      setPendingCropQueue((prev) => [...prev, ...fileArray]);
      return;
    }

    const workingImages = [...images];
    for (const file of fileArray) {
      const uploadedUrl = await uploadSingleFile(file);
      if (uploadedUrl) {
        workingImages.push(uploadedUrl);
        onChange([...workingImages]);
      }
    }
  };

  const removeImage = (indexToRemove: number) => {
    onChange(images.filter((_, idx) => idx !== indexToRemove));
  };

  const activeCropSource: ImageCropSource | null =
    editingIndex !== null && images[editingIndex]
      ? {
          kind: 'url',
          url: images[editingIndex],
          name: `${sku || 'stone'}_${editingIndex + 1}.webp`,
        }
      : pendingCropQueue.length > 0
      ? {
          kind: 'file',
          file: pendingCropQueue[0],
          name: pendingCropQueue[0].name,
        }
      : null;

  const handleCropClose = () => {
    if (editingIndex !== null) {
      setEditingIndex(null);
    } else if (pendingCropQueue.length > 0) {
      setPendingCropQueue((prev) => prev.slice(1));
    }
  };

  const handleCropConfirm = async (croppedFile: File) => {
    if (editingIndex !== null) {
      const idx = editingIndex;
      setEditingIndex(null);
      await uploadSingleFile(croppedFile, idx);
      return;
    }

    if (pendingCropQueue.length > 0) {
      setPendingCropQueue((prev) => prev.slice(1));
      const uploadedUrl = await uploadSingleFile(croppedFile);
      if (uploadedUrl) {
        onChange([...images, uploadedUrl]);
      }
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-xs font-semibold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
          <Sparkles className="w-3.5 h-3.5 text-purple-600" />
          {label}
        </label>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCropBeforeUpload((v) => !v)}
            aria-pressed={cropBeforeUpload}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border transition ${
              cropBeforeUpload
                ? 'bg-purple-50 text-purple-700 border-purple-300'
                : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
            }`}
            title="เปิดเพื่อให้หน้าต่างครอปรูปเด้งขึ้นทันทีตอนเลือกรูปใหม่"
          >
            <Crop className="w-3 h-3" />
            <span>ครอปก่อนอัปโหลด</span>
          </button>
          <span className="text-xs text-slate-500 tabular-nums">
            {images.length}/{maxFiles} รูป
          </span>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple={maxFiles > 1}
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleProcessFiles(e.target.files);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) handleProcessFiles(e.target.files);
          e.target.value = '';
        }}
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {allowCamera && (
          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            className="flex items-center justify-center gap-2 p-3 bg-gradient-to-r from-purple-600 to-indigo-600 text-white rounded-xl shadow-sm hover:from-purple-700 hover:to-indigo-700 active:scale-[0.98] transition font-medium text-xs sm:text-sm"
          >
            <Camera className="w-4 h-4" />
            <span>ถ่ายรูปด้วยกล้องมือถือ</span>
          </button>
        )}

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            if (e.dataTransfer.files) handleProcessFiles(e.dataTransfer.files);
          }}
          onClick={() => fileInputRef.current?.click()}
          className={`flex items-center justify-center gap-2 p-3 border-2 border-dashed rounded-xl cursor-pointer text-xs sm:text-sm font-medium transition ${
            isDragging
              ? 'border-purple-500 bg-purple-50 text-purple-700'
              : 'border-slate-300 hover:border-purple-400 bg-slate-50 hover:bg-slate-100 text-slate-700'
          } ${!allowCamera ? 'sm:col-span-2' : ''}`}
        >
          <UploadCloud className="w-4 h-4 text-slate-500" />
          <span>เลือกรูปจากคลังภาพ (Photo Library)</span>
        </div>
      </div>

      {uploadingFiles.length > 0 && (
        <div className="space-y-2 mt-2">
          {uploadingFiles.map((item) => (
            <div
              key={item.id}
              className="p-3 bg-white border border-slate-200 rounded-xl shadow-sm text-xs space-y-1.5"
            >
              <div className="flex items-center justify-between font-medium">
                <span className="truncate max-w-[200px] text-slate-800">
                  {item.originalName}
                </span>
                <span className="flex items-center gap-1">
                  {item.status === 'compressing' && (
                    <span className="text-amber-600 flex items-center gap-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      กำลังปรับขนาด (Max 1200px)...
                    </span>
                  )}
                  {item.status === 'uploading' && (
                    <span className="text-blue-600 flex items-center gap-1">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      กำลังอัปโหลด ({folder})...
                    </span>
                  )}
                  {item.status === 'done' && (
                    <span className="text-emerald-600 flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> อัปโหลดสำเร็จ
                    </span>
                  )}
                  {item.status === 'error' && (
                    <span className="text-rose-600 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5" /> {item.errorMessage || 'ล้มเหลว'}
                    </span>
                  )}
                </span>
              </div>

              {item.compressedSize !== undefined && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 bg-slate-50 px-2 py-1 rounded tabular-nums">
                  <span>เดิม: {formatFileSize(item.originalSize)}</span>
                  <span>→</span>
                  <span className="font-semibold text-purple-700">
                    {item.formatLabel || 'WebP'}: {formatFileSize(item.compressedSize)}
                  </span>
                  {item.usedOriginal ? (
                    <span className="text-slate-600 font-medium">
                      (คงไฟล์เดิมเพราะเล็กกว่า)
                    </span>
                  ) : (
                    <span className="text-emerald-600 font-medium">
                      (ลดลง {item.reductionPercentage}%)
                    </span>
                  )}
                </div>
              )}

              <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                <div
                  className={`h-full transition-all duration-300 ${
                    item.status === 'error'
                      ? 'bg-rose-500'
                      : item.status === 'done'
                      ? 'bg-emerald-500'
                      : 'bg-purple-600'
                  }`}
                  style={{ width: `${item.progress}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {images.length > 0 && (
        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 gap-2.5 pt-2">
          {images.map((url, idx) => (
            <div
              key={`${url}-${idx}`}
              className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 group bg-slate-100 shadow-sm"
            >
              <img
                src={url}
                alt={`รูปหินลำดับที่ ${idx + 1}`}
                className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
              />
              {idx === 0 && (
                <span className="absolute top-1 left-1 bg-purple-700/90 text-white text-[9px] font-bold px-1.5 py-0.5 rounded shadow">
                  รูปหลัก
                </span>
              )}
              <div className="absolute top-1 right-1 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setEditingIndex(idx)}
                  className="p-1.5 bg-slate-900/75 hover:bg-purple-600 text-white rounded-full transition shadow"
                  title="ครอป / ปรับแต่งรูปนี้"
                  aria-label={`ครอปหรือปรับแต่งรูปที่ ${idx + 1}`}
                >
                  <Crop className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => removeImage(idx)}
                  className="p-1.5 bg-slate-900/75 hover:bg-rose-600 text-white rounded-full transition shadow"
                  title="ลบรูปนี้"
                  aria-label={`ลบรูปที่ ${idx + 1}`}
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <ImageCropModal
        source={activeCropSource}
        onClose={handleCropClose}
        onConfirm={handleCropConfirm}
        confirmLabel={
          editingIndex !== null ? 'บันทึกและอัปโหลดทับ' : 'ใช้รูปนี้และอัปโหลด'
        }
      />
    </div>
  );
}
