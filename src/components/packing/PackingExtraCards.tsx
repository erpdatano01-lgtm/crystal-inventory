'use client';

import React, { useMemo, useState } from 'react';
import {
  Box,
  Check,
  Expand,
  Gem,
  Gift,
  Layers,
  Minus,
  Package,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { Product } from '@/types';
import { formatUnitCost } from '@/lib/inventoryService';

export type ExtraCatalogTab = 'STONE_FREEBIE' | 'GIFT_NON_STONE' | 'STAND';

interface ExtraItemsCardPickerProps {
  orderNo: string;
  orderTotalCost: number;
  catalog: Record<ExtraCatalogTab, Product[]>;
  allProducts: Product[];
  isSaving: boolean;
  onConfirmAdd: (items: Array<{ product: Product; qty: number }>) => Promise<void>;
}

const TAB_META: Record<
  ExtraCatalogTab,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  STONE_FREEBIE: { label: 'หินของแถม', icon: Gem },
  GIFT_NON_STONE: { label: 'ของแถม', icon: Gift },
  STAND: { label: 'ขาตั้ง', icon: Layers },
};

export function ExtraItemsCardPicker({
  orderNo,
  orderTotalCost,
  catalog,
  allProducts,
  isSaving,
  onConfirmAdd,
}: ExtraItemsCardPickerProps) {
  const [expandedInline, setExpandedInline] = useState(false);
  const [showFullModal, setShowFullModal] = useState(false);
  const [activeTab, setActiveTab] = useState<ExtraCatalogTab>('STONE_FREEBIE');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedQtys, setSelectedQtys] = useState<Record<string, number>>({});

  const filteredList = useMemo(() => {
    const list = catalog[activeTab] || [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.stone_type || '').toLowerCase().includes(q)
    );
  }, [catalog, activeTab, searchQuery]);

  const summary = useMemo(() => {
    let count = 0;
    let totalCost = 0;
    const list: Array<{ product: Product; qty: number }> = [];
    for (const [pid, qty] of Object.entries(selectedQtys)) {
      if (qty > 0) {
        const prod = allProducts.find((p) => p.id === pid);
        if (prod) {
          count += qty;
          totalCost += (Number(prod.cost_price) || 0) * qty;
          list.push({ product: prod, qty });
        }
      }
    }
    return { count, totalCost, list };
  }, [selectedQtys, allProducts]);

  const adjustQty = (product: Product, delta: number) => {
    const maxQty = Math.max(0, Number(product.qty_on_hand) || 0);
    setSelectedQtys((prev) => {
      const nextVal = Math.min(maxQty, Math.max(0, (prev[product.id] || 0) + delta));
      const next = { ...prev };
      if (nextVal === 0) {
        delete next[product.id];
      } else {
        next[product.id] = nextVal;
      }
      return next;
    });
  };

  const handleSubmit = async () => {
    if (summary.list.length === 0 || isSaving) return;
    await onConfirmAdd(summary.list);
    setSelectedQtys({});
    setShowFullModal(false);
  };

  const renderCard = (item: Product, compact: boolean) => {
    const qty = selectedQtys[item.id] || 0;
    const maxQty = Number(item.qty_on_hand) || 0;
    const isSelected = qty > 0;
    const TabIcon = TAB_META[activeTab].icon;

    return (
      <div
        key={item.id}
        role="button"
        tabIndex={0}
        onClick={() => {
          if (qty === 0 && maxQty > 0) adjustQty(item, 1);
        }}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && qty === 0 && maxQty > 0) {
            e.preventDefault();
            adjustQty(item, 1);
          }
        }}
        className={`group rounded-xl border transition text-left flex flex-col justify-between gap-2 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-900 ${
          compact ? 'p-2' : 'p-2.5'
        } ${
          isSelected
            ? 'bg-emerald-50/70 border-emerald-500 ring-1 ring-emerald-500/30'
            : 'bg-white border-zinc-200 hover:border-zinc-400'
        }`}
      >
        <div className="flex items-start gap-2">
          <div
            className={`${
              compact ? 'w-11 h-11' : 'w-14 h-14'
            } rounded-lg bg-zinc-100 border border-zinc-200/80 overflow-hidden shrink-0 flex items-center justify-center relative`}
          >
            {item.r2_thumbnail_url ? (
              <img
                src={item.r2_thumbnail_url}
                alt={item.name}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            ) : (
              <TabIcon className="w-4 h-4 text-zinc-400" />
            )}
            {isSelected && (
              <span className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-emerald-600 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {qty}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold text-zinc-900 line-clamp-2 leading-snug">
              {item.name}
            </p>
            <div className="flex items-center justify-between gap-1 mt-0.5">
              <span className="text-[10px] font-mono text-zinc-500 truncate">{item.sku}</span>
              <span className="text-[10px] text-zinc-500 shrink-0 tabular-nums">
                เหลือ {maxQty}
              </span>
            </div>
          </div>
        </div>

        <div
          className="flex items-center justify-between gap-1.5 pt-1.5 border-t border-zinc-100"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="text-[10px] font-medium text-zinc-600 tabular-nums">
            ฿{formatUnitCost(item.cost_price)}
          </span>

          {qty === 0 ? (
            <button
              type="button"
              disabled={maxQty <= 0}
              onClick={() => adjustQty(item, 1)}
              className="px-2 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-900 hover:text-white text-zinc-700 text-[10px] font-semibold transition flex items-center gap-0.5 disabled:opacity-40"
            >
              <Plus className="w-3 h-3" />
              <span>เลือก</span>
            </button>
          ) : (
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={`ลดจำนวน ${item.name}`}
                onClick={() => adjustQty(item, -1)}
                className="w-6 h-6 rounded-md bg-white border border-zinc-200 hover:bg-zinc-100 text-zinc-700 flex items-center justify-center transition"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="min-w-[1.25rem] text-center text-[11px] font-bold text-emerald-800 tabular-nums">
                {qty}
              </span>
              <button
                type="button"
                aria-label={`เพิ่มจำนวน ${item.name}`}
                disabled={qty >= maxQty}
                onClick={() => adjustQty(item, 1)}
                className="w-6 h-6 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center transition disabled:opacity-40"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setExpandedInline((v) => !v)}
            className="flex items-center gap-2 text-left min-w-0"
          >
            <div className="w-7 h-7 rounded-lg bg-white border border-zinc-200 flex items-center justify-center text-zinc-700 shrink-0">
              <Gift className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <span className="text-xs font-semibold text-zinc-900 block truncate">
                เพิ่มของแถม / ขาตั้งลงกล่อง
              </span>
              <span className="text-[11px] text-zinc-500 tabular-nums block">
                ต้นทุนบิล ฿{Number(orderTotalCost || 0).toLocaleString()}
              </span>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {summary.count > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-semibold tabular-nums">
                เลือก {summary.count}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                setExpandedInline(true);
                setShowFullModal(true);
              }}
              className="p-1.5 rounded-lg bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:border-zinc-300 transition"
              title="ขยายดูแบบเต็มจอ"
              aria-label="ขยายหน้าต่างเลือกของแถมและขาตั้ง"
            >
              <Expand className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Category Tabs (Always clickable to open inline mini-cards directly) */}
        <div className="grid grid-cols-3 gap-1.5">
          {(['STONE_FREEBIE', 'GIFT_NON_STONE', 'STAND'] as ExtraCatalogTab[]).map((tab) => {
            const Icon = TAB_META[tab].icon;
            const active = expandedInline && activeTab === tab;
            const count = catalog[tab]?.length || 0;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => {
                  if (expandedInline && activeTab === tab) {
                    setExpandedInline(false);
                  } else {
                    setActiveTab(tab);
                    setExpandedInline(true);
                  }
                }}
                className={`py-1.5 px-2 rounded-xl border text-[11px] font-medium flex items-center justify-center gap-1 transition ${
                  active
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{TAB_META[tab].label}</span>
                <span
                  className={`text-[10px] tabular-nums ${
                    active ? 'text-zinc-300' : 'text-zinc-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Inline Mini-Card Grid with Photos */}
        {expandedInline && (
          <div className="space-y-2.5 pt-1">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ค้นหาชื่อ, SKU หรือหมวด..."
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-zinc-200 rounded-xl focus:outline-none focus:border-zinc-900"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="ล้างคำค้นหา"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {filteredList.length === 0 ? (
              <div className="py-6 text-center text-xs text-zinc-400 bg-white rounded-xl border border-dashed border-zinc-200">
                ไม่พบรายการคงเหลือในหมวดนี้
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-0.5">
                {filteredList.map((item) => renderCard(item, true))}
              </div>
            )}

            {summary.count > 0 && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200">
                <div className="text-[11px] text-zinc-700 tabular-nums">
                  <span className="font-semibold text-zinc-900">{summary.count} ชิ้น</span>
                  <span className="text-zinc-400 mx-1">·</span>
                  <span className="text-rose-700 font-medium">
                    +฿{summary.totalCost.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedQtys({})}
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-[11px] font-medium text-zinc-600 hover:bg-zinc-100"
                  >
                    ล้าง
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={handleSubmit}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold transition disabled:opacity-50"
                  >
                    {isSaving ? 'กำลังบันทึก...' : 'เพิ่มลงกล่อง'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Expanded Full-View Card Picker Modal */}
      {showFullModal && (
        <div
          onClick={() => setShowFullModal(false)}
          className="fixed inset-0 z-50 bg-zinc-950/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-2xl sm:rounded-2xl max-w-3xl w-full border border-zinc-200 shadow-2xl overflow-hidden flex flex-col max-h-[88dvh]"
          >
            <div className="px-5 py-4 border-b border-zinc-200 flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base font-semibold text-zinc-900">
                  เลือกของแถม &amp; ขาตั้งลงกล่อง
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  บิล {orderNo} · ตัดสต็อกและคำนวณต้นทุนเข้าบิลให้อัตโนมัติ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFullModal(false)}
                aria-label="ปิดหน้าต่าง"
                className="p-2 rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-zinc-100 space-y-2.5 shrink-0 bg-zinc-50/50">
              <div className="grid grid-cols-3 gap-2">
                {(['STONE_FREEBIE', 'GIFT_NON_STONE', 'STAND'] as ExtraCatalogTab[]).map((tab) => {
                  const Icon = TAB_META[tab].icon;
                  const active = activeTab === tab;
                  return (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveTab(tab)}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition flex items-center justify-center gap-1.5 ${
                        active
                          ? 'bg-zinc-900 text-white border-zinc-900'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>
                        {TAB_META[tab].label} ({catalog[tab]?.length || 0})
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหา SKU, ชื่อรายการ หรือหมวดหมู่..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-zinc-200 bg-white text-sm focus:outline-none focus:border-zinc-900"
                />
              </div>
            </div>

            <div className="p-5 overflow-y-auto flex-1 bg-[#fafafa]">
              {filteredList.length === 0 ? (
                <div className="py-12 text-center text-zinc-400 text-sm">
                  ไม่มีรายการคงเหลือในหมวดนี้
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {filteredList.map((item) => renderCard(item, false))}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 bg-white border-t border-zinc-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="text-xs font-medium text-zinc-600 tabular-nums">
                เลือกแล้ว{' '}
                <span className="font-semibold text-zinc-900">{summary.count} ชิ้น</span>
                <span className="mx-1.5 text-zinc-300">·</span>
                ต้นทุนเพิ่ม{' '}
                <span className="font-semibold text-rose-700">
                  +฿{summary.totalCost.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowFullModal(false)}
                  className="px-4 py-2 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={isSaving || summary.count === 0}
                  onClick={handleSubmit}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-40 transition"
                >
                  {isSaving ? 'กำลังบันทึก...' : 'ยืนยันใส่ลงกล่อง'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

interface PackagingCardsPickerProps {
  boxes: Product[];
  accessories: Product[];
  selectedQtys: Record<string, number>;
  selectedCount: number;
  selectedTotalCost: number;
  deducted: boolean;
  onToggleBox: (boxId: string) => void;
  onAdjustAccessory: (productId: string, delta: number) => void;
}

export function PackagingCardsPicker({
  boxes,
  accessories,
  selectedQtys,
  selectedCount,
  selectedTotalCost,
  deducted,
  onToggleBox,
  onAdjustAccessory,
}: PackagingCardsPickerProps) {
  const [showAccessories, setShowAccessories] = useState(true);

  return (
    <div className="rounded-2xl border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5">
          <Box className="w-3.5 h-3.5 text-zinc-600" />
          <span>แพ็คเกจจิ้งที่ใช้</span>
        </span>
        <span className="text-[11px] font-medium text-zinc-700 bg-white border border-zinc-200 px-2 py-0.5 rounded-full tabular-nums">
          {selectedCount} ชิ้น · ฿{selectedTotalCost.toFixed(2)}
        </span>
      </div>

      {/* Boxes: Visual Mini-Cards */}
      {boxes.length > 0 && (
        <div className="space-y-1.5">
          <span className="text-[11px] font-medium text-zinc-500 block">กล่องพัสดุ</span>
          <div className="grid grid-cols-2 gap-2">
            {boxes.map((b) => {
              const active = (selectedQtys[b.id] || 0) > 0;
              const outOfStock = (b.qty_on_hand || 0) <= 0;
              const shortName = b.name
                .replace('กล่องไปรษณีย์ฝาชน ', '')
                .replace('กล่องไทยโทน ', '');
              return (
                <button
                  key={b.id}
                  type="button"
                  disabled={outOfStock || deducted}
                  onClick={() => onToggleBox(b.id)}
                  className={`p-2 rounded-xl border text-left transition flex items-center gap-2 disabled:opacity-40 ${
                    active
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-white text-zinc-800 border-zinc-200 hover:border-zinc-400'
                  }`}
                >
                  <div className="w-10 h-10 rounded-lg bg-zinc-100 border border-zinc-200/60 overflow-hidden shrink-0 flex items-center justify-center relative">
                    {b.r2_thumbnail_url ? (
                      <img
                        src={b.r2_thumbnail_url}
                        alt={shortName}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Package className="w-4 h-4 text-zinc-400" />
                    )}
                    {active && (
                      <span className="absolute inset-0 bg-zinc-900/45 flex items-center justify-center">
                        <Check className="w-4 h-4 text-white stroke-[3]" />
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-semibold truncate">{shortName}</div>
                    <div
                      className={`text-[10px] mt-0.5 tabular-nums ${
                        active ? 'text-zinc-300' : 'text-zinc-500'
                      }`}
                    >
                      เหลือ {b.qty_on_hand} · ฿{formatUnitCost(b.cost_price)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Accessories (Cards, Zip Bags, Seal Bags): Visual Mini-Cards */}
      {accessories.length > 0 && (
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setShowAccessories((v) => !v)}
            className="w-full flex items-center justify-between text-[11px] font-medium text-zinc-500 hover:text-zinc-800"
          >
            <span>การ์ดขอบคุณ &amp; ถุงซิป/ถุงฝากาว ({accessories.length})</span>
            <span>{showAccessories ? 'ซ่อน' : 'แสดง'}</span>
          </button>

          {showAccessories && (
            <div className="grid grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-0.5">
              {accessories.map((acc) => {
                const qty = selectedQtys[acc.id] || 0;
                const maxQty = Number(acc.qty_on_hand) || 0;
                const isSelected = qty > 0;
                return (
                  <div
                    key={acc.id}
                    className={`p-2 rounded-xl border transition flex flex-col justify-between gap-1.5 ${
                      isSelected
                        ? 'bg-white border-zinc-900'
                        : 'bg-white border-zinc-200'
                    }`}
                  >
                    <div className="flex items-start gap-2">
                      <div className="w-9 h-9 rounded-lg bg-zinc-100 border border-zinc-200/80 overflow-hidden shrink-0 flex items-center justify-center">
                        {acc.r2_thumbnail_url ? (
                          <img
                            src={acc.r2_thumbnail_url}
                            alt={acc.name}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <Box className="w-3.5 h-3.5 text-zinc-400" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[11px] font-medium text-zinc-900 line-clamp-2 leading-tight">
                          {acc.name}
                        </p>
                        <p className="text-[10px] text-zinc-400 tabular-nums mt-0.5">
                          เหลือ {maxQty} · ฿{formatUnitCost(acc.cost_price)}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-zinc-100">
                      <span className="text-[10px] font-mono text-zinc-400 truncate">
                        {acc.sku}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          aria-label={`ลดจำนวน ${acc.name}`}
                          disabled={qty <= 0 || deducted}
                          onClick={() => onAdjustAccessory(acc.id, -1)}
                          className="w-5 h-5 rounded-md bg-zinc-100 hover:bg-zinc-200 text-zinc-700 flex items-center justify-center disabled:opacity-30"
                        >
                          <Minus className="w-2.5 h-2.5" />
                        </button>
                        <span className="min-w-[1.1rem] text-center font-mono font-semibold text-[11px] tabular-nums">
                          {qty}
                        </span>
                        <button
                          type="button"
                          aria-label={`เพิ่มจำนวน ${acc.name}`}
                          disabled={deducted || qty >= maxQty}
                          onClick={() => onAdjustAccessory(acc.id, 1)}
                          className="w-5 h-5 rounded-md bg-zinc-900 hover:bg-zinc-700 text-white flex items-center justify-center disabled:opacity-30"
                        >
                          <Plus className="w-2.5 h-2.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {deducted && (
        <div className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1.5 rounded-xl flex items-center gap-1.5">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>ตัดสต็อกแพ็คเกจจิ้งของกล่องนี้เรียบร้อยแล้ว</span>
        </div>
      )}
    </div>
  );
}
