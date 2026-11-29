'use client';

import React, { useState, useEffect } from 'react';
import {
  BarcodeLabelConfig,
  NiimbotPaperType,
  StickerBackgroundType,
} from '@/lib/barcodeGenerator';
import { NiimbotRfidInfo } from '@/lib/niimbotDirectPrint';
import { X, Ruler, Rows2, Check, Sparkles, Layers } from 'lucide-react';

interface NiimbotPaperSetupModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSkip: () => void;
  onConfirm: (patch: Partial<BarcodeLabelConfig>) => void;
  currentConfig: BarcodeLabelConfig;
  rfidInfo?: NiimbotRfidInfo | null;
}

const QUICK_SIZE_PRESETS: Array<{
  label: string;
  sub: string;
  widthCm: number;
  heightCm: number;
  splitSheet: boolean;
}> = [
  { label: '50 × 30 mm', sub: 'มาตรฐาน B21/B2 Pro', widthCm: 5.0, heightCm: 3.0, splitSheet: false },
  { label: '40 × 30 mm (แบ่ง 2 ดวง)', sub: 'ดวงละ 40×15 mm', widthCm: 4.0, heightCm: 3.0, splitSheet: true },
  { label: '40 × 30 mm (1 ดวง)', sub: 'เต็มแผ่น 40×30 mm', widthCm: 4.0, heightCm: 3.0, splitSheet: false },
  { label: '40 × 20 mm', sub: 'ทรงแคบ 40×20 mm', widthCm: 4.0, heightCm: 2.0, splitSheet: false },
  { label: '30 × 20 mm', sub: 'ขนาดเล็ก 30×20 mm', widthCm: 3.0, heightCm: 2.0, splitSheet: false },
  { label: '50 × 50 mm', sub: 'ทรงจัตุรัส', widthCm: 5.0, heightCm: 5.0, splitSheet: false },
];

