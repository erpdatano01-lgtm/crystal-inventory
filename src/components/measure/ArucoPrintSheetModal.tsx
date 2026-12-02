'use client';

import React, { useState, useMemo } from 'react';
import { X, Printer, Download, Ruler, CheckCircle2 } from 'lucide-react';
import {
  PrintableArucoDict,
  getArucoMatrix,
  buildArucoSvgString,
  downloadArucoPngClient,
} from '@/lib/arucoMarker';

interface ArucoPrintSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultSizeMm: number;
  defaultDictionary: PrintableArucoDict;
}

export default function ArucoPrintSheetModal({
  isOpen,
  onClose,
  defaultSizeMm,
  defaultDictionary,
}: ArucoPrintSheetModalProps) {
  const [sizeMm, setSizeMm] = useState<number>(defaultSizeMm || 30);
  const [dictionary, setDictionary] = useState<PrintableArucoDict>(
    defaultDictionary === 'DICT_5X5_50' ? 'DICT_5X5_50' : 'DICT_4X4_50'
  );
  const [markerId, setMarkerId] = useState<number>(0);

  const matrix = useMemo(() => getArucoMatrix(dictionary, markerId), [dictionary, markerId]);
  const cells = matrix.length;
  const quietCells = 1.25;
  const vbSize = cells + quietCells * 2;

  if (!isOpen) return null;

  const handleDownloadPng = () => {
    downloadArucoPngClient(dictionary, markerId, sizeMm, 300);
  };

  const handlePrintA4 = () => {
    const win = window.open('', '_blank', 'width=840,height=1020');
    if (!win) return;

    const svgMarkup = buildArucoSvgString(dictionary, markerId, sizeMm);

    win.document.write(`<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>Crystal ArUco Calibration Sheet (${sizeMm}mm)</title>
  <style>
    @page { size: A4; margin: 15mm; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: #18181b;
      margin: 0;
      padding: 12mm;
      background: #fff;
    }
    h1 { font-size: 16pt; margin: 0 0 4mm 0; }
    p { font-size: 10pt; color: #52525b; margin: 0 0 6mm 0; line-height: 1.5; }
    .warning {
      border: 0.35mm solid #d4d4d8;
      background: #fafafa;
      padding: 4mm 5mm;
      border-radius: 3mm;
      font-size: 9.5pt;
      margin-bottom: 10mm;
    }
    .grid {
      display: flex;
      flex-wrap: wrap;
      gap: 14mm;
      align-items: flex-start;
      margin-bottom: 14mm;
    }
    .marker-card {
      border: 0.4mm dashed #a1a1aa;
      padding: 2mm;
      display: inline-flex;
      flex-direction: column;
      align-items: center;
      background: #fff;
    }
    .marker-card svg {
      display: block;
    }
    .marker-meta {
      margin-top: 2mm;
      font-size: 8.5pt;
      font-family: ui-monospace, monospace;
      color: #27272a;
    }
    .ruler-wrap {
      margin-top: 8mm;
      padding-top: 6mm;
      border-top: 0.3mm solid #e4e4e7;
    }
    .ruler-label {
      font-size: 9pt;
      font-weight: 600;
      margin-bottom: 3mm;
    }
    .ruler-bar {
      width: 100mm;
      height: 10mm;
      border: 0.4mm solid #18181b;
      position: relative;
      display: flex;
    }
    .ruler-seg {
      width: 10mm;
      height: 100%;
      border-right: 0.3mm solid #18181b;
      position: relative;
      font-size: 7.5pt;
      font-family: ui-monospace, monospace;
      padding: 1mm;
    }
    .ruler-seg:last-child { border-right: none; }
    .print-btn {
      margin-bottom: 8mm;
      padding: 8px 16px;
      background: #18181b;
      color: #fff;
      border: none;
      border-radius: 8px;
      font-size: 13px;
      cursor: pointer;
    }
    @media print {
      .no-print { display: none !important; }
      body { padding: 0; }
    }
  </style>
</head>
<body>
  <button class="print-btn no-print" onclick="window.print()">สั่งพิมพ์หน้านี้ (เลือก Scale: 100% / Actual Size)</button>
  <h1>แผ่นเทียบสเกล ArUco Marker — Vivida Crystal</h1>
  <p>พิมพ์ที่สเกล <strong>100% (Actual Size / ห้ามเลือก Fit to Page)</strong> แล้วตัดตามเส้นประวางแบนราบข้างก้อนหินก่อนถ่ายด้วย iPhone 15</p>

  <div class="warning">
    <strong>ตรวจความแม่นยำก่อนใช้งาน:</strong> นำไม้บรรทัดทาบวัด <strong>ขอบสี่เหลี่ยมสีดำด้านใน</strong> ของ Marker ให้ตรงกับ <strong>${sizeMm} mm</strong> (หากคลาดเคลื่อน เช่น พิมพ์ได้ 29.5 mm ให้กรอก 29.5 ในช่องขนาด ArUco บนหน้าเว็บเพื่อให้วัดแม่นยำ 100%)
  </div>

  <div class="grid">
    <div class="marker-card">
      ${svgMarkup}
      <div class="marker-meta">${dictionary} • ID ${markerId} • สี่เหลี่ยมดำ ${sizeMm} × ${sizeMm} mm</div>
    </div>
    <div class="marker-card">
      ${svgMarkup}
      <div class="marker-meta">สำรอง • สี่เหลี่ยมดำ ${sizeMm} × ${sizeMm} mm</div>
    </div>
  </div>

  <div class="ruler-wrap">
    <div class="ruler-label">แถบเช็กสเกลเครื่องพิมพ์: ความยาวรวมต้องเท่ากับ 100 mm (10 cm) พอดี</div>
    <div class="ruler-bar">
      ${Array.from({ length: 10 }, (_, i) => `<div class="ruler-seg">${(i + 1) * 10}</div>`).join('')}
    </div>
  </div>
</body>
</html>`);
    win.document.close();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-zinc-950/50 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="aruco-modal-title"
    >
      <div
        className="w-full max-w-lg bg-white rounded-2xl border border-zinc-200 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-200">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-zinc-900 text-white flex items-center justify-center">
              <Ruler className="w-4 h-4" />
            </div>
            <div>
              <h2 id="aruco-modal-title" className="text-sm font-semibold text-zinc-900">
                สร้างและพิมพ์แผ่น ArUco Marker
              </h2>
              <p className="text-xs text-zinc-500">
                สำหรับวางเทียบข้างหินเพื่อดัดมุมเอียงและเทียบสเกล mm
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                ขนาดสี่เหลี่ยมดำ (mm)
              </label>
              <input
                type="number"
                min={10}
                max={200}
                step={1}
                value={sizeMm}
                onChange={(e) => setSizeMm(Math.max(10, Number(e.target.value) || 30))}
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 bg-white text-sm font-mono tabular-nums text-zinc-900 focus:outline-none focus:ring-2 focus:ring-purple-600/25 focus:border-purple-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Dictionary
              </label>
              <select
                value={dictionary}
                onChange={(e) => setDictionary(e.target.value as PrintableArucoDict)}
                className="w-full h-10 px-2.5 rounded-lg border border-zinc-300 bg-white text-sm text-zinc-900 focus:outline-none focus:ring-2 focus:ring-purple-600/25 focus:border-purple-600"
              >
                <option value="DICT_4X4_50">4x4_50 (แนะนำ)</option>
                <option value="DICT_5X5_50">5x5_50</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Marker ID (0–49)
              </label>
              <input
                type="number"
                min={0}
                max={49}
                value={markerId}
                onChange={(e) =>
                  setMarkerId(Math.max(0, Math.min(49, parseInt(e.target.value || '0', 10))))
                }
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 bg-white text-sm font-mono tabular-nums text-zinc-900 focus:outline-none focus:ring-2 focus:ring-purple-600/25 focus:border-purple-600"
              />
            </div>
          </div>

          {/* Preset sizes */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-zinc-500">ขนาดยอดนิยม:</span>
            {[20, 30, 40, 50].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setSizeMm(preset)}
                className={`px-2.5 py-1 rounded-lg text-xs font-mono tabular-nums border transition ${
                  sizeMm === preset
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                }`}
              >
                {preset} mm
              </button>
            ))}
          </div>

          {/* Live Vector SVG ArUco Marker Preview (Instant, zero backend dependency) */}
          <div className="flex flex-col items-center justify-center bg-zinc-50 border border-zinc-200 rounded-xl p-5">
            <div className="w-44 h-44 bg-white border border-zinc-200 rounded-lg p-1.5 flex items-center justify-center">
              <svg
                viewBox={`0 0 ${vbSize} ${vbSize}`}
                className="w-full h-full block"
                shapeRendering="crispEdges"
                role="img"
                aria-label={`ArUco ${dictionary} ID ${markerId}`}
              >
                <rect x={0} y={0} width={vbSize} height={vbSize} fill="#ffffff" />
                <rect x={quietCells} y={quietCells} width={cells} height={cells} fill="#000000" />
                {matrix.map((row, r) =>
                  row.map((val, c) =>
                    val === 1 ? (
                      <rect
                        key={`${r}-${c}`}
                        x={quietCells + c - 0.01}
                        y={quietCells + r - 0.01}
                        width={1.02}
                        height={1.02}
                        fill="#ffffff"
                      />
                    ) : null
                  )
                )}
              </svg>
            </div>
            <p className="mt-2.5 text-xs text-zinc-600 font-mono tabular-nums">
              {dictionary} · ID #{markerId} · {sizeMm} × {sizeMm} mm (300 DPI / Vector)
            </p>
          </div>

          <div className="flex items-start gap-2 text-xs text-zinc-600 bg-emerald-50/70 border border-emerald-200 rounded-xl p-3">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              พิมพ์แบบ <strong>100% Actual Size</strong> บนกระดาษด้าน (Matte) เพื่อลดแสงสะท้อน และเช็กความยาวกรอบดำด้วยไม้บรรทัดจริงก่อนเริ่มวัด
            </span>
          </div>
        </div>

        <div className="px-5 py-3.5 bg-zinc-50 border-t border-zinc-200 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleDownloadPng}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium bg-white text-zinc-800 border border-zinc-300 hover:bg-zinc-100 transition"
          >
            <Download className="w-4 h-4" />
            <span>ดาวน์โหลด PNG (300 DPI)</span>
          </button>
          <button
            type="button"
            onClick={handlePrintA4}
            className="inline-flex items-center gap-2 min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 transition"
          >
            <Printer className="w-4 h-4" />
            <span>เปิดหน้าพิมพ์ A4 (1:1 + ไม้บรรทัด)</span>
          </button>
        </div>
      </div>
    </div>
  );
}
