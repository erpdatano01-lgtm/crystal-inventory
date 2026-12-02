'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import ManualCaliperCanvas, { computeLineMm } from '@/components/measure/ManualCaliperCanvas';
import ArucoPrintSheetModal from '@/components/measure/ArucoPrintSheetModal';
import CameraCaptureModal from '@/components/measure/CameraCaptureModal';
import RealtimeCameraScanner from '@/components/measure/RealtimeCameraScanner';
import LiveRemoteReceiver from '@/components/measure/LiveRemoteReceiver';
import { downloadArucoPngClient } from '@/lib/arucoMarker';
import { dataUrlToFileSync, shareImageFileOrDownload } from '@/lib/shareImage';
import { DEFAULT_MEASURE_ROOM } from '@/lib/measureWebRtc';
import {
  ArucoDictionary,
  CvHealthStatus,
  ManualLine,
  MeasureResponse,
  SegmentationMode,
  StoneMeasurement,
} from '@/types/measurement';
import {
  Camera,
  Upload,
  Ruler,
  Printer,
  Copy,
  Check,
  RefreshCw,
  Crosshair,
  Sliders,
  AlertTriangle,
  CheckCircle2,
  Sparkles,
  Image as ImageIcon,
  Download,
  ScanLine,
  Share2,
  Radio,
} from 'lucide-react';

type ViewTab = 'auto' | 'manual' | 'original';

function buildManualLinesFromMeasurement(
  m: StoneMeasurement | undefined,
  rectW: number,
  rectH: number
): ManualLine[] {
  if (m && m.major_axis_px?.length === 2 && m.minor_axis_px?.length === 2) {
    return [
      {
        id: 'manual-length',
        label: 'ความยาว (L)',
        color: '#059669',
        a: { x: m.major_axis_px[0][0], y: m.major_axis_px[0][1] },
        b: { x: m.major_axis_px[1][0], y: m.major_axis_px[1][1] },
      },
      {
        id: 'manual-width',
        label: 'ความกว้าง (W)',
        color: '#d97706',
        a: { x: m.minor_axis_px[0][0], y: m.minor_axis_px[0][1] },
        b: { x: m.minor_axis_px[1][0], y: m.minor_axis_px[1][1] },
      },
    ];
  }

  // Fallback centered A-B lines when stone is transparent / not auto-detected
  const cx = rectW * 0.55;
  const cy = rectH * 0.5;
  const spanL = Math.min(rectW, rectH) * 0.22;
  const spanW = Math.min(rectW, rectH) * 0.14;
  return [
    {
      id: 'manual-length',
      label: 'ความยาว (L)',
      color: '#059669',
      a: { x: cx - spanL, y: cy },
      b: { x: cx + spanL, y: cy },
    },
    {
      id: 'manual-width',
      label: 'ความกว้าง (W)',
      color: '#d97706',
      a: { x: cx, y: cy - spanW },
      b: { x: cx, y: cy + spanW },
    },
  ];
}