export default function NiimbotPaperSetupModal({
  isOpen,
  onClose,
  onSkip,
  onConfirm,
  currentConfig,
  rfidInfo,
}: NiimbotPaperSetupModalProps) {
  const [widthCm, setWidthCm] = useState<number>(currentConfig.widthCm);
  const [heightCm, setHeightCm] = useState<number>(currentConfig.heightCm);
  const [widthInput, setWidthInput] = useState<string>(String(currentConfig.widthCm));
  const [heightInput, setHeightInput] = useState<string>(String(currentConfig.heightCm));
  const [splitSheet, setSplitSheet] = useState<boolean>(currentConfig.splitSheet);
  const [paperType, setPaperType] = useState<NiimbotPaperType>(currentConfig.paperType);
  const [paperBackground, setPaperBackground] = useState<StickerBackgroundType>(
    currentConfig.paperBackground || 'white'
  );

  useEffect(() => {
    if (!isOpen) return;
    setWidthCm(currentConfig.widthCm);
    setHeightCm(currentConfig.heightCm);
    setWidthInput(String(currentConfig.widthCm));
    setHeightInput(String(currentConfig.heightCm));
    setSplitSheet(currentConfig.splitSheet);
    setPaperType(
      rfidInfo?.paperType === 1 || rfidInfo?.paperType === 2 || rfidInfo?.paperType === 3
        ? (rfidInfo.paperType as NiimbotPaperType)
        : currentConfig.paperType
    );
    setPaperBackground(currentConfig.paperBackground || 'white');
  }, [isOpen, currentConfig, rfidInfo]);

  if (!isOpen) return null;

  const handleConfirm = () => {
    const parsedW = parseFloat(widthInput);
    const parsedH = parseFloat(heightInput);
    const finalW = Number.isFinite(parsedW)
      ? Math.min(5.0, Math.max(1.5, Math.round(parsedW * 10) / 10))
      : widthCm;
    const finalH = Number.isFinite(parsedH)
      ? Math.min(15.0, Math.max(1.0, Math.round(parsedH * 10) / 10))
      : heightCm;

    onConfirm({
      widthCm: finalW,
      heightCm: finalH,
      splitSheet,
      paperType,
      paperBackground,
    });
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full max-h-[92dvh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-slate-100 bg-gradient-to-r from-indigo-950 via-purple-950 to-slate-900 text-white">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-cyan-500/20 border border-cyan-400/30 shrink-0">
              <Ruler className="w-5 h-5 text-cyan-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold truncate">
                ตั้งค่าขนาด &amp; ประเภทกระดาษ NIIMBOT
              </h3>
              <p className="text-[11px] text-purple-200 truncate">
                {rfidInfo
                  ? `ไม่พบขนาดในแท็ก RFID (${rfidInfo.barcode || rfidInfo.uuid || 'ม้วนใหม่'}) — กรุณาเลือกขนาดม้วนที่ใช้`
                  : 'ไม่พบชิป RFID บนสติกเกอร์ม้วนนี้ — กรุณาระบุขนาดและประเภทกระดาษ'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 transition shrink-0"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Quick Size Presets */}
          <div className="space-y-2">
            <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-purple-600" />
              <span>เลือกขนาดสติกเกอร์ยอดนิยม</span>
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {QUICK_SIZE_PRESETS.map((p) => {
                const active =
                  Math.abs(widthCm - p.widthCm) < 0.01 &&
                  Math.abs(heightCm - p.heightCm) < 0.01 &&
                  splitSheet === p.splitSheet;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setWidthCm(p.widthCm);
                      setHeightCm(p.heightCm);
                      setWidthInput(String(p.widthCm));
                      setHeightInput(String(p.heightCm));
                      setSplitSheet(p.splitSheet);
                    }}
                    className={`p-2.5 rounded-xl border text-left transition active:scale-95 ${
                      active
                        ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-purple-400'
                    }`}
                  >
                    <div className="text-xs font-extrabold">{p.label}</div>
                    <div className={`text-[10px] mt-0.5 ${active ? 'text-purple-100' : 'text-slate-500'}`}>
                      {p.sub}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Dimensions */}
          <div className="grid grid-cols-2 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <label className="text-xs font-bold text-slate-700 block mb-1">
                ความกว้าง (ซม.) <span className="text-slate-400 font-normal">({Math.round(widthCm * 10)} มม.)</span>
              </label>
              <input
                type="number"
                step="0.1"
                min="1.5"
                max="5.0"
                value={widthInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setWidthInput(raw);
                  const val = parseFloat(raw);
                  if (Number.isFinite(val) && val >= 1.5 && val <= 5.0) {
                    setWidthCm(Math.round(val * 10) / 10);
                  }
                }}
                onBlur={() => {
                  const val = parseFloat(widthInput);
                  const clamped = Number.isFinite(val)
                    ? Math.min(5.0, Math.max(1.5, Math.round(val * 10) / 10))
                    : widthCm;
                  setWidthCm(clamped);
                  setWidthInput(String(clamped));
                }}
                className="w-full px-3 py-1.5 text-sm font-mono font-bold bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <label className="text-xs font-bold text-slate-700 block mb-1">
                ความยาวทั้งแผ่น (ซม.) <span className="text-slate-400 font-normal">({Math.round(heightCm * 10)} มม.)</span>
              </label>
              <input
                type="number"
                step="0.1"
                min="1.0"
                max="15.0"
                value={heightInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setHeightInput(raw);
                  const val = parseFloat(raw);
                  if (Number.isFinite(val) && val >= 1.0 && val <= 15.0) {
                    setHeightCm(Math.round(val * 10) / 10);
                  }
                }}
                onBlur={() => {
                  const val = parseFloat(heightInput);
                  const clamped = Number.isFinite(val)
                    ? Math.min(15.0, Math.max(1.0, Math.round(val * 10) / 10))
                    : heightCm;
                  setHeightCm(clamped);
                  setHeightInput(String(clamped));
                }}
                className="w-full px-3 py-1.5 text-sm font-mono font-bold bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>
          </div>

          {/* Split Sheet Option */}
          <button
            type="button"
            onClick={() => setSplitSheet(!splitSheet)}
            className={`w-full p-3 rounded-xl border flex items-center justify-between gap-2 text-left transition ${
              splitSheet ? 'bg-emerald-50 border-emerald-300' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <Rows2 className={`w-4 h-4 ${splitSheet ? 'text-emerald-600' : 'text-slate-400'}`} />
              <div>
                <div className="text-xs font-bold text-slate-800">โหมด 1 แผ่นแบ่ง 2 ดวง (บน/ล่าง)</div>
                <div className="text-[10px] text-slate-500">
                  สำหรับสติกเกอร์ผ่าครึ่ง เช่น 40×30 มม. (ดวงละ 40×15 มม.)
                </div>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                splitSheet ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'
              }`}
            >
              {splitSheet ? 'เปิดอยู่' : 'ปิด'}
            </span>
          </button>

          {/* Sticker Background: White vs Transparent */}
          <div className="space-y-2">
            <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-cyan-600" />
              <span>ลักษณะพื้นหลังสติกเกอร์</span>
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPaperBackground('white')}
                className={`p-3 rounded-xl border text-left transition ${
                  paperBackground === 'white'
                    ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                    : 'bg-white text-slate-800 border-slate-200 hover:border-slate-400'
                }`}
              >
                <div className="text-xs font-extrabold flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full bg-white border border-slate-300 inline-block" />
                  <span>พื้นหลังขาว</span>
                </div>
                <div className={`text-[10px] mt-1 ${paperBackground === 'white' ? 'text-slate-300' : 'text-slate-500'}`}>
                  สติกเกอร์กระดาษ/PP สีขาวทึบทั่วไป
                </div>
              </button>

              <button
                type="button"
                onClick={() => setPaperBackground('transparent')}
                className={`p-3 rounded-xl border text-left transition ${
                  paperBackground === 'transparent'
                    ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                    : 'bg-white text-slate-800 border-slate-200 hover:border-cyan-400'
                }`}
              >
                <div className="text-xs font-extrabold flex items-center gap-2">
                  <span className="w-3.5 h-3.5 rounded-full bg-gradient-to-br from-cyan-100 to-white border border-cyan-300 inline-block" />
                  <span>พื้นหลังใส</span>
                </div>
                <div className={`text-[10px] mt-1 ${paperBackground === 'transparent' ? 'text-cyan-100' : 'text-slate-500'}`}>
                  สติกเกอร์ใส/โปร่งแสง (พิมพ์หมึกดำ)
                </div>
              </button>
            </div>
          </div>

          {/* Paper Type (Gap / Black Mark / Continuous) */}
          <div className="space-y-2">
            <label className="text-xs font-extrabold text-slate-800 block">
              ประเภทกระดาษ / เซนเซอร์ (Paper Type)
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 1, label: 'Gap', desc: 'มีช่องว่างระหว่างดวง' },
                  { id: 2, label: 'Black Mark', desc: 'มีแถบดำด้านหลัง' },
                  { id: 3, label: 'Continuous', desc: 'กระดาษม้วนต่อเนื่อง' },
                ] as { id: NiimbotPaperType; label: string; desc: string }[]
              ).map((pt) => (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => setPaperType(pt.id)}
                  className={`p-2.5 rounded-xl border text-left transition ${
                    paperType === pt.id
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                      : 'bg-slate-50 text-slate-800 border-slate-200 hover:border-indigo-300'
                  }`}
                >
                  <div className="text-xs font-extrabold">{pt.label}</div>
                  <div className={`text-[10px] mt-0.5 ${paperType === pt.id ? 'text-indigo-100' : 'text-slate-500'}`}>
                    {pt.desc}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 py-3.5 border-t border-slate-100 bg-slate-50 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onSkip}
            className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-100 text-xs font-bold transition"
          >
            ข้าม / ใช้ค่าเดิม
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 hover:from-purple-700 hover:to-indigo-700 text-white text-xs sm:text-sm font-extrabold shadow-md flex items-center gap-1.5 transition"
          >
            <Check className="w-4 h-4" />
            <span>บันทึกและใช้งาน</span>
          </button>
        </div>
      </div>
    </div>
  );
}
