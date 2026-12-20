'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { Product, StockLot } from '@/types';
import {
  StoneShapeItem,
  StoneTypeItem,
  groupStoneTypes,
} from '@/lib/settingsService';
import {
  buildAutoProductName,
  generateGiftSku,
  generateSmartSku,
  inferShapeFromSkuOrName,
} from '@/lib/inventoryService';
import StoneShapeIcon from '@/components/StoneShapeIcon';
import {
  ArrowLeft,
  Check,
  Eye,
  EyeOff,
  Loader2,
  Save,
  Sparkles,
  TableProperties,
  Zap,
} from 'lucide-react';

type QuickFillColumnKey =
  | 'photoSku'
  | 'lot'
  | 'shape'
  | 'stoneType'
  | 'name'
  | 'weight'
  | 'dimensions'
  | 'costPrice'
  | 'sellingPrice'
  | 'minPrice';

const QUICK_FILL_COLUMNS: ReadonlyArray<{ key: QuickFillColumnKey; label: string }> = [
  { key: 'photoSku', label: 'รูป & SKU' },
  { key: 'lot', label: 'Lot' },
  { key: 'shape', label: 'ทรงหิน' },
  { key: 'stoneType', label: 'ชนิดหิน' },
  { key: 'name', label: 'ชื่อสินค้า' },
  { key: 'weight', label: 'น้ำหนัก (g)' },
  { key: 'dimensions', label: 'ไซส์ (cm)' },
  { key: 'costPrice', label: 'ทุน (฿)' },
  { key: 'sellingPrice', label: 'ขาย (฿)' },
  { key: 'minPrice', label: 'ต่ำสุด (฿)' },
];

const DEFAULT_VISIBLE_COLS: Record<QuickFillColumnKey, boolean> = {
  photoSku: true,
  lot: true,
  shape: true,
  stoneType: true,
  name: true,
  weight: true,
  dimensions: true,
  costPrice: true,
  sellingPrice: true,
  minPrice: true,
};

const LS_QUICK_FILL_COLS = 'vivida_prep_quick_fill_cols_v1';

interface PrepQuickFillSheetProps {
  prepProducts: Product[];
  allProducts: Product[];
  lots: StockLot[];
  shapes: StoneShapeItem[];
  stones: StoneTypeItem[];
  onClose: () => void;
  onSaved: (updatedItems: Product[]) => void;
}

interface QuickFillRow {
  id: string;
  originalSku: string;
  thumbnail: string | null;
  selected: boolean;
  isFreebie: boolean;
  lotId: string;
  shape: string;
  stoneType: string;
  sku: string;
  skuManuallyEdited: boolean;
  name: string;
  nameManuallyEdited: boolean;
  weight: string;
  dimensions: string;
  costPrice: string;
  sellingPrice: string;
  minPrice: string;
}

const LS_PREP_QUICK_FILL_DRAFT = 'vivida_prep_quick_fill_draft_v1';

type SavedQuickFillDraft = Record<
  string,
  Pick<
    QuickFillRow,
    | 'selected'
    | 'lotId'
    | 'shape'
    | 'stoneType'
    | 'sku'
    | 'skuManuallyEdited'
    | 'name'
    | 'nameManuallyEdited'
    | 'weight'
    | 'dimensions'
    | 'costPrice'
    | 'sellingPrice'
    | 'minPrice'
  >
>;

