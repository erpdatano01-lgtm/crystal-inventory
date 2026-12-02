'use client';

import React, { useState, useRef, useCallback, useEffect } from 'react';
import {
  Plus,
  Trash2,
  MousePointerClick,
  Move,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
} from 'lucide-react';
import { ManualLine, Point2D } from '@/types/measurement';

interface ManualCaliperCanvasProps {
  imageSrc: string;
  imageWidth: number;
  imageHeight: number;
  pxPerMm: number;
  lines: ManualLine[];
  onChangeLines: (lines: ManualLine[]) => void;
  onResetFromAuto?: () => void;
}

type ActiveHandle = {
  lineId: string;
  end: 'a' | 'b';
} | null;

const LINE_PALETTE = ['#059669', '#d97706', '#7e22ce', '#0284c7', '#e11d48'];

export function computeLineMm(line: ManualLine, pxPerMm: number): number {
  const dx = line.b.x - line.a.x;
  const dy = line.b.y - line.a.y;
  return Math.hypot(dx, dy) / Math.max(pxPerMm, 1e-6);
}

export default function ManualCaliperCanvas({
  imageSrc,
  imageWidth,
  imageHeight,
  pxPerMm,
  lines,
  onChangeLines,
  onResetFromAuto,
}: ManualCaliperCanvasProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [activeHandle, setActiveHandle] = useState<ActiveHandle>(
    lines[0] ? { lineId: lines[0].id, end: 'a' } : null
  );
  const [dragging, setDragging] = useState<ActiveHandle>(null);
  const [tapMode, setTapMode] = useState(false);
  const [pendingTapPointA, setPendingTapPointA] = useState<Point2D | null>(null);

  // Sync active handle if lines list changes
  useEffect(() => {
    if (lines.length === 0) {
      setActiveHandle(null);
      return;
    }
    if (!activeHandle || !lines.some((l) => l.id === activeHandle.lineId)) {
      setActiveHandle({ lineId: lines[0].id, end: 'a' });
    }
  }, [lines, activeHandle]);

  const clientToImageCoords = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const svg = svgRef.current;
      if (!svg) return { x: 0, y: 0 };
      const rect = svg.getBoundingClientRect();
      const x = ((clientX - rect.left) / Math.max(rect.width, 1)) * imageWidth;
      const y = ((clientY - rect.top) / Math.max(rect.height, 1)) * imageHeight;
      return {
        x: Math.max(0, Math.min(imageWidth, x)),
        y: Math.max(0, Math.min(imageHeight, y)),
      };
    },
    [imageWidth, imageHeight]
  );

  const updateHandlePosition = useCallback(
    (lineId: string, end: 'a' | 'b', nextPt: Point2D) => {
      const clamped: Point2D = {
        x: Math.max(0, Math.min(imageWidth, Math.round(nextPt.x * 10) / 10)),
        y: Math.max(0, Math.min(imageHeight, Math.round(nextPt.y * 10) / 10)),
      };
      onChangeLines(
        lines.map((l) => (l.id === lineId ? { ...l, [end]: clamped } : l))
      );
    },
    [imageWidth, imageHeight, lines, onChangeLines]
  );

  const nudgeActiveHandle = useCallback(
    (dx: number, dy: number) => {
      if (!activeHandle) return;
      const line = lines.find((l) => l.id === activeHandle.lineId);
      if (!line) return;
      const cur = line[activeHandle.end];
      updateHandlePosition(activeHandle.lineId, activeHandle.end, {
        x: cur.x + dx,
        y: cur.y + dy,
      });
    },
    [activeHandle, lines, updateHandlePosition]
  );

  // Keyboard arrow fine-tuning (WCAG 2.1.1 & 2.5.7 accessible non-drag adjustment)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeHandle) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const step = e.shiftKey ? 5 : 1;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        nudgeActiveHandle(0, -step);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        nudgeActiveHandle(0, step);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        nudgeActiveHandle(-step, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        nudgeActiveHandle(step, 0);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeHandle, nudgeActiveHandle]);

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging) return;
    e.preventDefault();
    const pt = clientToImageCoords(e.clientX, e.clientY);
    updateHandlePosition(dragging.lineId, dragging.end, pt);
  };

  const handlePointerUp = () => {
    if (dragging) setDragging(null);
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!tapMode) return;
    const pt = clientToImageCoords(e.clientX, e.clientY);
    if (!pendingTapPointA) {
      setPendingTapPointA(pt);
    } else {
      const nextIdx = lines.length;
      const newLine: ManualLine = {
        id: `line-${Date.now()}`,
        label: nextIdx === 0 ? 'ความยาว (A–B)' : nextIdx === 1 ? 'ความกว้าง (A–B)' : `เส้นที่ ${nextIdx + 1}`,
        color: LINE_PALETTE[nextIdx % LINE_PALETTE.length],
        a: pendingTapPointA,
        b: pt,
      };
      onChangeLines([...lines, newLine]);
      setActiveHandle({ lineId: newLine.id, end: 'b' });
      setPendingTapPointA(null);
      setTapMode(false);
    }
  };

  const handleAddLine = () => {
    const idx = lines.length;
    const cx = imageWidth * 0.5;
    const cy = imageHeight * (0.45 + (idx % 3) * 0.1);
    const span = Math.min(imageWidth, imageHeight) * 0.18;
    const isVertical = idx % 2 === 1;
    const newLine: ManualLine = {
      id: `line-${Date.now()}`,
      label: idx === 0 ? 'ความยาว (L)' : idx === 1 ? 'ความกว้าง (W)' : `เส้นที่ ${idx + 1}`,
      color: LINE_PALETTE[idx % LINE_PALETTE.length],
      a: isVertical ? { x: cx, y: cy - span } : { x: cx - span, y: cy },
      b: isVertical ? { x: cx, y: cy + span } : { x: cx + span, y: cy },
    };
    onChangeLines([...lines, newLine]);
    setActiveHandle({ lineId: newLine.id, end: 'a' });
  };

  const handleDeleteLine = (id: string) => {
    onChangeLines(lines.filter((l) => l.id !== id));
  };

  // Scale stroke widths proportionally to rectified image dimensions
  const baseUnit = Math.max(imageWidth, imageHeight) / 1000;
  const strokeW = Math.max(2.2, 2.8 * baseUnit);
  const handleHitR = Math.max(26, 34 * baseUnit);
  const handleVisR = Math.max(9, 11 * baseUnit);
  const fontSize = Math.max(15, 19 * baseUnit);

  // Loupe magnifier point when dragging
  const loupeTarget = dragging
    ? lines.find((l) => l.id === dragging.lineId)?.[dragging.end] ?? null
    : null;
  const loupeSize = Math.min(imageWidth, imageHeight) * 0.24;
  const loupeZoom = 2.6;
  const loupeOnRight = loupeTarget ? loupeTarget.x < imageWidth * 0.45 : false;
  const loupeX = loupeOnRight ? imageWidth - loupeSize - 16 * baseUnit : 16 * baseUnit;
  const loupeY = 16 * baseUnit;

  const activeLine = activeHandle
    ? lines.find((l) => l.id === activeHandle.lineId) || null
    : null;

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-zinc-50 border border-zinc-200 rounded-xl px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setTapMode((v) => !v);
              setPendingTapPointA(null);
            }}
            className={`inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
              tapMode
                ? 'bg-purple-700 text-white border-purple-700'
                : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
            }`}
          >
            <MousePointerClick className="w-3.5 h-3.5" />
            <span>{tapMode ? (pendingTapPointA ? 'แตะวางจุด B' : 'แตะวางจุด A') : 'แตะวางจุด A–B'}</span>
          </button>

          <button
            type="button"
            onClick={handleAddLine}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-100 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>เพิ่มเส้นวัด</span>
          </button>

          {onResetFromAuto && (
            <button
              type="button"
              onClick={onResetFromAuto}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium bg-white text-zinc-600 border border-zinc-200 hover:bg-zinc-100 transition"
              title="รีเซ็ตจุด A–B กลับไปตามแกนอัตโนมัติ"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>ดึงจากผลอัตโนมัติ</span>
            </button>
          )}
        </div>

        {/* Fine Nudge Controls (WCAG 2.5.7 non-drag alternative) */}
        {activeLine && activeHandle && (
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-zinc-500 hidden sm:inline">
              ขยับจุด {activeHandle.end.toUpperCase()}:
            </span>
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => nudgeActiveHandle(-1, 0)}
                className="w-8 h-8 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 flex items-center justify-center text-zinc-700"
                aria-label="เลื่อนซ้าย 1 พิกเซล"
                title="เลื่อนซ้าย (←)"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeActiveHandle(0, -1)}
                className="w-8 h-8 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 flex items-center justify-center text-zinc-700"
                aria-label="เลื่อนขึ้น 1 พิกเซล"
                title="เลื่อนขึ้น (↑)"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeActiveHandle(0, 1)}
                className="w-8 h-8 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 flex items-center justify-center text-zinc-700"
                aria-label="เลื่อนลง 1 พิกเซล"
                title="เลื่อนลง (↓)"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeActiveHandle(1, 0)}
                className="w-8 h-8 rounded-lg bg-white border border-zinc-200 hover:bg-zinc-100 flex items-center justify-center text-zinc-700"
                aria-label="เลื่อนขวา 1 พิกเซล"
                title="เลื่อนขวา (→)"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Homography-Rectified SVG Stage */}
      <div className="relative rounded-xl overflow-hidden border border-zinc-200 bg-zinc-100 select-none">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${imageWidth} ${imageHeight}`}
          className={`w-full h-auto block ${
            tapMode ? 'cursor-crosshair' : dragging ? 'cursor-grabbing' : 'cursor-default'
          }`}
          style={{ touchAction: dragging || tapMode ? 'none' : 'pan-y' }}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onClick={handleCanvasClick}
        >
          <defs>
            <clipPath id="caliper-loupe-clip">
              <rect
                x={loupeX}
                y={loupeY}
                width={loupeSize}
                height={loupeSize}
                rx={12 * baseUnit}
              />
            </clipPath>
          </defs>

          {/* Clean Homography-Rectified Top-Down Photo */}
          <image
            href={imageSrc}
            x={0}
            y={0}
            width={imageWidth}
            height={imageHeight}
            preserveAspectRatio="none"
          />

          {/* Pending Tap Point A */}
          {pendingTapPointA && (
            <g>
              <circle
                cx={pendingTapPointA.x}
                cy={pendingTapPointA.y}
                r={handleVisR}
                fill="#7e22ce"
                fillOpacity={0.25}
                stroke="#7e22ce"
                strokeWidth={strokeW}
              />
              <circle cx={pendingTapPointA.x} cy={pendingTapPointA.y} r={strokeW} fill="#ffffff" />
            </g>
          )}

          {/* Caliper Measurement Lines */}
          {lines.map((line) => {
            const distMm = computeLineMm(line, pxPerMm);
            const distCm = distMm / 10;
            const midX = (line.a.x + line.b.x) / 2;
            const midY = (line.a.y + line.b.y) / 2;
            const labelText = `${distMm.toFixed(1)} mm (${distCm.toFixed(2)} cm)`;
            const pillW = Math.max(labelText.length * fontSize * 0.62, 120 * baseUnit);
            const pillH = fontSize * 1.75;

            return (
              <g key={line.id}>
                {/* High-contrast white halo under line */}
                <line
                  x1={line.a.x}
                  y1={line.a.y}
                  x2={line.b.x}
                  y2={line.b.y}
                  stroke="#ffffff"
                  strokeWidth={strokeW * 2.1}
                  strokeLinecap="round"
                  strokeOpacity={0.85}
                />
                {/* Crisp colored caliper line */}
                <line
                  x1={line.a.x}
                  y1={line.a.y}
                  x2={line.b.x}
                  y2={line.b.y}
                  stroke={line.color}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                />

                {/* Midpoint measurement badge */}
                <g transform={`translate(${midX}, ${midY - pillH * 0.9})`}>
                  <rect
                    x={-pillW / 2}
                    y={-pillH / 2}
                    width={pillW}
                    height={pillH}
                    rx={6 * baseUnit}
                    fill="#18181b"
                    fillOpacity={0.92}
                  />
                  <text
                    x={0}
                    y={fontSize * 0.35}
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize={fontSize}
                    fontWeight={600}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  >
                    {labelText}
                  </text>
                </g>

                {/* Endpoints A & B */}
                {(['a', 'b'] as const).map((end) => {
                  const pt = line[end];
                  const isSelected =
                    activeHandle?.lineId === line.id && activeHandle?.end === end;
                  return (
                    <g
                      key={end}
                      className="cursor-grab active:cursor-grabbing"
                      style={{ touchAction: 'none' }}
                      onPointerDown={(e) => {
                        if (tapMode) return;
                        e.stopPropagation();
                        (e.currentTarget as Element).setPointerCapture(e.pointerId);
                        setActiveHandle({ lineId: line.id, end });
                        setDragging({ lineId: line.id, end });
                      }}
                    >
                      {/* Invisible large touch hit zone */}
                      <circle cx={pt.x} cy={pt.y} r={handleHitR} fill="transparent" />
                      {/* Precision outer ring */}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isSelected ? handleVisR * 1.25 : handleVisR}
                        fill="#ffffff"
                        fillOpacity={0.22}
                        stroke={isSelected ? '#18181b' : '#ffffff'}
                        strokeWidth={strokeW * 1.6}
                      />
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isSelected ? handleVisR * 1.25 : handleVisR}
                        fill="none"
                        stroke={line.color}
                        strokeWidth={strokeW}
                      />
                      {/* Crosshair ticks */}
                      <line
                        x1={pt.x - handleVisR * 0.55}
                        y1={pt.y}
                        x2={pt.x + handleVisR * 0.55}
                        y2={pt.y}
                        stroke={line.color}
                        strokeWidth={strokeW * 0.75}
                      />
                      <line
                        x1={pt.x}
                        y1={pt.y - handleVisR * 0.55}
                        x2={pt.x}
                        y2={pt.y + handleVisR * 0.55}
                        stroke={line.color}
                        strokeWidth={strokeW * 0.75}
                      />
                      {/* Point A / B micro badge */}
                      <text
                        x={pt.x + handleVisR * 1.35}
                        y={pt.y - handleVisR * 0.5}
                        fill="#18181b"
                        stroke="#ffffff"
                        strokeWidth={strokeW * 1.3}
                        paintOrder="stroke"
                        fontSize={fontSize * 0.85}
                        fontWeight={700}
                      >
                        {end.toUpperCase()}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* 2.6x Precision Magnifier Loupe while dragging */}
          {loupeTarget && (
            <g pointerEvents="none">
              <rect
                x={loupeX}
                y={loupeY}
                width={loupeSize}
                height={loupeSize}
                rx={12 * baseUnit}
                fill="#18181b"
              />
              <g clipPath="url(#caliper-loupe-clip)">
                <image
                  href={imageSrc}
                  x={loupeX + loupeSize / 2 - loupeTarget.x * loupeZoom}
                  y={loupeY + loupeSize / 2 - loupeTarget.y * loupeZoom}
                  width={imageWidth * loupeZoom}
                  height={imageHeight * loupeZoom}
                  preserveAspectRatio="none"
                />
                {/* Crosshair inside loupe */}
                <line
                  x1={loupeX + loupeSize / 2}
                  y1={loupeY}
                  x2={loupeX + loupeSize / 2}
                  y2={loupeY + loupeSize}
                  stroke="#10b981"
                  strokeWidth={strokeW * 0.7}
                  strokeDasharray={`${5 * baseUnit} ${4 * baseUnit}`}
                />
                <line
                  x1={loupeX}
                  y1={loupeY + loupeSize / 2}
                  x2={loupeX + loupeSize}
                  y2={loupeY + loupeSize / 2}
                  stroke="#10b981"
                  strokeWidth={strokeW * 0.7}
                  strokeDasharray={`${5 * baseUnit} ${4 * baseUnit}`}
                />
                <circle
                  cx={loupeX + loupeSize / 2}
                  cy={loupeY + loupeSize / 2}
                  r={4 * baseUnit}
                  fill="none"
                  stroke="#10b981"
                  strokeWidth={strokeW * 0.8}
                />
              </g>
              <rect
                x={loupeX}
                y={loupeY}
                width={loupeSize}
                height={loupeSize}
                rx={12 * baseUnit}
                fill="none"
                stroke="#ffffff"
                strokeWidth={strokeW * 1.4}
              />
            </g>
          )}
        </svg>

        <div className="px-3 py-2 bg-white border-t border-zinc-200 flex items-center justify-between text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1.5">
            <Move className="w-3.5 h-3.5 text-zinc-400" />
            ลากจุด A หรือ B บนภาพดัดตรง Top-Down ได้ทันที (มีแว่นขยาย 2.6x) หรือใช้ปุ่มลูกศรปรับละเอียด
          </span>
          <span className="font-mono tabular-nums text-zinc-600 shrink-0">
            1px = {(1 / pxPerMm).toFixed(2)} mm
          </span>
        </div>
      </div>

      {/* Compact Manual Lines Table */}
      {lines.length > 0 && (
        <div className="divide-y divide-zinc-200 border border-zinc-200 rounded-xl bg-white overflow-hidden">
          {lines.map((line) => {
            const mm = computeLineMm(line, pxPerMm);
            const cm = mm / 10;
            const isSelected = activeHandle?.lineId === line.id;
            return (
              <div
                key={line.id}
                className={`flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs transition ${
                  isSelected ? 'bg-purple-50/60' : 'bg-white'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: line.color }}
                  />
                  <span className="font-medium text-zinc-800 truncate">{line.label}</span>
                  <div className="flex items-center gap-1">
                    {(['a', 'b'] as const).map((end) => {
                      const active = isSelected && activeHandle?.end === end;
                      return (
                        <button
                          key={end}
                          type="button"
                          onClick={() => setActiveHandle({ lineId: line.id, end })}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border transition ${
                            active
                              ? 'bg-zinc-900 text-white border-zinc-900'
                              : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:bg-zinc-100'
                          }`}
                        >
                          {end.toUpperCase()}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right font-mono tabular-nums">
                    <span className="font-semibold text-zinc-900">{mm.toFixed(1)} mm</span>
                    <span className="text-zinc-400 ml-1.5">({cm.toFixed(2)} cm)</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteLine(line.id)}
                    className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition"
                    aria-label={`ลบ${line.label}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
