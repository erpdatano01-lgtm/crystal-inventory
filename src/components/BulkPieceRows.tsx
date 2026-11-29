'use client';

import React from 'react';

export interface BulkPieceInput {
  sku?: string;
  weight?: string;
  dimensions?: string;
  costPrice?: string;
  sellingPrice?: string;
  minPrice?: string;
}

export interface BulkPieceResolved {
  sku: string;
  weight: string;
  dimensions: string;
  costPrice: string;
  sellingPrice: string;
  minPrice: string;
  isDupWithExisting: boolean;
  isDupInList: boolean;
  isRowBad: boolean;
}

export function getShapeSizePlaceholder(stoneShape: string): string {
  if (stoneShape === 'Sphere') return 'เช่น Ø 5.2';
  if (stoneShape === 'Tower') return 'เช่น สูง 8x3x3';
  if (['Palm', 'Cabochon', 'Faceted'].includes(stoneShape)) return 'เช่น 4.5x3.2x1.5';
  return 'เช่น 6x4x3';
}

export function resolveBulkPieceRows(
  count: number,
  autoSkus: string[],
  pieces: Record<number, BulkPieceInput>,
  existingSkus: string[],
  isFreebie: boolean
): {
  rows: BulkPieceResolved[];
  hasInvalidOrDupSku: boolean;
  totalWeight: number;
  totalCost: number;
  totalSelling: number;
} {
  const existingSet = new Set(existingSkus.map((s) => s.trim().toUpperCase()));
  const rawRows = Array.from({ length: count }).map((_, idx) => {
    const p = pieces[idx] || {};
    return {
      sku: p.sku !== undefined ? p.sku : autoSkus[idx] || '',
      weight: p.weight ?? '',
      dimensions: p.dimensions ?? '',
      costPrice: p.costPrice ?? '',
      sellingPrice: isFreebie ? '0' : p.sellingPrice ?? '',
      minPrice: isFreebie ? '0' : p.minPrice ?? '',
    };
  });

  let hasInvalidOrDupSku = false;
  let totalWeight = 0;
  let totalCost = 0;
  let totalSelling = 0;

  const rows: BulkPieceResolved[] = rawRows.map((row, idx) => {
    const clean = row.sku.trim().toUpperCase();
    const isDupWithExisting = existingSet.has(clean);
    const isDupInList =
      clean !== '' && rawRows.findIndex((r) => r.sku.trim().toUpperCase() === clean) !== idx;
    const isRowBad = !clean || isDupWithExisting || isDupInList;
    if (isRowBad) hasInvalidOrDupSku = true;

    totalWeight += parseFloat(row.weight) || 0;
    totalCost += parseFloat(row.costPrice) || 0;
    totalSelling += parseFloat(row.sellingPrice) || 0;

    return {
      ...row,
      isDupWithExisting,
      isDupInList,
      isRowBad,
    };
  });

  return {
    rows,
    hasInvalidOrDupSku,
    totalWeight,
    totalCost,
    totalSelling,
  };
}

interface BulkPieceRowsProps {
  rows: BulkPieceResolved[];
  stoneShape: string;
  isFreebie: boolean;
  totalWeight: number;
  totalCost: number;
  totalSelling: number;
  hasInvalidOrDupSku: boolean;
  onChangePiece: (index: number, patch: Partial<BulkPieceInput>) => void;
}