export default function StoneMeasurePage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autoImgRef = useRef<HTMLImageElement | null>(null);

  // CV Engine health
  const [health, setHealth] = useState<CvHealthStatus>({ online: false });
  const [checkingHealth, setCheckingHealth] = useState(true);

  // Calibration & segmentation parameters (persisted in localStorage)
  const [markerSizeMm, setMarkerSizeMm] = useState<number>(30);
  const [elevationMm, setElevationMm] = useState<number>(0);
  const [dictionary, setDictionary] = useState<ArucoDictionary>('AUTO');
  const [segMode, setSegMode] = useState<SegmentationMode>('auto_grabcut');
  const [sensitivity, setSensitivity] = useState<number>(0.5);
  const [caliperTrueMm, setCaliperTrueMm] = useState<string>('');
  const [prefsLoaded, setPrefsLoaded] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('crystal_measure_prefs_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.markerSizeMm === 'number' && parsed.markerSizeMm >= 5) {
          setMarkerSizeMm(parsed.markerSizeMm);
        }
        if (typeof parsed.elevationMm === 'number' && parsed.elevationMm >= 0) {
          setElevationMm(parsed.elevationMm);
        }
      }
    } catch {
      // ignore
    } finally {
      setPrefsLoaded(true);
    }
  }, []);

  useEffect(() => {
    if (!prefsLoaded) return;
    try {
      localStorage.setItem(
        'crystal_measure_prefs_v1',
        JSON.stringify({ markerSizeMm, elevationMm })
      );
    } catch {
      // ignore
    }
  }, [markerSizeMm, elevationMm, prefsLoaded]);

  // Current image & CV result state
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [sourcePreviewUrl, setSourcePreviewUrl] = useState<string | null>(null);
  const [measuring, setMeasuring] = useState(false);
  const [result, setResult] = useState<MeasureResponse | null>(null);
  const [selectedStoneIdx, setSelectedStoneIdx] = useState<number>(0);

  // Interactive workspace state
  const [activeTab, setActiveTab] = useState<ViewTab>('auto');
  const [pickStoneMode, setPickStoneMode] = useState(false);
  const [pickingPoint, setPickingPoint] = useState(false);
  const [pointError, setPointError] = useState<string | null>(null);
  const [manualLines, setManualLines] = useState<ManualLine[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);

  // Modals & Live WebRTC Video Sync
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [showCameraModal, setShowCameraModal] = useState(false);
  const [showRealtimeScanner, setShowRealtimeScanner] = useState(false);
  const [autoBroadcastToMac, setAutoBroadcastToMac] = useState(false);
  const [receivingRemote, setReceivingRemote] = useState(false);
  const [devPreviewOpen, setDevPreviewOpen] = useState(false);

  const checkHealth = useCallback(async () => {
    setCheckingHealth(true);
    try {
      const res = await fetch('/api/measure', { cache: 'no-store' });
      const data = await res.json();
      setHealth(data);
    } catch {
      setHealth({ online: false });
    } finally {
      setCheckingHealth(false);
    }
  }, []);

  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  // Clean up object URL on unmount / change
  useEffect(() => {
    return () => {
      if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
    };
  }, [sourcePreviewUrl]);

  const runMeasurement = useCallback(
    async (
      file: File,
      opts?: {
        markerSize?: number;
        dict?: ArucoDictionary;
        mode?: SegmentationMode;
        sens?: number;
      }
    ) => {
      setMeasuring(true);
      setPointError(null);
      setPickStoneMode(false);

      const mSize = opts?.markerSize ?? markerSizeMm;
      const dict = opts?.dict ?? dictionary;
      const mode = opts?.mode ?? segMode;
      const sens = opts?.sens ?? sensitivity;

      try {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('marker_size_mm', String(mSize));
        fd.append('dictionary', dict);
        fd.append('segmentation_mode', mode);
        fd.append('sensitivity', String(sens));
        fd.append('elevation_mm', String(elevationMm));

        const res = await fetch('/api/measure', {
          method: 'POST',
          body: fd,
        });
        const data: MeasureResponse = await res.json();
        setResult(data);
        setSelectedStoneIdx(0);

        if (data.calibrated && data.calibration) {
          const firstStone = data.measurements?.[0];
          setManualLines(
            buildManualLinesFromMeasurement(
              firstStone,
              data.calibration.rectified_width,
              data.calibration.rectified_height
            )
          );
          // If calibrated but no stone auto-segmented (e.g. clear quartz), jump straight to Manual A-B
          if (!firstStone) {
            setActiveTab('manual');
          } else {
            setActiveTab('auto');
          }
        }
      } catch (err) {
        setResult({
          calibrated: false,
          error:
            err instanceof Error
              ? err.message
              : 'เกิดข้อผิดพลาดระหว่างวิเคราะห์ภาพ กรุณาลองใหม่อีกครั้ง',
        });
      } finally {
        setMeasuring(false);
      }
    },
    [markerSizeMm, dictionary, segMode, sensitivity, elevationMm]
  );

  const handleSelectFile = useCallback(
    (file: File) => {
      if (sourcePreviewUrl) URL.revokeObjectURL(sourcePreviewUrl);
      const url = URL.createObjectURL(file);
      setSourcePreviewUrl(url);
      setSourceFile(file);
      runMeasurement(file);
    },
    [sourcePreviewUrl, runMeasurement]
  );

  const handleLoadDemoSample = async () => {
    setMeasuring(true);
    setPointError(null);
    try {
      const demoDict = dictionary === 'DICT_5X5_50' ? 'DICT_5X5_50' : 'DICT_4X4_50';
      const res = await fetch(
        `/api/measure/demo?marker_size_mm=${markerSizeMm}&dictionary=${demoDict}`,
        { cache: 'no-store' }
      );
      if (!res.ok) {
        throw new Error('ไม่สามารถโหลดภาพตัวอย่างได้ กรุณาตรวจสอบสถานะ CV Engine');
      }
      const blob = await res.blob();
      const demoFile = new File([blob], `demo-amethyst-${markerSizeMm}mm.jpg`, {
        type: 'image/jpeg',
      });
      handleSelectFile(demoFile);
    } catch (err) {
      setMeasuring(false);
      setResult({
        calibrated: false,
        error: err instanceof Error ? err.message : 'ไม่สามารถโหลดภาพตัวอย่างได้',
      });
    }
  };

  const handleAutoImageClick = async (e: React.MouseEvent<HTMLImageElement>) => {
    if (!pickStoneMode || !result?.session_id || !result.calibration || pickingPoint) return;
    const img = autoImgRef.current;
    if (!img) return;
    const rect = img.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / Math.max(rect.width, 1)) * result.calibration.rectified_width;
    const y = ((e.clientY - rect.top) / Math.max(rect.height, 1)) * result.calibration.rectified_height;

    setPickingPoint(true);
    setPointError(null);
    try {
      const fd = new FormData();
      fd.append('session_id', result.session_id);
      fd.append('x', String(x));
      fd.append('y', String(y));

      const res = await fetch('/api/measure/segment-point', {
        method: 'POST',
        body: fd,
      });
      const data = await res.json();
      if (!data.found || !data.measurement) {
        setPointError(data.error || 'ไม่พบขอบหินบริเวณจุดที่แตะ');
      } else {
        setResult((prev) => {
          if (!prev || !prev.images) return prev;
          return {
            ...prev,
            measurements: [data.measurement],
            images: {
              ...prev.images,
              rectified_annotated: data.rectified_annotated,
            },
          };
        });
        setSelectedStoneIdx(0);
        setManualLines(
          buildManualLinesFromMeasurement(
            data.measurement,
            result.calibration.rectified_width,
            result.calibration.rectified_height
          )
        );
        setPickStoneMode(false);
      }
    } catch {
      setPointError('เกิดข้อผิดพลาดในการแยกขอบหินจากจุดที่เลือก');
    } finally {
      setPickingPoint(false);
    }
  };

  const handleCopyText = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const activeStone: StoneMeasurement | undefined = result?.measurements?.[selectedStoneIdx];
  const calib = result?.calibration;

  // Derived manual summary (longest & second-longest or first 2 lines)
  const manualValuesMm = calib
    ? manualLines.map((l) => ({
        id: l.id,
        label: l.label,
        mm: computeLineMm(l, calib.px_per_mm),
        cm: computeLineMm(l, calib.px_per_mm) / 10,
      }))
    : [];

  const manualFormattedCm =
    manualValuesMm.length >= 2
      ? `${manualValuesMm[0].cm.toFixed(2)} x ${manualValuesMm[1].cm.toFixed(2)} cm`
      : manualValuesMm.length === 1
      ? `${manualValuesMm[0].cm.toFixed(2)} cm`
      : '';

  const printModalDict: 'DICT_4X4_50' | 'DICT_5X5_50' =
    dictionary === 'DICT_5X5_50' ? 'DICT_5X5_50' : 'DICT_4X4_50';

  return (
    <div className="min-h-screen bg-[#fafafa] text-zinc-900">
      <Navbar />

      <main className="md:pl-64 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-0 pb-24 md:pb-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 space-y-5">
          {/* Page Header */}
          <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-zinc-200">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-zinc-900">
                  วัดขนาดหินด้วยกล้อง
                </h1>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                  <span>ยังไม่พร้อมใช้งานจริง (Prototype)</span>
                </span>
                <button
                  type="button"
                  onClick={checkHealth}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition ${
                    checkingHealth
                      ? 'bg-zinc-100 text-zinc-500 border-zinc-200'
                      : health.online
                      ? 'bg-purple-50 text-purple-700 border-purple-200'
                      : 'bg-zinc-100 text-zinc-600 border-zinc-200 hover:bg-zinc-200/70'
                  }`}
                  title="คลิกเพื่อตรวจสอบสถานะ Python CV Engine (สำหรับภาพนิ่งความละเอียดสูง)"
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      checkingHealth
                        ? 'bg-zinc-400'
                        : health.online
                        ? 'bg-purple-600'
                        : 'bg-zinc-400'
                    }`}
                  />
                  <span>
                    {checkingHealth
                      ? 'ตรวจ Python CV...'
                      : health.online
                      ? `Python CV Pro (OpenCV ${health.opencv_version || ''})`
                      : 'โหมดบนอุปกรณ์ (On-Device)'}
                  </span>
                </button>
              </div>
              <p className="text-sm text-zinc-500 mt-1">
                สแกนกล้องสด iPhone วัดขนาดพร้อมเส้น AR แบบเรียลไทม์ หรืออัปโหลดภาพความละเอียดสูงเพื่อดัด Top-Down และลากปรับจุด A–B
              </p>
            </div>

            {devPreviewOpen && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setReceivingRemote((v) => !v)}
                  className={`inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-medium transition ${
                    receivingRemote
                      ? 'bg-emerald-600 text-white border-emerald-600 hover:bg-emerald-700'
                      : 'bg-white text-zinc-800 border-zinc-300 hover:bg-zinc-100'
                  }`}
                >
                  <Radio className={`w-4 h-4 ${receivingRemote ? 'animate-pulse' : 'text-emerald-600'}`} />
                  <span>{receivingRemote ? 'กำลังรับสัญญาณกล้องสด...' : 'รับสัญญาณกล้องสด'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPrintModal(true)}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-white text-zinc-800 border border-zinc-300 hover:bg-zinc-100 text-xs sm:text-sm font-medium transition"
                >
                  <Printer className="w-4 h-4 text-zinc-600" />
                  <span>พิมพ์แผ่น ArUco</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAutoBroadcastToMac(false);
                    setShowRealtimeScanner(true);
                  }}
                  className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 text-xs sm:text-sm font-medium transition"
                >
                  <ScanLine className="w-4 h-4" />
                  <span>สแกนกล้องสด</span>
                </button>
              </div>
            )}
          </header>

          {!devPreviewOpen ? (
            <section className="bg-white border border-zinc-200 rounded-2xl p-6 sm:p-10 max-w-2xl mx-auto text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h2 className="text-lg sm:text-xl font-semibold text-zinc-900">
                  ระบบวัดขนาดหินด้วยกล้อง ยังไม่พร้อมใช้งาน
                </h2>
                <p className="text-sm text-zinc-600 leading-relaxed">
                  การลงขนาดสินค้าเพื่อขายต้องใช้ตัวเลขที่แม่นยำชัดเจน แต่การวัดด้วยกล้องเดี่ยว (ArUco Monocular Vision) ยังมีความคลาดเคลื่อนจากความสูง/ความหนาของหิน 3 มิติ (เช่น ทรง Tower, ลูกแก้ว) และสเกลการพิมพ์
                </p>
                <p className="text-xs text-zinc-500">
                  กรุณาใช้เวอร์เนียคาลิเปอร์หรือไม้บรรทัดวัดจริงก่อนบันทึกขนาดลงคลังสินค้า
                </p>
              </div>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <Link
                  href="/products"
                  className="inline-flex items-center justify-center min-h-[42px] px-5 py-2 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 text-sm font-medium transition"
                >
                  กลับไปคลังหิน &amp; คริสตัล
                </Link>
                <button
                  type="button"
                  onClick={() => setDevPreviewOpen(true)}
                  className="inline-flex items-center justify-center min-h-[42px] px-4 py-2 rounded-xl bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-50 text-xs font-medium transition"
                >
                  เปิดหน้าทดลอง (สำหรับทดสอบระบบเท่านั้น)
                </button>
              </div>
            </section>
          ) : (
            <>
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    <strong>โหมดทดลองพัฒนา (Prototype):</strong> ยังไม่แนะนำให้ใช้ค่าจากกล้องลงขายจริง กรุณาตรวจซ้ำด้วยเวอร์เนียทุกครั้ง
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setDevPreviewOpen(false)}
                  className="text-amber-900 font-medium underline shrink-0"
                >
                  ซ่อนหน้าทดลอง
                </button>
              </div>

          {/* Hidden native high-res file input (no compression for iPhone 15 sharpness) */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,.heic,.heif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleSelectFile(file);
              e.target.value = '';
            }}
          />

          {/* Main 2-Column Precision Bench */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* LEFT COLUMN (8/12): Interactive Measurement Stage */}
            <section className="lg:col-span-8 bg-white border border-zinc-200 rounded-2xl overflow-hidden">
              {/* Stage Top Controls (when a photo is loaded and not receiving live remote video) */}
              {sourceFile && !receivingRemote && (
                <div className="px-4 py-3 border-b border-zinc-200 bg-zinc-50/70 flex flex-wrap items-center justify-between gap-2">
                  {/* View Mode Switcher */}
                  <div
                    role="tablist"
                    aria-label="มุมมองภาพผลการวัด"
                    className="inline-flex items-center p-1 rounded-xl bg-zinc-200/70 gap-1"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'auto'}
                      disabled={!result?.calibrated}
                      onClick={() => setActiveTab('auto')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        activeTab === 'auto'
                          ? 'bg-white text-zinc-900 shadow-sm'
                          : 'text-zinc-600 hover:text-zinc-900 disabled:opacity-40'
                      }`}
                    >
                      ผลวัดอัตโนมัติ
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'manual'}
                      disabled={!result?.calibrated}
                      onClick={() => setActiveTab('manual')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        activeTab === 'manual'
                          ? 'bg-white text-zinc-900 shadow-sm'
                          : 'text-zinc-600 hover:text-zinc-900 disabled:opacity-40'
                      }`}
                    >
                      ปรับมือ Manual A–B
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === 'original'}
                      onClick={() => setActiveTab('original')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        activeTab === 'original'
                          ? 'bg-white text-zinc-900 shadow-sm'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                    >
                      ภาพต้นฉบับ
                    </button>
                  </div>

                  {/* Stage Right Quick Actions */}
                  <div className="flex flex-wrap items-center gap-2">
                    {activeTab === 'auto' && result?.calibrated && (
                      <button
                        type="button"
                        onClick={() => {
                          setPickStoneMode((v) => !v);
                          setPointError(null);
                        }}
                        className={`inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
                          pickStoneMode
                            ? 'bg-purple-700 text-white border-purple-700'
                            : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                        }`}
                      >
                        <Crosshair className="w-3.5 h-3.5" />
                        <span>{pickStoneMode ? 'แตะลงบนตัวหิน...' : 'แตะเลือกก้อนหิน'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setShowRealtimeScanner(true)}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 transition"
                    >
                      <ScanLine className="w-3.5 h-3.5" />
                      <span>สแกนกล้องสด</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-100 transition"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>เปลี่ยนรูป</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Stage Body */}
              <div className="p-4 sm:p-5">
                {receivingRemote ? (
                  <LiveRemoteReceiver
                    roomId={DEFAULT_MEASURE_ROOM}
                    markerSizeMm={markerSizeMm}
                    dictionary={dictionary}
                    sensitivity={sensitivity}
                    elevationMm={elevationMm}
                    onStop={() => setReceivingRemote(false)}
                    onCaptureFrame={(file) => {
                      setReceivingRemote(false);
                      handleSelectFile(file);
                    }}
                  />
                ) : !sourceFile && !measuring ? (
                  /* Empty Workstation Dropzone */
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOver(true);
                    }}
                    onDragLeave={() => setDragOver(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDragOver(false);
                      const file = e.dataTransfer.files?.[0];
                      if (file) handleSelectFile(file);
                    }}
                    className={`rounded-xl border-2 border-dashed p-6 sm:p-10 text-center transition ${
                      dragOver
                        ? 'border-purple-600 bg-purple-50/50'
                        : 'border-zinc-300 bg-zinc-50/60'
                    }`}
                  >
                    <div className="w-12 h-12 rounded-2xl bg-zinc-900 text-white flex items-center justify-center mx-auto">
                      <ScanLine className="w-6 h-6" />
                    </div>
                    <h2 className="mt-4 text-base sm:text-lg font-semibold text-zinc-900">
                      เปิดกล้องสแกนวัดขนาดแบบ Real-Time หรืออัปโหลดรูปหิน
                    </h2>
                    <p className="mt-1.5 text-sm text-zinc-500 max-w-md mx-auto">
                      วางแผ่น ArUco Marker ({markerSizeMm} mm) แบนราบข้างก้อนหิน แล้วส่องกล้อง iPhone เพื่อดูเส้นวัดขนาดสดทันที หรืออัปโหลดภาพความละเอียดสูง (JPG/HEIC)
                    </p>

                    <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setAutoBroadcastToMac(false);
                          setShowRealtimeScanner(true);
                        }}
                        className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 text-sm font-medium transition"
                      >
                        <ScanLine className="w-4 h-4" />
                        <span>เปิดกล้องสแกนสด (Real-Time AR)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setAutoBroadcastToMac(true);
                          setShowRealtimeScanner(true);
                        }}
                        className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 text-sm font-medium transition"
                      >
                        <Radio className="w-4 h-4" />
                        <span>ส่งวิดีโอสดจากมือถือขึ้น Mac</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setReceivingRemote(true)}
                        className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 text-sm font-medium transition"
                      >
                        <Radio className="w-4 h-4" />
                        <span>รับสัญญาณกล้องสด (บน Mac)</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-white text-zinc-800 border border-zinc-300 hover:bg-zinc-100 text-sm font-medium transition"
                      >
                        <Upload className="w-4 h-4" />
                        <span>อัปโหลดรูป</span>
                      </button>

                      {health.online && (
                        <button
                          type="button"
                          onClick={handleLoadDemoSample}
                          className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2.5 rounded-xl bg-purple-50 text-purple-800 border border-purple-200 hover:bg-purple-100 text-sm font-medium transition"
                        >
                          <Sparkles className="w-4 h-4" />
                          <span>ทดสอบภาพตัวอย่าง</span>
                        </button>
                      )}
                    </div>

                    {/* Concise 3-step accuracy guide */}
                    <div className="mt-8 pt-6 border-t border-zinc-200 grid grid-cols-1 sm:grid-cols-3 gap-4 text-left max-w-2xl mx-auto">
                      <div>
                        <p className="text-xs font-semibold text-zinc-800">1. วาง ArUco แบนราบข้างหิน</p>
                        <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                          วางให้อยู่ระนาบเดียวกับฐานก้อนหิน มีขอบสีขาวรอบสี่เหลี่ยมดำชัดเจน
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-zinc-800">2. ถ่ายเอียงได้ ระบบดัดตรงให้</p>
                        <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                          ระบบคำนวณ Homography จาก 4 มุมของ ArUco เพื่อดัดเป็นภาพ Top-Down ก่อนวัดเสมอ
                        </p>
                      </div>
                      <div>
                        <p className="text-xs font-semibold text-zinc-800">3. หินใส/สะท้อนแสง ปรับมือได้</p>
                        <p className="text-xs text-zinc-500 mt-0.5 leading-relaxed">
                          สลับไปแท็บ Manual A–B เพื่อลากจุดวัดบนภาพที่ดัดตรงแล้วพร้อมแว่นขยาย 2.6x
                        </p>
                      </div>
                    </div>
                  </div>
                ) : measuring ? (
                  /* Structured Skeleton Loading State */
                  <div className="rounded-xl border border-zinc-200 bg-zinc-50 aspect-[4/3] flex flex-col items-center justify-center p-6 text-center space-y-3">
                    <div className="w-10 h-10 rounded-full border-2 border-zinc-300 border-t-zinc-900 animate-spin" />
                    <div>
                      <p className="text-sm font-semibold text-zinc-900">
                        กำลังตรวจจับ ArUco, ดัดมุม Homography และแยกขอบหิน...
                      </p>
                      <p className="text-xs text-zinc-500 mt-1">
                        ภาพความละเอียดสูงจาก iPhone 15 ใช้เวลาประมาณ 0.5 – 2 วินาที
                      </p>
                    </div>
                  </div>
                ) : (
                  /* Active Results Workspace */
                  <div className="space-y-3">
                    {/* Calibration Failure Alert */}
                    {result && !result.calibrated && (
                      <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-4 flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                        <div className="space-y-1.5 text-sm">
                          <p className="font-semibold text-rose-900">
                            ตรวจไม่พบ ArUco Marker สำหรับเทียบสเกล
                          </p>
                          <p className="text-xs text-rose-800 leading-relaxed">
                            {result.error}
                          </p>
                          <div className="pt-1 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => setShowPrintModal(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-xs font-medium text-rose-800 hover:bg-rose-100 transition"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>พิมพ์แผ่น ArUco Marker</span>
                            </button>
                            <button
                              type="button"
                              onClick={handleLoadDemoSample}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 text-xs font-medium text-white hover:bg-zinc-800 transition"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                              <span>ลองภาพตัวอย่างที่มี ArUco</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Point selection feedback */}
                    {pointError && (
                      <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 flex items-center justify-between gap-2">
                        <span>{pointError}</span>
                        <button
                          type="button"
                          onClick={() => setActiveTab('manual')}
                          className="font-semibold underline shrink-0"
                        >
                          เปิดโหมด Manual A–B
                        </button>
                      </div>
                    )}

                    {/* TAB 1: AUTO RECTIFIED MEASUREMENT */}
                    {activeTab === 'auto' && result?.calibrated && result.images && (
                      <div className="space-y-2.5">
                        {pickStoneMode && (
                          <div className="rounded-xl bg-purple-50 border border-purple-200 px-3.5 py-2 text-xs text-purple-900 flex items-center justify-between">
                            <span>
                              แตะลงกลางก้อนหินที่ต้องการวัดบนภาพด้านล่าง เพื่อแยกขอบและวัดเฉพาะชิ้นนั้น
                            </span>
                            {pickingPoint && (
                              <span className="font-medium animate-pulse">กำลังแยกขอบ...</span>
                            )}
                          </div>
                        )}
                        <div className="relative rounded-xl overflow-hidden border border-zinc-200 bg-zinc-100">
                          <img
                            ref={autoImgRef}
                            src={result.images.rectified_annotated}
                            alt="ภาพดัดตรง Top-Down พร้อมผลวัดขนาดหิน"
                            onClick={handleAutoImageClick}
                            className={`w-full h-auto block ${
                              pickStoneMode ? 'cursor-crosshair' : 'cursor-default'
                            }`}
                          />
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                          <span>
                            เส้นเขียว = ความยาว (Major Axis) · เส้นส้ม = ความกว้าง (Minor Axis) · คำนวณด้วย cv2.minAreaRect บนระนาบ Top-Down
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('manual')}
                            className="text-purple-700 hover:text-purple-900 font-medium underline"
                          >
                            ขอบคลาดเคลื่อน? ลากปรับจุด A–B เอง
                          </button>
                        </div>
                      </div>
                    )}

                    {/* TAB 2: MANUAL ADJUST A-B ON RECTIFIED TOP-DOWN IMAGE */}
                    {activeTab === 'manual' && result?.calibrated && result.images && calib && (
                      <ManualCaliperCanvas
                        imageSrc={result.images.rectified_clean}
                        imageWidth={calib.rectified_width}
                        imageHeight={calib.rectified_height}
                        pxPerMm={calib.px_per_mm}
                        lines={manualLines}
                        onChangeLines={setManualLines}
                        onResetFromAuto={() =>
                          setManualLines(
                            buildManualLinesFromMeasurement(
                              activeStone,
                              calib.rectified_width,
                              calib.rectified_height
                            )
                          )
                        }
                      />
                    )}

                    {/* TAB 3: ORIGINAL IMAGE (with detected ArUco quad) */}
                    {(activeTab === 'original' || (result && !result.calibrated)) && (
                      <div className="space-y-2">
                        <div className="rounded-xl overflow-hidden border border-zinc-200 bg-zinc-100">
                          <img
                            src={result?.images?.original_detected || sourcePreviewUrl || ''}
                            alt="ภาพต้นฉบับก่อนดัดมุมมอง"
                            className="w-full h-auto block"
                          />
                        </div>
                        <p className="text-xs text-zinc-500">
                          {result?.calibrated
                            ? `กรอบสีเขียวแสดง 4 มุมของ ArUco (${calib?.dictionary} #${calib?.marker_id}) ก่อนคำนวณ Homography แก้ความเอียงประมาณ ${calib?.estimated_tilt_deg}°`
                            : 'ภาพต้นฉบับที่อัปโหลด (ยังไม่พบ ArUco Marker)'}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* RIGHT COLUMN (4/12): Readout Telemetry + Settings */}
            <aside className="lg:col-span-4 space-y-4">
              {/* 1. Measurement Readout Panel */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                    <Ruler className="w-4 h-4 text-purple-700" />
                    <span>
                      {activeTab === 'manual' ? 'ผลวัดโหมดปรับมือ (A–B)' : 'ผลการวัดขนาดหิน'}
                    </span>
                  </h2>
                  {calib && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Calibrated</span>
                    </span>
                  )}
                </div>

                {!result?.calibrated ? (
                  <p className="text-xs text-zinc-500 leading-relaxed">
                    เมื่ออัปโหลดภาพที่มี ArUco Marker ระบบจะดัดภาพให้ตรงระนาบ Top-Down และแสดงความยาว × ความกว้างเป็น mm และ cm ที่นี่
                  </p>
                ) : activeTab === 'manual' ? (
                  /* Manual Readout */
                  <div className="space-y-3">
                    {manualValuesMm.length === 0 ? (
                      <p className="text-xs text-zinc-500">
                        กด &ldquo;เพิ่มเส้นวัด&rdquo; หรือ &ldquo;แตะวางจุด A–B&rdquo; บนภาพเพื่อวัดระยะ
                      </p>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5">
                        {manualValuesMm.slice(0, 2).map((item, idx) => (
                          <div
                            key={item.id}
                            className="rounded-xl border border-zinc-200 bg-zinc-50 p-3"
                          >
                            <div className="text-[11px] text-zinc-500 font-medium truncate">
                              {item.label}
                            </div>
                            <div className="mt-1 text-xl font-semibold font-mono tabular-nums text-zinc-900">
                              {item.mm.toFixed(1)}
                              <span className="text-xs font-normal text-zinc-500 ml-1">mm</span>
                            </div>
                            <div className="text-xs font-mono tabular-nums text-purple-700 font-medium">
                              {item.cm.toFixed(2)} cm
                            </div>
                            {idx === 0 && manualValuesMm.length === 1 && (
                              <div className="text-[10px] text-zinc-400 mt-0.5">เส้นเดี่ยว A–B</div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {manualFormattedCm && (
                      <button
                        type="button"
                        onClick={() => handleCopyText(manualFormattedCm, 'manual')}
                        className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-medium transition"
                      >
                        {copiedKey === 'manual' ? (
                          <>
                            <Check className="w-4 h-4 text-emerald-400" />
                            <span>คัดลอกแล้ว: {manualFormattedCm}</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4" />
                            <span>คัดลอกค่า ({manualFormattedCm})</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                ) : activeStone ? (
                  /* Auto Detected Stone Readout */
                  <div className="space-y-3.5">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                        <div className="text-[11px] text-zinc-500 font-medium">ความยาว (Length)</div>
                        <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-zinc-900">
                          {activeStone.length_mm.toFixed(1)}
                          <span className="text-xs font-normal text-zinc-500 ml-1">mm</span>
                        </div>
                        <div className="text-xs font-mono tabular-nums text-emerald-700 font-semibold">
                          {activeStone.length_cm.toFixed(2)} cm
                        </div>
                      </div>

                      <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3">
                        <div className="text-[11px] text-zinc-500 font-medium">ความกว้าง (Width)</div>
                        <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-zinc-900">
                          {activeStone.width_mm.toFixed(1)}
                          <span className="text-xs font-normal text-zinc-500 ml-1">mm</span>
                        </div>
                        <div className="text-xs font-mono tabular-nums text-amber-700 font-semibold">
                          {activeStone.width_cm.toFixed(2)} cm
                        </div>
                      </div>
                    </div>

                    {/* Copy Ready-for-Crystal Dimension String + AirDrop/Share Result Image */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => handleCopyText(activeStone.formatted_cm, 'auto')}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-medium transition"
                      >
                        {copiedKey === 'auto' ? (
                          <>
                            <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                            <span className="truncate">คัดลอกแล้ว</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-4 h-4 shrink-0" />
                            <span className="truncate">คัดลอก cm</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={!result?.images?.rectified_annotated}
                        onClick={() => {
                          const dataUrl = result?.images?.rectified_annotated;
                          if (!dataUrl) return;
                          const file = dataUrlToFileSync(
                            dataUrl,
                            `crystal-measured-${Date.now()}.jpg`
                          );
                          shareImageFileOrDownload(file, {
                            title: 'ผลวัดขนาดหิน Vivida Crystal',
                            text: `ขนาดหิน: ${activeStone.formatted_mm} (${activeStone.formatted_cm})`,
                          });
                        }}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-white text-zinc-800 border border-zinc-300 hover:bg-zinc-100 disabled:opacity-40 text-xs font-medium transition"
                      >
                        <Share2 className="w-4 h-4 shrink-0" />
                        <span className="truncate">แชร์ / AirDrop</span>
                      </button>
                    </div>

                    {/* Multiple detected stones selector */}
                    {result.measurements && result.measurements.length > 1 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[11px] font-medium text-zinc-500">
                          พบวัตถุทั้งหมด {result.measurements.length} ชิ้น (คลิกเพื่อเลือก):
                        </div>
                        <div className="space-y-1">
                          {result.measurements.map((m, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setSelectedStoneIdx(idx);
                                if (calib) {
                                  setManualLines(
                                    buildManualLinesFromMeasurement(
                                      m,
                                      calib.rectified_width,
                                      calib.rectified_height
                                    )
                                  );
                                }
                              }}
                              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs border transition ${
                                selectedStoneIdx === idx
                                  ? 'bg-purple-50 border-purple-300 text-purple-900 font-medium'
                                  : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                              }`}
                            >
                              <span>ชิ้นที่ #{idx + 1}</span>
                              <span className="font-mono tabular-nums">
                                {m.length_mm.toFixed(1)} × {m.width_mm.toFixed(1)} mm
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Extra geometry meta */}
                    <div className="flex items-center justify-between text-[11px] text-zinc-500 pt-1 border-t border-zinc-100">
                      <span>พื้นที่หน้าตัดโดยประมาณ</span>
                      <span className="font-mono tabular-nums text-zinc-700">
                        {activeStone.area_cm2.toFixed(2)} cm² · โหมด {activeStone.method_used}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 space-y-2">
                    <p className="font-medium">
                      ดัดภาพ Top-Down สำเร็จ แต่แยกขอบหินอัตโนมัติไม่พบ (อาจเป็นหินใสหรือสีกลืนพื้นหลัง)
                    </p>
                    <button
                      type="button"
                      onClick={() => setActiveTab('manual')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-medium"
                    >
                      ใช้โหมด Manual A–B ลากวัดเอง
                    </button>
                  </div>
                )}

                {/* Calibration Telemetry Grid */}
                {calib && (
                  <div className="pt-3 border-t border-zinc-200 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                    <div>
                      <span className="text-zinc-400 block">ArUco Marker</span>
                      <span className="font-mono tabular-nums text-zinc-800 font-medium">
                        {calib.dictionary.replace('DICT_', '')} #{calib.marker_id} ({calib.marker_size_mm} mm)
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400 block">สเกลภาพดัดตรง</span>
                      <span className="font-mono tabular-nums text-zinc-800 font-medium">
                        {calib.px_per_mm.toFixed(2)} px/mm
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400 block">แก้ความเอียงกล้อง</span>
                      <span className="font-mono tabular-nums text-zinc-800 font-medium">
                        ~{calib.estimated_tilt_deg.toFixed(1)}°
                      </span>
                    </div>
                    <div>
                      <span className="text-zinc-400 block">เวลาประมวลผล</span>
                      <span className="font-mono tabular-nums text-zinc-800 font-medium">
                        {result?.processing_ms?.toFixed(0)} ms
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Calibration & Segmentation Controls */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <h2 className="text-sm font-semibold text-zinc-900 flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-zinc-600" />
                  <span>ตั้งค่าสเกลและการจับขอบหิน</span>
                </h2>

                {/* ArUco Real Size Input */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="marker-size-mm"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    ขนาดจริงของสี่เหลี่ยมดำ ArUco Marker (mm)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="marker-size-mm"
                      type="number"
                      min={5}
                      max={300}
                      step={0.1}
                      value={markerSizeMm}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!isNaN(v) && v >= 5) setMarkerSizeMm(Math.round(v * 10) / 10);
                      }}
                      className="w-24 h-10 px-3 rounded-xl border border-zinc-300 bg-white text-sm font-mono tabular-nums font-semibold text-zinc-900 focus:outline-none focus:ring-2 focus:ring-purple-600/25 focus:border-purple-600"
                    />
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {[27, 30, 40, 50].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setMarkerSizeMm(v)}
                          className={`min-h-[36px] px-2.5 rounded-lg text-xs font-mono tabular-nums border transition ${
                            Math.abs(markerSizeMm - v) < 0.15
                              ? 'bg-zinc-900 text-white border-zinc-900'
                              : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                          }`}
                        >
                          {v}mm
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    สำคัญ: เครื่องพิมพ์มักย่อแผ่น 30mm เหลือ ~27mm — ใช้เวอร์เนียวัดกรอบดำจริงก่อนกรอกเพื่อความแม่นยำสูงสุด
                  </p>
                </div>

                {/* 3D Stone Height / Thickness Parallax Compensation */}
                <div className="space-y-1.5 pt-2 border-t border-zinc-100">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="stone-elev" className="font-medium text-zinc-700">
                      ชดเชยความสูงสันหิน/ทรง Tower เหนือพื้น
                    </label>
                    <span className="font-mono tabular-nums font-semibold text-emerald-700">
                      +{elevationMm} mm
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[
                      { label: 'แบน 0', val: 0 },
                      { label: 'Palm 8', val: 8 },
                      { label: 'Tower 16', val: 16 },
                      { label: 'สูง 24', val: 24 },
                    ].map((p) => (
                      <button
                        key={p.val}
                        type="button"
                        onClick={() => setElevationMm(p.val)}
                        className={`min-h-[34px] px-2 rounded-lg text-[11px] font-medium border transition ${
                          elevationMm === p.val
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                  <input
                    id="stone-elev"
                    type="range"
                    min={0}
                    max={36}
                    step={1}
                    value={elevationMm}
                    onChange={(e) => setElevationMm(parseInt(e.target.value, 10))}
                    className="w-full accent-emerald-600"
                  />
                  <p className="text-[11px] text-zinc-400">
                    สำหรับหินแท่งสูง/Tower ขอบหินอยู่สูงกว่ากระดาษ ทำให้กล้องเห็นใหญ่กว่าจริง ~5–8% ปรับค่านี้เพื่อหักลบอัตโนมัติ
                  </p>
                </div>

                {/* One-Tap Caliper Reference Calibration */}
                {activeStone && (
                  <div className="space-y-1.5 pt-2 border-t border-zinc-100">
                    <div className="text-[11px] font-medium text-zinc-700">
                      ปรับเทียบสเกลจากเวอร์เนีย (ตอนนี้อ่านได้ {activeStone.length_mm.toFixed(1)} mm)
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        step={0.1}
                        placeholder="กรอกค่าจริง เช่น 87.5"
                        value={caliperTrueMm}
                        onChange={(e) => setCaliperTrueMm(e.target.value)}
                        className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-zinc-300 bg-white text-xs font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const actual = parseFloat(caliperTrueMm);
                          if (actual > 5 && activeStone.length_mm > 5) {
                            const nextSize =
                              Math.round(markerSizeMm * (actual / activeStone.length_mm) * 10) / 10;
                            const clamped = Math.max(5, Math.min(200, nextSize));
                            setMarkerSizeMm(clamped);
                            setCaliperTrueMm('');
                            if (sourceFile) {
                              runMeasurement(sourceFile, { markerSize: clamped });
                            }
                          }
                        }}
                        className="h-9 px-3 rounded-xl bg-zinc-900 text-white text-xs font-medium shrink-0 hover:bg-zinc-800 transition"
                      >
                        ปรับเทียบอัตโนมัติ
                      </button>
                    </div>
                  </div>
                )}

                {/* ArUco Dictionary */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="aruco-dict"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    ชุดรหัส ArUco Dictionary
                  </label>
                  <select
                    id="aruco-dict"
                    value={dictionary}
                    onChange={(e) => setDictionary(e.target.value as ArucoDictionary)}
                    className="w-full h-10 px-3 rounded-xl border border-zinc-300 bg-white text-xs sm:text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-purple-600/25 focus:border-purple-600"
                  >
                    <option value="AUTO">อัตโนมัติ (รองรับทั้ง 4x4_50 และ 5x5_50)</option>
                    <option value="DICT_4X4_50">DICT_4X4_50</option>
                    <option value="DICT_5X5_50">DICT_5X5_50</option>
                  </select>
                </div>

                {/* Segmentation Mode */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="seg-mode"
                    className="block text-xs font-medium text-zinc-700"
                  >
                    อัลกอริทึมแยกขอบหิน (Segmentation)
                  </label>
                  <select
                    id="seg-mode"
                    value={segMode}
                    onChange={(e) => setSegMode(e.target.value as SegmentationMode)}
                    className="w-full h-10 px-3 rounded-xl border border-zinc-300 bg-white text-xs sm:text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-purple-600/25 focus:border-purple-600"
                  >
                    <option value="auto_grabcut">
                      GrabCut + LAB Contrast (แม่นยำสูง แนะนำ)
                    </option>
                    <option value="adaptive_contour">
                      Adaptive Threshold + Contour (เบาและเร็ว)
                    </option>
                    <option value="sam">
                      SAM / MobileSAM{' '}
                      {health.sam_weights_installed ? '(พร้อมใช้งาน)' : '(Fallback ไป GrabCut)'}
                    </option>
                  </select>
                </div>

                {/* Edge Sensitivity Slider */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <label htmlFor="edge-sens" className="font-medium text-zinc-700">
                      ความไวการจับขอบหิน (หินสีอ่อน/โปร่งแสง)
                    </label>
                    <span className="font-mono tabular-nums text-zinc-600">
                      {Math.round(sensitivity * 100)}%
                    </span>
                  </div>
                  <input
                    id="edge-sens"
                    type="range"
                    min={0.15}
                    max={0.9}
                    step={0.05}
                    value={sensitivity}
                    onChange={(e) => setSensitivity(parseFloat(e.target.value))}
                    className="w-full accent-purple-700"
                  />
                </div>

                {/* Re-run measurement button when image is loaded */}
                {sourceFile && (
                  <button
                    type="button"
                    disabled={measuring}
                    onClick={() => runMeasurement(sourceFile)}
                    className="w-full min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-purple-700 text-white hover:bg-purple-800 disabled:opacity-50 text-xs sm:text-sm font-medium transition"
                  >
                    <RefreshCw className={`w-4 h-4 ${measuring ? 'animate-spin' : ''}`} />
                    <span>{measuring ? 'กำลังคำนวณใหม่...' : 'วิเคราะห์ภาพใหม่ด้วยค่านี้'}</span>
                  </button>
                )}
              </div>

              {/* 3. Printable Marker Quick Box */}
              <div className="bg-white border border-zinc-200 rounded-2xl p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-zinc-900">แผ่นเทียบสเกล ArUco Marker</p>
                  <p className="text-[11px] text-zinc-500 mt-0.5">
                    พิมพ์ขนาด {markerSizeMm} mm วางข้างหินก่อนถ่ายภาพ
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadArucoPngClient(printModalDict, 0, markerSizeMm, 300)}
                    className="w-10 h-10 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 flex items-center justify-center text-zinc-700 transition"
                    title="ดาวน์โหลด PNG 300 DPI"
                    aria-label="ดาวน์โหลด PNG 300 DPI"
                  >
                    <Download className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowPrintModal(true)}
                    className="min-h-[40px] px-3 rounded-xl border border-zinc-300 bg-white hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition"
                  >
                    ตั้งค่าพิมพ์
                  </button>
                </div>
              </div>
            </aside>
          </div>
            </>
          )}
        </div>
      </main>

      {/* Printable ArUco Marker Modal */}
      <ArucoPrintSheetModal
        isOpen={showPrintModal}
        onClose={() => setShowPrintModal(false)}
        defaultSizeMm={markerSizeMm}
        defaultDictionary={printModalDict}
      />

      {/* Live Camera Capture Modal (Still Photo Fallback) */}
      <CameraCaptureModal
        isOpen={showCameraModal}
        onClose={() => setShowCameraModal(false)}
        onCaptureFile={(file) => handleSelectFile(file)}
      />

      {/* Fullscreen iPhone Real-Time AR Camera Scanner + Live WebRTC Cast to Mac */}
      <RealtimeCameraScanner
        isOpen={showRealtimeScanner}
        onClose={() => {
          setShowRealtimeScanner(false);
          setAutoBroadcastToMac(false);
        }}
        markerSizeMm={markerSizeMm}
        onChangeMarkerSizeMm={setMarkerSizeMm}
        dictionary={dictionary}
        sensitivity={sensitivity}
        onChangeSensitivity={setSensitivity}
        elevationMm={elevationMm}
        onChangeElevationMm={setElevationMm}
        autoBroadcastToMac={autoBroadcastToMac}
        streamRoomId={DEFAULT_MEASURE_ROOM}
        onCaptureToWorkspace={health.online ? ({ file }) => handleSelectFile(file) : undefined}
      />
    </div>
  );
}