function readSavedDraftMap(): SavedQuickFillDraft {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(LS_PREP_QUICK_FILL_DRAFT);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSavedDraftMap(rows: QuickFillRow[]) {
  if (typeof window === 'undefined') return;
  try {
    const map: SavedQuickFillDraft = {};
    for (const r of rows) {
      map[r.id] = {
        selected: r.selected,
        lotId: r.lotId,
        shape: r.shape,
        stoneType: r.stoneType,
        sku: r.sku,
        skuManuallyEdited: r.skuManuallyEdited,
        name: r.name,
        nameManuallyEdited: r.nameManuallyEdited,
        weight: r.weight,
        dimensions: r.dimensions,
        costPrice: r.costPrice,
        sellingPrice: r.sellingPrice,
        minPrice: r.minPrice,
      };
    }
    localStorage.setItem(LS_PREP_QUICK_FILL_DRAFT, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function buildInitialRows(
  prepProducts: Product[],
  allProducts: Product[],
  shapes: StoneShapeItem[],
  stones: StoneTypeItem[],
  applySavedDraft = true
): QuickFillRow[] {
  const prepIds = new Set(prepProducts.map((p) => p.id));
  const usedSkus = allProducts
    .filter((p) => !prepIds.has(p.id))
    .map((p) => p.sku);

  const defaultStone = stones[0]?.id || 'Amethyst';
  const savedDraft = applySavedDraft ? readSavedDraftMap() : {};

  const initial = prepProducts.map((p) => {
    const detectedShape = inferShapeFromSkuOrName(
      p.name,
      p.sku,
      p.storage_location,
      shapes
    );
    const hasRealStone = Boolean(p.stone_type && p.stone_type !== 'รอระบุชนิดหิน');
    const detectedStone = hasRealStone ? p.stone_type : defaultStone;
    const isFreebie = Boolean(p.is_freebie || p.sku?.startsWith('GIFT'));
    const isDraftSku = Boolean(p.sku?.startsWith('DRAFT-'));
    const isDraftAutoName =
      !p.name ||
      p.name.startsWith('หินรอลงข้อมูล') ||
      /^.+\s#\d+$/.test(p.name.trim());

    const draft = savedDraft[p.id];
    const shapeToUse = draft?.shape ?? detectedShape;
    const stoneToUse = draft?.stoneType ?? detectedStone;

    const autoSku = draft?.skuManuallyEdited && draft.sku
      ? draft.sku
      : isDraftSku
      ? isFreebie
        ? generateGiftSku(usedSkus, {
            isStone: true,
            stoneType: stoneToUse,
            shapeId: shapeToUse,
            customShapes: shapes,
            customStones: stones,
          })
        : generateSmartSku(stoneToUse, usedSkus, shapeToUse, shapes, stones)
      : p.sku;

    usedSkus.push(autoSku);

    const autoName = buildAutoProductName(stoneToUse, shapeToUse, isFreebie);
    const initialName = draft?.name ?? (isDraftAutoName ? autoName : p.name);
    const nameManuallyEdited =
      draft?.nameManuallyEdited ??
      (!isDraftAutoName && Boolean(p.name && p.name.trim() !== autoName));

    return {
      id: p.id,
      originalSku: p.sku,
      thumbnail: p.r2_thumbnail_url || null,
      selected: draft?.selected ?? true,
      isFreebie,
      lotId: draft?.lotId ?? (p.lot_id || ''),
      shape: shapeToUse,
      stoneType: stoneToUse,
      sku: autoSku,
      skuManuallyEdited: draft?.skuManuallyEdited ?? !isDraftSku,
      name: initialName,
      nameManuallyEdited,
      weight: draft?.weight ?? (p.weight_grams != null ? String(p.weight_grams) : ''),
      dimensions: draft?.dimensions ?? (p.dimensions || ''),
      costPrice: draft?.costPrice ?? (!p.cost_price ? '' : String(p.cost_price)),
      sellingPrice: draft?.sellingPrice ?? (!p.selling_price ? '' : String(p.selling_price)),
      minPrice: draft?.minPrice ?? (p.min_price != null && p.min_price > 0 ? String(p.min_price) : ''),
    };
  });

  return initial;
}

function recomputeSequentialSkus(
  rows: QuickFillRow[],
  allProducts: Product[],
  shapes: StoneShapeItem[],
  stones: StoneTypeItem[]
): QuickFillRow[] {
  const rowIds = new Set(rows.map((r) => r.id));
  const usedSkus = allProducts
    .filter((p) => !rowIds.has(p.id))
    .map((p) => p.sku);

  // Reserve manually edited SKUs first
  rows.forEach((r) => {
    if (r.skuManuallyEdited && r.sku.trim()) {
      usedSkus.push(r.sku.trim());
    }
  });

  return rows.map((r) => {
    if (r.skuManuallyEdited) return r;
    const nextSku = r.isFreebie
      ? generateGiftSku(usedSkus, {
          isStone: true,
          stoneType: r.stoneType,
          shapeId: r.shape,
          customShapes: shapes,
          customStones: stones,
        })
      : generateSmartSku(r.stoneType, usedSkus, r.shape, shapes, stones);
    usedSkus.push(nextSku);
    return { ...r, sku: nextSku };
  });
}

export default function PrepQuickFillSheet({
  prepProducts,
  allProducts,
  lots,
  shapes,
  stones,
  onClose,
  onSaved,
}: PrepQuickFillSheetProps) {
  const [rows, setRows] = useState<QuickFillRow[]>(() =>
    buildInitialRows(prepProducts, allProducts, shapes, stones)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState('');
  const [publishOnSave, setPublishOnSave] = useState(true);

  // Batch-apply defaults bar
  const [batchLotId, setBatchLotId] = useState('');
  const [batchShape, setBatchShape] = useState('');
  const [batchStoneType, setBatchStoneType] = useState('');
  const [zoomedImage, setZoomedImage] = useState<{ url: string; sku: string } | null>(null);
  const [visibleCols, setVisibleCols] = useState<Record<QuickFillColumnKey, boolean>>(() => {
    if (typeof window === 'undefined') return DEFAULT_VISIBLE_COLS;
    try {
      const raw = localStorage.getItem(LS_QUICK_FILL_COLS);
      if (!raw) return DEFAULT_VISIBLE_COLS;
      const parsed = JSON.parse(raw) as Partial<Record<QuickFillColumnKey, boolean>>;
      return { ...DEFAULT_VISIBLE_COLS, ...parsed };
    } catch {
      return DEFAULT_VISIBLE_COLS;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(LS_QUICK_FILL_COLS, JSON.stringify(visibleCols));
    } catch {
      // ignore storage quota errors
    }
  }, [visibleCols]);

  const toggleColumn = (key: QuickFillColumnKey) => {
    setVisibleCols((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hiddenColCount = useMemo(
    () => QUICK_FILL_COLUMNS.filter((c) => !visibleCols[c.key]).length,
    [visibleCols]
  );

  useEffect(() => {
    if (!zoomedImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomedImage(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomedImage]);

  useEffect(() => {
    setRows(buildInitialRows(prepProducts, allProducts, shapes, stones, true));
  }, [prepProducts, allProducts, shapes, stones]);

  // Auto-save draft changes to localStorage so switching pages never loses unsaved edits
  useEffect(() => {
    writeSavedDraftMap(rows);
  }, [rows]);

  const handleResetDraft = () => {
    if (!confirm('ต้องการล้างข้อมูลที่กรอกค้างไว้และรีเซ็ตเป็นค่าเริ่มต้นหรือไม่?')) return;
    try {
      localStorage.removeItem(LS_PREP_QUICK_FILL_DRAFT);
    } catch {
      // ignore
    }
    setRows(buildInitialRows(prepProducts, allProducts, shapes, stones, false));
  };

  const selectedRows = useMemo(() => rows.filter((r) => r.selected), [rows]);

  // Duplicate SKU check against existing non-prep products + within rows
  const duplicateSkuIds = useMemo(() => {
    const rowIds = new Set(rows.map((r) => r.id));
    const existingSet = new Set(
      allProducts
        .filter((p) => !rowIds.has(p.id))
        .map((p) => p.sku.trim().toUpperCase())
    );
    const seenInRows = new Map<string, string>();
    const dupIds = new Set<string>();
    for (const r of rows) {
      const upper = r.sku.trim().toUpperCase();
      if (!upper) {
        dupIds.add(r.id);
        continue;
      }
      if (existingSet.has(upper)) {
        dupIds.add(r.id);
        continue;
      }
      if (seenInRows.has(upper)) {
        dupIds.add(r.id);
        dupIds.add(seenInRows.get(upper)!);
      } else {
        seenInRows.set(upper, r.id);
      }
    }
    return dupIds;
  }, [rows, allProducts]);

  const updateRow = (id: string, patch: Partial<QuickFillRow>, recalcSku = false) => {
    setRows((prev) => {
      const next = prev.map((r) => {
        if (r.id !== id) return r;
        const updated = { ...r, ...patch };
        if (recalcSku) {
          // Changing shape or stone type should regenerate SKU to match the new selection
          updated.skuManuallyEdited = false;
        }
        if (
          (patch.shape !== undefined || patch.stoneType !== undefined) &&
          !updated.nameManuallyEdited
        ) {
          updated.name = buildAutoProductName(
            updated.stoneType,
            updated.shape,
            updated.isFreebie
          );
        }
        return updated;
      });
      return recalcSku ? recomputeSequentialSkus(next, allProducts, shapes, stones) : next;
    });
  };

  const applyBatchToSelected = () => {
    if (selectedRows.length === 0) return;
    if (!batchLotId && !batchShape && !batchStoneType) return;

    const shouldRecalcSku = Boolean(batchShape || batchStoneType);

    setRows((prev) => {
      const next = prev.map((r) => {
        if (!r.selected) return r;
        const nextShape = batchShape || r.shape;
        const nextStone = batchStoneType || r.stoneType;
        const nextLot = batchLotId === '__CLEAR__' ? '' : batchLotId || r.lotId;
        const nextName = !r.nameManuallyEdited
          ? buildAutoProductName(nextStone, nextShape, r.isFreebie)
          : r.name;
        return {
          ...r,
          lotId: nextLot,
          shape: nextShape,
          stoneType: nextStone,
          name: nextName,
          skuManuallyEdited: shouldRecalcSku ? false : r.skuManuallyEdited,
        };
      });
      return shouldRecalcSku ? recomputeSequentialSkus(next, allProducts, shapes, stones) : next;
    });
  };

  const applyMarkup = (id: string, multiplier: number) => {
    const target = rows.find((r) => r.id === id);
    if (!target) return;
    const cost = parseFloat(target.costPrice);
    if (isNaN(cost) || cost <= 0) return;
    const suggested = Math.round((cost * multiplier) / 10) * 10;
    const suggestedMin = Math.round((cost * Math.max(1.2, multiplier - 0.4)) / 10) * 10;
    updateRow(id, {
      sellingPrice: String(suggested),
      minPrice: target.minPrice || String(suggestedMin),
    });
  };

  const toggleAll = (checked: boolean) => {
    setRows((prev) => prev.map((r) => ({ ...r, selected: checked })));
  };

  const handleSaveAll = async () => {
    if (selectedRows.length === 0) {
      alert('กรุณาติ๊กเลือกอย่างน้อย 1 รายการที่ต้องการบันทึก');
      return;
    }

    const hasDup = selectedRows.some((r) => duplicateSkuIds.has(r.id));
    if (hasDup) {
      alert('พบรหัส SKU ซ้ำหรือว่างในแถวที่เลือก กรุณาตรวจสอบช่องสีแดงก่อนบันทึก');
      return;
    }

    setIsSaving(true);
    const updatedProducts: Product[] = [];
    const CHUNK_SIZE = 5;

    try {
      for (let i = 0; i < selectedRows.length; i += CHUNK_SIZE) {
        const chunk = selectedRows.slice(i, i + CHUNK_SIZE);
        setSaveProgress(
          `กำลังบันทึก ${Math.min(i + chunk.length, selectedRows.length)}/${selectedRows.length} ชิ้น...`
        );

        const results = await Promise.all(
          chunk.map(async (row) => {
            const orig = prepProducts.find((p) => p.id === row.id);
            const payload = {
              sku: row.sku.trim().toUpperCase(),
              lot_id: row.lotId || null,
              name: row.name.trim() || orig?.name || row.sku,
              stone_type: row.stoneType,
              storage_location: row.shape,
              weight_grams: row.weight ? parseFloat(row.weight) : null,
              dimensions: row.dimensions.trim() || null,
              cost_price: row.costPrice !== '' ? Math.max(0, parseFloat(row.costPrice) || 0) : 0,
              selling_price: row.isFreebie
                ? 0
                : row.sellingPrice !== ''
                ? Math.max(0, parseFloat(row.sellingPrice) || 0)
                : 0,
              min_price: row.isFreebie
                ? 0
                : row.minPrice !== ''
                ? Math.max(0, parseFloat(row.minPrice) || 0)
                : null,
              grade_origin: orig?.grade_origin === 'รอลงข้อมูลเพิ่มเติม' ? null : orig?.grade_origin ?? null,
              status: publishOnSave ? 'AVAILABLE' : 'PREP',
            };

            const res = await fetch(`/api/products?id=${row.id}`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            if (!res.ok) {
              const err = await res.json().catch(() => ({}));
              throw new Error(`${row.sku}: ${err.error || 'บันทึกไม่สำเร็จ'}`);
            }
            return {
              ...(orig as Product),
              ...payload,
            } as Product;
          })
        );

        updatedProducts.push(...results);
      }

      try {
        const saved = readSavedDraftMap();
        for (const u of updatedProducts) {
          delete saved[u.id];
        }
        if (Object.keys(saved).length === 0) {
          localStorage.removeItem(LS_PREP_QUICK_FILL_DRAFT);
        } else {
          localStorage.setItem(LS_PREP_QUICK_FILL_DRAFT, JSON.stringify(saved));
        }
      } catch {
        // ignore
      }

      onSaved(updatedProducts);
    } catch (err: any) {
      alert(err?.message || 'เกิดข้อผิดพลาดระหว่างบันทึก');
    } finally {
      setIsSaving(false);
      setSaveProgress('');
    }
  };

  return (
    <section className="space-y-4">
      {/* Top Action Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>กลับหน้าคลังหิน</span>
          </button>
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-1.5">
              <TableProperties className="w-4 h-4 text-purple-600" />
              <span>ตารางกรอกข้อมูลด่วน (PREP Quick Fill)</span>
            </h2>
            <p className="text-xs text-slate-500">
              กด <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 font-mono text-[10px]">Tab</kbd> เพื่อเลื่อนกรอกช่องถัดไปอย่างรวดเร็ว · หินฟรีใส่ทุน <span className="font-semibold text-emerald-700">0</span> ได้เลย
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleResetDraft}
            className="px-3 py-2 rounded-xl bg-white hover:bg-rose-50 text-slate-500 hover:text-rose-600 border border-slate-200 text-xs font-semibold cursor-pointer transition-colors"
            title="ล้างค่าที่กรอกค้างไว้"
          >
            ล้างค่าที่กรอกค้าง
          </button>

          <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={publishOnSave}
              onChange={(e) => setPublishOnSave(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <span>เปิดขายทันที (AVAILABLE)</span>
          </label>

          <button
            type="button"
            onClick={handleSaveAll}
            disabled={isSaving || selectedRows.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer transition-colors tabular-nums"
          >
            {isSaving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{saveProgress || 'กำลังบันทึก...'}</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>
                  {publishOnSave
                    ? `บันทึก & เปิดขาย (${selectedRows.length} ชิ้น)`
                    : `บันทึกฉบับร่าง (${selectedRows.length} ชิ้น)`}
                </span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Batch Apply Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 flex flex-wrap items-center gap-2.5">
        <span className="text-xs font-semibold text-slate-600 inline-flex items-center gap-1.5 pr-1">
          <Zap className="w-3.5 h-3.5 text-amber-500" />
          <span>กำหนดรวดเดียวให้แถวที่เลือก ({selectedRows.length}):</span>
        </span>

        <select
          value={batchLotId}
          onChange={(e) => setBatchLotId(e.target.value)}
          className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 outline-none focus:ring-2 focus:ring-purple-500"
        >
          <option value="">-- ล็อตนำเข้า --</option>
          <option value="__CLEAR__">ไม่ผูกล็อต</option>
          {lots.map((l) => (
            <option key={l.id} value={l.id}>
              {l.lot_code}
            </option>
          ))}
        </select>

        <select
          value={batchShape}
          onChange={(e) => setBatchShape(e.target.value)}
          className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 outline-none focus:ring-2 focus:ring-purple-500"
        >
          <option value="">-- ทรงหิน --</option>
          {shapes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} [{s.code}]
            </option>
          ))}
        </select>

        <select
          value={batchStoneType}
          onChange={(e) => setBatchStoneType(e.target.value)}
          className="px-2.5 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg text-slate-700 outline-none focus:ring-2 focus:ring-purple-500"
        >
          <option value="">-- ชนิดหิน --</option>
          {groupStoneTypes(stones).map((g) => (
            <optgroup key={g.group} label={g.label}>
              {g.items.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label} [{st.code}]
                </option>
              ))}
            </optgroup>
          ))}
        </select>

        <button
          type="button"
          onClick={applyBatchToSelected}
          disabled={selectedRows.length === 0 || (!batchLotId && !batchShape && !batchStoneType)}
          className="px-3 py-1.5 rounded-lg bg-purple-50 hover:bg-purple-100 disabled:opacity-40 text-purple-800 border border-purple-200 text-xs font-semibold cursor-pointer transition-colors"
        >
          ใช้กับที่เลือก
        </button>
      </div>

      {/* Column Visibility Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-slate-500 inline-flex items-center gap-1.5 mr-1">
          <Eye className="w-3.5 h-3.5 text-slate-400" />
          <span>แสดงคอลัมน์:</span>
        </span>
        {QUICK_FILL_COLUMNS.map((col) => {
          const isOn = visibleCols[col.key];
          return (
            <button
              key={col.key}
              type="button"
              onClick={() => toggleColumn(col.key)}
              aria-pressed={isOn}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium border cursor-pointer transition-colors ${
                isOn
                  ? 'bg-purple-50 border-purple-300 text-purple-800'
                  : 'bg-slate-50 border-slate-200 text-slate-400 hover:text-slate-600'
              }`}
            >
              {isOn ? (
                <Eye className="w-3 h-3 text-purple-600" />
              ) : (
                <EyeOff className="w-3 h-3 text-slate-400" />
              )}
              <span>{col.label}</span>
            </button>
          );
        })}
        {hiddenColCount > 0 && (
          <button
            type="button"
            onClick={() => setVisibleCols(DEFAULT_VISIBLE_COLS)}
            className="ml-auto px-2.5 py-1 rounded-full text-[11px] font-semibold text-purple-700 hover:bg-purple-50 cursor-pointer transition-colors"
          >
            แสดงทั้งหมด
          </button>
        )}
      </div>

      {/* Spreadsheet Table */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 w-9 text-center">
                  <input
                    type="checkbox"
                    checked={rows.length > 0 && selectedRows.length === rows.length}
                    onChange={(e) => toggleAll(e.target.checked)}
                    aria-label="เลือกทั้งหมด"
                    className="rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                  />
                </th>
                {visibleCols.photoSku && (
                  <th className="py-2.5 px-2.5 min-w-[225px]">รูป &amp; SKU</th>
                )}
                {visibleCols.lot && <th className="py-2.5 px-2 min-w-[135px]">Lot</th>}
                {visibleCols.shape && <th className="py-2.5 px-2 min-w-[140px]">ทรงหิน</th>}
                {visibleCols.stoneType && <th className="py-2.5 px-2 min-w-[145px]">ชนิดหิน</th>}
                {visibleCols.name && <th className="py-2.5 px-2 min-w-[180px]">ชื่อสินค้า</th>}
                {visibleCols.weight && <th className="py-2.5 px-2 min-w-[100px]">น้ำหนัก (g)</th>}
                {visibleCols.dimensions && <th className="py-2.5 px-2 min-w-[115px]">ไซส์ (cm)</th>}
                {visibleCols.costPrice && <th className="py-2.5 px-2 min-w-[115px]">ทุน (฿)</th>}
                {visibleCols.sellingPrice && <th className="py-2.5 px-2 min-w-[155px]">ขาย (฿)</th>}
                {visibleCols.minPrice && <th className="py-2.5 px-2 min-w-[115px]">ต่ำสุด (฿)</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((row) => {
                const isDup = duplicateSkuIds.has(row.id);
                const costNum = parseFloat(row.costPrice);
                const hasCost = row.costPrice !== '' && !isNaN(costNum) && costNum > 0;
                return (
                  <tr
                    key={row.id}
                    className={`transition-colors ${
                      row.selected ? 'bg-white hover:bg-slate-50/70' : 'bg-slate-50/60 opacity-60'
                    }`}
                  >
                    <td className="py-2.5 px-3 text-center align-middle">
                      <input
                        type="checkbox"
                        checked={row.selected}
                        onChange={(e) => updateRow(row.id, { selected: e.target.checked })}
                        aria-label={`เลือก ${row.sku}`}
                        className="rounded border-slate-300 text-purple-600 focus:ring-purple-500 cursor-pointer"
                      />
                    </td>

                    {visibleCols.photoSku && (
                    <td className="py-2.5 px-2.5 align-middle">
                      <div className="flex items-center gap-2.5">
                        {row.thumbnail ? (
                          <button
                            type="button"
                            onClick={() =>
                              row.thumbnail &&
                              setZoomedImage({ url: row.thumbnail, sku: row.sku })
                            }
                            aria-label={`ดูรูปขนาดใหญ่ของ ${row.sku}`}
                            title="คลิกเพื่อขยายดูรูปใหญ่"
                            className="w-20 h-20 rounded-xl overflow-hidden border border-slate-200 shrink-0 cursor-zoom-in hover:ring-2 hover:ring-purple-500 transition bg-slate-100"
                          >
                            <img
                              src={row.thumbnail}
                              alt={`รูปหิน ${row.sku}`}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ) : (
                          <div className="w-20 h-20 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                            <StoneShapeIcon shape={row.shape} className="w-6 h-6" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <input
                            type="text"
                            value={row.sku}
                            onChange={(e) =>
                              updateRow(row.id, {
                                sku: e.target.value.toUpperCase(),
                                skuManuallyEdited: true,
                              })
                            }
                            className={`w-full px-2 py-1 rounded-lg font-mono font-bold text-[11px] border outline-none focus:ring-2 ${
                              isDup
                                ? 'bg-rose-50 border-rose-400 text-rose-700 focus:ring-rose-400'
                                : 'bg-slate-50 border-slate-200 text-purple-800 focus:bg-white focus:ring-purple-500'
                            }`}
                          />
                          <span className="text-[10px] text-slate-400 font-mono block truncate">
                            เดิม: {row.originalSku}
                          </span>
                        </div>
                      </div>
                    </td>
                    )}

                    {visibleCols.lot && (
                    <td className="py-2 px-2 align-middle">
                      <select
                        value={row.lotId}
                        onChange={(e) => updateRow(row.id, { lotId: e.target.value })}
                        aria-label={`เลือก Lot ของ ${row.sku}`}
                        className={`w-full px-2 py-1.5 rounded-lg border text-xs font-medium outline-none focus:bg-white focus:ring-2 focus:ring-purple-500 ${
                          row.lotId
                            ? 'bg-purple-50/60 border-purple-200 text-purple-900'
                            : 'bg-slate-50 border-slate-200 text-slate-500'
                        }`}
                      >
                        <option value="">— ไม่ระบุ Lot —</option>
                        {lots.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.lot_code}
                          </option>
                        ))}
                      </select>
                    </td>
                    )}

                    {visibleCols.shape && (
                    <td className="py-2 px-2 align-middle">
                      <div className="flex items-center gap-1.5">
                        <StoneShapeIcon shape={row.shape} className="w-4 h-4 shrink-0" />
                        <select
                          value={row.shape}
                          onChange={(e) => updateRow(row.id, { shape: e.target.value }, true)}
                          className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                        >
                          {shapes.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.label} [{s.code}]
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    )}

                    {visibleCols.stoneType && (
                    <td className="py-2 px-2 align-middle">
                      <select
                        value={row.stoneType}
                        onChange={(e) => updateRow(row.id, { stoneType: e.target.value }, true)}
                        className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                      >
                        {groupStoneTypes(stones).map((g) => (
                          <optgroup key={g.group} label={g.label}>
                            {g.items.map((st) => (
                              <option key={st.id} value={st.id}>
                                {st.label} [{st.code}]
                              </option>
                            ))}
                          </optgroup>
                        ))}
                      </select>
                    </td>
                    )}

                    {visibleCols.name && (
                    <td className="py-2 px-2 align-middle">
                      <input
                        type="text"
                        value={row.name}
                        onChange={(e) =>
                          updateRow(row.id, {
                            name: e.target.value,
                            nameManuallyEdited: true,
                          })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900 focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                      />
                    </td>
                    )}

                    {visibleCols.weight && (
                    <td className="py-2 px-2 align-middle">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="g"
                        value={row.weight}
                        onFocus={(e) => {
                          if (e.target.value === '0') e.target.select();
                        }}
                        onChange={(e) => updateRow(row.id, { weight: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-900 tabular-nums focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                      />
                    </td>
                    )}

                    {visibleCols.dimensions && (
                    <td className="py-2 px-2 align-middle">
                      <input
                        type="text"
                        placeholder="เช่น 5x4x3"
                        value={row.dimensions}
                        onChange={(e) => updateRow(row.id, { dimensions: e.target.value })}
                        className="w-full px-2 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-medium text-slate-800 focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                      />
                    </td>
                    )}

                    {visibleCols.costPrice && (
                    <td className="py-2 px-2 align-middle">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        placeholder="0"
                        value={row.costPrice}
                        onFocus={(e) => {
                          if (e.target.value === '0') e.target.select();
                        }}
                        onChange={(e) => updateRow(row.id, { costPrice: e.target.value })}
                        className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-bold tabular-nums focus:bg-white focus:ring-2 outline-none ${
                          row.costPrice === '0'
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800 focus:ring-emerald-500'
                            : 'bg-slate-50 border-slate-200 text-slate-900 focus:ring-purple-500'
                        }`}
                      />
                    </td>
                    )}

                    {visibleCols.sellingPrice && (
                    <td className="py-2 px-2 align-middle">
                      <div className="space-y-1">
                        <input
                          type="number"
                          step="any"
                          min="0"
                          disabled={row.isFreebie}
                          placeholder="0"
                          value={row.isFreebie ? '0' : row.sellingPrice}
                          onFocus={(e) => {
                            if (e.target.value === '0') e.target.select();
                          }}
                          onChange={(e) => updateRow(row.id, { sellingPrice: e.target.value })}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-bold text-purple-800 tabular-nums focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none disabled:bg-emerald-50 disabled:text-emerald-700"
                        />
                        {hasCost && !row.isFreebie && (
                          <div className="flex items-center gap-1">
                            {[2, 2.5, 3].map((m) => (
                              <button
                                key={m}
                                type="button"
                                tabIndex={-1}
                                onClick={() => applyMarkup(row.id, m)}
                                className="px-1.5 py-0.5 rounded bg-purple-50 hover:bg-purple-100 text-purple-700 text-[10px] font-semibold cursor-pointer transition-colors"
                              >
                                ×{m}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                    )}

                    {visibleCols.minPrice && (
                    <td className="py-2 px-2 align-middle">
                      <input
                        type="number"
                        step="any"
                        min="0"
                        disabled={row.isFreebie}
                        placeholder="0"
                        value={row.isFreebie ? '0' : row.minPrice}
                        onFocus={(e) => {
                          if (e.target.value === '0') e.target.select();
                        }}
                        onChange={(e) => updateRow(row.id, { minPrice: e.target.value })}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-semibold text-amber-800 tabular-nums focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none disabled:bg-slate-100"
                      />
                    </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {zoomedImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`ภาพขนาดใหญ่ ${zoomedImage.sku}`}
          onClick={() => setZoomedImage(null)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-2xl w-full bg-white rounded-2xl overflow-hidden shadow-2xl border border-slate-200"
          >
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 bg-slate-50">
              <span className="font-mono text-xs font-bold text-slate-800">
                {zoomedImage.sku}
              </span>
              <button
                type="button"
                onClick={() => setZoomedImage(null)}
                className="px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200 transition"
              >
                ปิด (Esc)
              </button>
            </div>
            <div className="bg-slate-950 flex items-center justify-center p-4 max-h-[75vh]">
              <img
                src={zoomedImage.url}
                alt={`รูปหิน ${zoomedImage.sku}`}
                className="max-w-full max-h-[68vh] object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