export default function BulkPieceRows({
  rows,
  stoneShape,
  isFreebie,
  totalWeight,
  totalCost,
  totalSelling,
  hasInvalidOrDupSku,
  onChangePiece,
}: BulkPieceRowsProps) {
  const sizePlaceholder = getShapeSizePlaceholder(stoneShape);

  return (
    <div className="space-y-2.5 pt-1">
      {rows.map((row, idx) => {
        const numCost = parseFloat(row.costPrice) || 0;
        const numSell = parseFloat(row.sellingPrice) || 0;
        const rowProfit = numSell - numCost;

        return (
          <div
            key={idx}
            className="bg-white p-3 rounded-xl border border-purple-200 shadow-2xs space-y-2.5"
          >
            {/* Row Header: Piece # + Editable SKU */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-[11px] font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-md shrink-0">
                  ชิ้นที่ #{idx + 1}
                </span>
                <input
                  type="text"
                  value={row.sku}
                  onChange={(e) =>
                    onChangePiece(idx, { sku: e.target.value.toUpperCase() })
                  }
                  aria-label={`รหัส SKU ชิ้นที่ ${idx + 1}`}
                  className={`flex-1 max-w-[220px] h-9 px-2.5 rounded-lg font-mono text-xs sm:text-sm font-black outline-none transition ${
                    row.isRowBad
                      ? 'border-2 border-rose-500 bg-rose-50 text-rose-800'
                      : 'border border-purple-200 bg-purple-50/70 text-purple-900 focus:bg-white focus:ring-2 focus:ring-purple-500'
                  }`}
                />
                {row.isRowBad && (
                  <span className="text-[10px] font-bold text-rose-600">
                    {!row.sku.trim() ? 'กรุณาระบุรหัส' : 'รหัสซ้ำ'}
                  </span>
                )}
              </div>

              {!isFreebie && numSell > 0 && (
                <span
                  className={`text-[11px] font-bold px-2 py-0.5 rounded-md ${
                    rowProfit >= 0
                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                      : 'bg-rose-50 text-rose-700 border border-rose-200'
                  }`}
                >
                  กำไร ฿{rowProfit.toLocaleString()}
                </span>
              )}
              {isFreebie && (
                <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                  🎁 ของแถม (฿0)
                </span>
              )}
            </div>

            {/* Weight + Size + Prices Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                  น้ำหนัก (g)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.01"
                    placeholder="เช่น 125.5"
                    value={row.weight}
                    onChange={(e) => onChangePiece(idx, { weight: e.target.value })}
                    className="w-full h-9 pl-2.5 pr-6 rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none text-xs sm:text-sm font-semibold"
                  />
                  <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-semibold pointer-events-none">
                    g
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                  ไซส์ (cm)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    placeholder={sizePlaceholder}
                    value={row.dimensions}
                    onChange={(e) => onChangePiece(idx, { dimensions: e.target.value })}
                    className="w-full h-9 pl-2.5 pr-7 rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none text-xs sm:text-sm font-semibold"
                  />
                  <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 font-semibold pointer-events-none">
                    cm
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                  ราคาทุน (฿)
                </label>
                <input
                  type="number"
                  step="any"
                  placeholder="0"
                  value={row.costPrice}
                  onChange={(e) => onChangePiece(idx, { costPrice: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-slate-50 focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none text-xs sm:text-sm font-bold text-slate-800"
                />
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                  ราคาขาย (฿)
                </label>
                <input
                  type="number"
                  step="any"
                  disabled={isFreebie}
                  placeholder={isFreebie ? '0' : 'รอตั้งราคา'}
                  value={isFreebie ? '0' : row.sellingPrice}
                  onChange={(e) => onChangePiece(idx, { sellingPrice: e.target.value })}
                  className={`w-full h-9 px-2.5 rounded-lg outline-none text-xs sm:text-sm font-bold transition ${
                    isFreebie
                      ? 'bg-emerald-50 border border-emerald-200 text-emerald-700 cursor-not-allowed'
                      : !row.sellingPrice || parseFloat(row.sellingPrice) <= 0
                      ? 'bg-amber-50 border border-amber-300 text-amber-900 focus:ring-2 focus:ring-amber-400'
                      : 'bg-white border border-purple-300 text-purple-900 focus:ring-2 focus:ring-purple-500'
                  }`}
                />
              </div>

              <div className="col-span-2 sm:col-span-1">
                <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                  ราคาต่ำสุด (฿)
                </label>
                <input
                  type="number"
                  step="any"
                  disabled={isFreebie}
                  placeholder="0"
                  value={isFreebie ? '0' : row.minPrice}
                  onChange={(e) => onChangePiece(idx, { minPrice: e.target.value })}
                  className={`w-full h-9 px-2.5 rounded-lg outline-none text-xs sm:text-sm font-semibold ${
                    isFreebie
                      ? 'bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed'
                      : 'bg-slate-50 border border-slate-300 text-amber-800 focus:bg-white focus:ring-2 focus:ring-purple-500'
                  }`}
                />
              </div>
            </div>
          </div>
        );
      })}

      {/* Aggregate summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-purple-900 font-semibold px-1">
        <span>
          ✓ แยก {rows.length} ชิ้น ({rows[0]?.sku} – {rows[rows.length - 1]?.sku}) • นน.รวม{' '}
          {totalWeight.toLocaleString()} g • ทุนรวม ฿{totalCost.toLocaleString()}
          {!isFreebie && ` • ขายรวม ฿${totalSelling.toLocaleString()}`}
        </span>
        {hasInvalidOrDupSku && (
          <span className="text-rose-600 font-bold">
            ⚠️ มีรหัส SKU ซ้ำหรือว่างอยู่ กรุณาแก้ไข
          </span>
        )}
      </div>
    </div>
  );
}
