'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import SoldOutSash from '@/components/SoldOutSash';
import { fetchProducts, isNonStoneFreebie, formatUnitCost } from '@/lib/inventoryService';
import { Product, ProductStatus } from '@/types';
import {
  Gift,
  PackageCheck,
  Search,
  LayoutGrid,
  List,
  Sparkles,
  DollarSign,
  Plus,
  Minus,
  Eye,
  Pencil,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Layers,
  ArrowRight,
  Save,
  Receipt,
  FileText,
} from 'lucide-react';

interface FreebieOrder {
  id: string;
  orderNumber: number;
  title: string;
  shortTitle: string;
  amount: number;
  itemCount: number;
  files: string;
  vendor: string;
  receiptUrls: string[];
  skus: string[];
}

const FREEBIE_ORDERS: FreebieOrder[] = [
  {
    id: 'ORDER-1',
    orderNumber: 1,
    title: 'ของแถมคริสต์มาส & โมเดลแมว DIY (Shopee รวม 3 หน้า 1/3, 2/3, 3/3)',
    shortTitle: 'บิล 1: โมเดลแมว & คริสต์มาส DIY (฿981 • 20 ชิ้น)',
    amount: 981,
    itemCount: 20,
    files: 'File 25, 26, 27',
    vendor: 'Shopee (YunoShop, KKON, แมวญี่ปุ่น)',
    receiptUrls: [
      'https://pub-711c228c01bd46028816ac394ae8af33.r2.dev/receipts/2026-11/order_25.jpg',
      'https://pub-711c228c01bd46028816ac394ae8af33.r2.dev/receipts/2026-11/order_26.jpg',
      'https://pub-711c228c01bd46028816ac394ae8af33.r2.dev/receipts/2026-11/order_27.jpg',
    ],
    skus: [
      'GIFT-SANTA-001', 'GIFT-SANTA-002', 'GIFT-SANTA-003', 'GIFT-SANTA-004', 'GIFT-SANTA-005',
      'GIFT-CAT-001', 'GIFT-CAT-002', 'GIFT-CAT-003', 'GIFT-CAT-004', 'GIFT-CAT-005',
      'GIFT-CAT-006', 'GIFT-CAT-007', 'GIFT-CAT-008', 'GIFT-CAT-009', 'GIFT-CAT-010',
      'GIFT-CAT-011', 'GIFT-CAT-012', 'GIFT-CAT-013', 'GIFT-CAT-014', 'GIFT-CAT-015',
    ],
  },
  {
    id: 'ORDER-2',
    orderNumber: 2,
    title: 'แม่เหล็กสโนว์แมน & ต้นคริสต์มาสหมี (Shopee รวม 2 หน้า 1/2, 2/2)',
    shortTitle: 'บิล 2: แม่เหล็กติดตู้เย็นคริสต์มาส (฿315 • 5 รหัส / 26 ชิ้น)',
    amount: 315,
    itemCount: 5,
    files: 'File 23, 24',
    vendor: 'Shopee (Guofu Studio)',
    receiptUrls: [
      'https://pub-711c228c01bd46028816ac394ae8af33.r2.dev/receipts/2026-11/order_23.jpg',
      'https://pub-711c228c01bd46028816ac394ae8af33.r2.dev/receipts/2026-11/order_24.jpg',
    ],
    skus: [
      'GIFT-MAG-001',
      'GIFT-MAG-005', 'GIFT-MAG-006', 'GIFT-MAG-007', 'GIFT-MAG-008',
    ],
  },
  {
    id: 'ORDER-3',
    orderNumber: 3,
    title: 'ฟิกเกอร์โมเดลแมวจิ๋วเรซิ่น (NEKO HEAL JAI)',
    shortTitle: 'บิล 3: โมเดลแมวจิ๋วเรซิ่น NEKO (฿319 • 6 ชิ้น)',
    amount: 319,
    itemCount: 6,
    files: 'File 20',
    vendor: 'Shopee (NEKO HEAL JAI)',
    receiptUrls: [
      'https://pub-711c228c01bd46028816ac394ae8af33.r2.dev/receipts/2026-11/order_20.jpg',
    ],
    skus: [
      'GIFT-NEKO-001', 'GIFT-NEKO-002', 'GIFT-NEKO-003',
      'GIFT-NEKO-004', 'GIFT-NEKO-005', 'GIFT-NEKO-006',
    ],
  },
];

function getOrderForItem(sku: string): FreebieOrder | undefined {
  return FREEBIE_ORDERS.find((o) => o.skus.includes(sku));
}

export default function FreebiesPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  // Active Order info
  const activeOrder = useMemo(
    () => FREEBIE_ORDERS.find((o) => o.id === selectedOrderId) || null,
    [selectedOrderId]
  );

  // Detail Modal
  const [activeModalItem, setActiveModalItem] = useState<Product | null>(null);

  // Edit Modal
  const [editingItem, setEditingItem] = useState<Product | null>(null);
  const [editForm, setEditForm] = useState<Partial<Product>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Updating quantity state
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const data = await fetchProducts();
        setProducts(data);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  // Filter non-stone freebies and gift packaging items (Shopee models, magnets, bags, accessories)
  // Real stones belong in the Stone Warehouse (/products)
  const freebieList = useMemo(() => {
    return products.filter((p) => isNonStoneFreebie(p));
  }, [products]);

  // Categories
  const categories = useMemo(() => {
    const set = new Set<string>();
    freebieList.forEach((p) => {
      if (p.stone_type) set.add(p.stone_type);
    });
    return Array.from(set).sort();
  }, [freebieList]);

  // Filtered List
  const filteredList = useMemo(() => {
    return freebieList.filter((item) => {
      // Filter by Order (from Expenses)
      if (selectedOrderId !== 'ALL') {
        const order = FREEBIE_ORDERS.find((o) => o.id === selectedOrderId);
        if (order && !order.skus.includes(item.sku)) {
          return false;
        }
      }

      // Search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchSku = item.sku.toLowerCase().includes(q);
        const matchName = item.name.toLowerCase().includes(q);
        const matchCat = item.stone_type?.toLowerCase().includes(q) || false;
        if (!matchSku && !matchName && !matchCat) return false;
      }
      // Category
      if (selectedCategory !== 'ALL' && item.stone_type !== selectedCategory) {
        return false;
      }
      return true;
    });
  }, [freebieList, searchQuery, selectedCategory, selectedOrderId]);

  // Summary KPI metrics
  const totalUnits = useMemo(() => {
    return freebieList.reduce((sum, item) => sum + (Number(item.qty_on_hand) || 0), 0);
  }, [freebieList]);

  const totalCostValue = useMemo(() => {
    return freebieList.reduce(
      (sum, item) => sum + (Number(item.cost_price) || 0) * (Number(item.qty_on_hand) || 0),
      0
    );
  }, [freebieList]);

  const inStockCount = useMemo(() => {
    return freebieList.filter((item) => (Number(item.qty_on_hand) || 0) > 0).length;
  }, [freebieList]);

  // Quick Quantity Changer (+1 / -1) and sync AVAILABLE/SOLD status with /orders
  const handleQuickQtyChange = async (item: Product, delta: number) => {
    const newQty = Math.max(0, (Number(item.qty_on_hand) || 0) + delta);
    const nextStatus: ProductStatus = newQty === 0 ? 'SOLD' : 'AVAILABLE';
    setUpdatingId(item.id);
    try {
      const res = await fetch(`/api/products?id=${item.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qty_on_hand: newQty, status: nextStatus }),
      });
      if (!res.ok) throw new Error('Update failed');
      setProducts((prev) =>
        prev.map((p) => (p.id === item.id ? { ...p, qty_on_hand: newQty, status: nextStatus } : p))
      );
    } catch (err: any) {
      alert('เกิดข้อผิดพลาดในการปรับจำนวน: ' + err.message);
    } finally {
      setUpdatingId(null);
    }
  };

  const openEditModal = (item: Product) => {
    setEditingItem(item);
    setEditForm({
      sku: item.sku,
      name: item.name,
      stone_type: item.stone_type,
      cost_price: item.cost_price,
      qty_on_hand: item.qty_on_hand,
      storage_location: item.storage_location,
    });
    setActiveModalItem(null);
  };

  const handleEditSave = async () => {
    if (!editingItem) return;
    const safeCost = Math.max(0, Number(editForm.cost_price) || 0);
    const safeQty = Math.max(0, Number(editForm.qty_on_hand) || 0);
    const nextStatus: ProductStatus = safeQty === 0 ? 'SOLD' : 'AVAILABLE';
    const payload = {
      ...editForm,
      cost_price: safeCost,
      qty_on_hand: safeQty,
      status: nextStatus,
    };
    setIsSaving(true);
    try {
      const res = await fetch(`/api/products?id=${editingItem.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Update failed');
      setProducts((prev) =>
        prev.map((p) => (p.id === editingItem.id ? { ...p, ...payload } : p))
      );
      setEditingItem(null);
    } catch (err: any) {
      alert('เกิดข้อผิดพลาดในการบันทึก: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-16 bg-[#fafafa] md:pl-64 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-0">
      <Navbar />

      <main className="max-w-7xl w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-5 flex-1">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-5 border-b border-zinc-200">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900">
              คลังของแถม
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 mt-0.5 tabular-nums">
              {freebieList.length} รายการ · คงเหลือ {totalUnits.toLocaleString()} ชิ้น
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/products"
              className="px-3.5 py-2 rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200 text-zinc-700 font-semibold text-xs transition-colors flex items-center gap-1.5"
            >
              <span>คลังหินขาย</span>
              <ArrowRight className="w-3.5 h-3.5 text-zinc-400" />
            </Link>
            <Link
              href="/products/new?mode=freebie"
              className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-semibold text-xs transition-colors flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>ลงของแถมใหม่</span>
            </Link>
          </div>
        </div>

        {/* 4 Summary KPI Strip */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          <div className="p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
              <span>รายการของแถม</span>
              <Gift className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            </div>
            <div className="mt-2.5">
              <div className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 tabular-nums">
                {freebieList.length}
              </div>
              <span className="text-[11px] text-slate-500 mt-0.5 block tabular-nums">
                พร้อมแจก {inStockCount} · หมด {freebieList.length - inStockCount}
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
              <span>จำนวนชิ้นคงเหลือ</span>
              <Layers className="w-3.5 h-3.5 text-teal-600 shrink-0" />
            </div>
            <div className="mt-2.5">
              <div className="text-xl sm:text-2xl font-bold tracking-tight text-teal-700 tabular-nums">
                {totalUnits.toLocaleString()} ชิ้น
              </div>
              <span className="text-[11px] text-slate-500 mt-0.5 block">
                รวมโมเดล ฟิกเกอร์ และแม่เหล็ก
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
              <span>มูลค่าต้นทุนสต็อก</span>
              <DollarSign className="w-3.5 h-3.5 text-purple-600 shrink-0" />
            </div>
            <div className="mt-2.5">
              <div className="text-xl sm:text-2xl font-bold tracking-tight text-purple-700 tabular-nums">
                ฿{Math.round(totalCostValue).toLocaleString()}
              </div>
              <span className="text-[11px] text-slate-500 mt-0.5 block">
                คำนวณจากทุนบิล Shopee
              </span>
            </div>
          </div>

          <div className="p-4 sm:p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">
              <span>หมวดหมู่ของแถม</span>
              <Sparkles className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            </div>
            <div className="mt-2.5">
              <div className="text-xl sm:text-2xl font-bold tracking-tight text-amber-700 tabular-nums">
                {categories.length} หมวด
              </div>
              <span className="text-[11px] text-slate-500 mt-0.5 block">
                โมเดล, ฟิกเกอร์, แม่เหล็กติดตู้เย็น
              </span>
            </div>
          </div>
        </div>

        {/* Filter Bar & Search */}
        <div className="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200 space-y-4">
          {/* Order Filter Dropdown */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-50 text-emerald-700">
                <Receipt className="w-4 h-4" />
              </div>
              <div>
                <span className="text-xs font-bold text-slate-800 block">
                  เลือกดูตามบิลคำสั่งซื้อ (3 รายการค่าใช้จ่าย)
                </span>
                <span className="text-[11px] text-slate-400 block">
                  กรองเฉพาะของแถมที่นำเข้าในแต่ละบิล Shopee
                </span>
              </div>
            </div>

            <div className="w-full sm:w-80">
              <select
                value={selectedOrderId}
                onChange={(e) => {
                  setSelectedOrderId(e.target.value);
                  setSelectedCategory('ALL');
                }}
                className="w-full px-3 py-2 text-xs font-semibold rounded-xl bg-slate-50 border border-slate-300 text-slate-800 focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none transition shadow-2xs"
              >
                <option value="ALL">📑 ดูทั้งหมด ({freebieList.length} รายการ)</option>
                {FREEBIE_ORDERS.map((ord) => (
                  <option key={ord.id} value={ord.id}>
                    {ord.shortTitle}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Active Order Details Banner */}
          {activeOrder && (
            <div className="p-4 rounded-2xl bg-gradient-to-r from-emerald-50 via-teal-50/60 to-cyan-50/40 border border-emerald-200/90 flex flex-col md:flex-row md:items-center justify-between gap-3 animate-in fade-in duration-200">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-emerald-600 text-white">
                    บิล #{activeOrder.orderNumber}
                  </span>
                  <span className="text-xs font-bold text-slate-800">
                    {activeOrder.title}
                  </span>
                </div>
                <div className="text-[11px] text-slate-600 flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>ร้าน: <strong className="text-slate-700">{activeOrder.vendor}</strong></span>
                  <span>ไฟล์: <strong className="text-slate-700">{activeOrder.files}</strong></span>
                  <span>ยอดบิล: <strong className="text-emerald-700">฿{activeOrder.amount.toLocaleString()}</strong></span>
                  <span>จำนวนของในบิล: <strong className="text-emerald-700">{activeOrder.itemCount} รายการ</strong></span>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {activeOrder.receiptUrls.map((url, idx) => (
                  <a
                    key={url}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold rounded-xl bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100/60 transition shadow-2xs"
                  >
                    <FileText className="w-3.5 h-3.5 text-emerald-600" />
                    ดูสลิปบิล {activeOrder.receiptUrls.length > 1 ? `#${idx + 1}` : ''}
                  </a>
                ))}
                <button
                  type="button"
                  onClick={() => setSelectedOrderId('ALL')}
                  className="px-2.5 py-1.5 text-[11px] font-bold text-slate-500 hover:text-slate-800 transition"
                >
                  ✕ ล้างตัวกรอง
                </button>
              </div>
            </div>
          )}

          {/* Category Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
            <button
              onClick={() => setSelectedCategory('ALL')}
              className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition whitespace-nowrap shadow-xs ${
                selectedCategory === 'ALL'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              ทั้งหมด ({freebieList.length})
            </button>
            {categories.map((cat) => {
              const count = freebieList.filter((p) => p.stone_type === cat).length;
              return (
                <button
                  key={cat}
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-1.5 text-xs font-bold rounded-xl transition whitespace-nowrap shadow-xs ${
                    selectedCategory === cat
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>

          {/* Search & Layout toggle */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1 border-t border-slate-100">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="ค้นหารหัส SKU หรือชื่อของแถม..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-emerald-500 outline-none"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 justify-end">
              <div className="flex items-center bg-slate-100 p-0.5 rounded-xl border border-slate-200">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-lg text-xs transition ${
                    viewMode === 'grid'
                      ? 'bg-white text-emerald-800 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="มุมมองการ์ด"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-lg text-xs transition ${
                    viewMode === 'table'
                      ? 'bg-white text-emerald-800 shadow-xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                  title="มุมมองตาราง"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Product List */}
        {loading ? (
          <div className="p-16 text-center text-slate-400 bg-white rounded-3xl border border-slate-200/80 shadow-sm">
            <div className="w-8 h-8 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
            <p className="text-xs font-semibold text-slate-600">กำลังโหลดคลังของแถม...</p>
          </div>
        ) : filteredList.length === 0 ? (
          <div className="p-16 text-center text-slate-400 bg-white rounded-3xl border border-slate-200/80 shadow-sm space-y-2">
            <Gift className="w-12 h-12 mx-auto text-emerald-300" />
            <p className="text-sm font-semibold text-slate-700">ไม่พบรายการของแถมในหมวดนี้</p>
            <p className="text-xs text-slate-400">ลองล้างคำค้นหาหรือเลือกหมวดหมู่อื่น</p>
          </div>
        ) : viewMode === 'grid' ? (
          /* Grid View */
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {filteredList.map((item) => {
              const isOutOfStock = (Number(item.qty_on_hand) || 0) <= 0;
              const isProp = item.sku?.startsWith('PROP') || item.grade_origin === '[PROP]' || item.stone_type?.includes('พร็อพ');
              return (
                <div
                  key={item.id}
                  onClick={() => setActiveModalItem(item)}
                  className={`bg-white rounded-2xl border border-zinc-200 hover:border-zinc-300 transition overflow-hidden flex flex-col justify-between cursor-pointer ${
                    isOutOfStock ? 'opacity-65' : ''
                  }`}
                >
                  <div>
                    {/* Thumbnail */}
                    <div className="relative aspect-square w-full bg-zinc-100 overflow-hidden">
                      {item.r2_thumbnail_url ? (
                        <img
                          src={item.r2_thumbnail_url}
                          alt={item.name}
                          className={`w-full h-full object-contain p-2 ${
                            isOutOfStock ? 'grayscale-[35%] opacity-75' : ''
                          }`}
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-zinc-300">
                          {isProp ? <Sparkles className="w-10 h-10 text-zinc-300" /> : <Gift className="w-10 h-10" />}
                        </div>
                      )}
                      {isOutOfStock && <SoldOutSash label="หมดแล้ว" />}
                      {/* SKU Badge */}
                      <div className="absolute top-2 left-2 bg-zinc-900/80 text-white text-[9px] font-mono font-medium px-2 py-0.5 rounded-md">
                        {item.sku}
                      </div>

                      {/* Stock Status Badge */}
                      {!isOutOfStock && (
                        <div className="absolute top-2 right-2 text-[10px] font-medium px-2 py-0.5 rounded-md bg-white/90 text-zinc-700 border border-zinc-200">
                          เหลือ {item.qty_on_hand}
                        </div>
                      )}
                    </div>

                    {/* Content */}
                    <div className="p-3 sm:p-3.5 space-y-1.5">
                      <h4
                        className={`font-bold text-xs sm:text-sm line-clamp-2 leading-tight transition ${
                          isProp
                            ? 'text-slate-800 group-hover:text-indigo-800'
                            : 'text-slate-800 group-hover:text-emerald-800'
                        }`}
                        title={item.name}
                      >
                        {item.name}
                      </h4>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {isProp ? (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200">
                            📸 พร็อพ
                          </span>
                        ) : (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                            🎁 ของแถม
                          </span>
                        )}
                        {(() => {
                          const order = getOrderForItem(item.sku);
                          if (!order) return null;
                          return (
                            <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200">
                              🧾 บิล {order.orderNumber}
                            </span>
                          );
                        })()}
                        <p className="text-[10px] text-slate-400 truncate">
                          {item.stone_type}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Footer & Quick Stock Adjuster */}
                  <div
                    className="p-3 pt-0 border-t border-slate-100 mt-2 flex items-center justify-between gap-1 text-xs"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div>
                      <span className="text-[10px] text-slate-400 block leading-none">
                        {item.sku?.startsWith('GIFT-BAG-') ? 'ทุน / ใบ' : 'ทุน'}
                      </span>
                      <strong className={`${isProp ? 'text-indigo-700' : 'text-emerald-700'} font-bold text-xs sm:text-sm`}>
                        ฿{formatUnitCost(item.cost_price)}
                      </strong>
                    </div>

                    {/* + / - buttons */}
                    <div className="flex items-center gap-1 bg-slate-100 rounded-xl p-0.5 border border-slate-200">
                      <button
                        type="button"
                        disabled={updatingId === item.id || isOutOfStock}
                        onClick={() => handleQuickQtyChange(item, -1)}
                        className="p-1 text-slate-600 hover:text-rose-600 rounded-lg hover:bg-white transition disabled:opacity-30"
                        title="ลดสต็อก 1 ชิ้น (แจกแล้ว)"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono text-xs font-bold px-1 min-w-[20px] text-center text-slate-800">
                        {item.qty_on_hand}
                      </span>
                      <button
                        type="button"
                        disabled={updatingId === item.id}
                        onClick={() => handleQuickQtyChange(item, 1)}
                        className="p-1 text-slate-600 hover:text-emerald-600 rounded-lg hover:bg-white transition"
                        title="เพิ่มสต็อก 1 ชิ้น"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Table View */
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase font-bold text-[10px] tracking-wider border-b border-slate-100">
                  <tr>
                    <th className="py-3 px-4">รูปภาพ</th>
                    <th className="py-3 px-4">รหัส SKU</th>
                    <th className="py-3 px-4">ชื่อสินค้า / อุปกรณ์</th>
                    <th className="py-3 px-4">บิลคำสั่งซื้อ</th>
                    <th className="py-3 px-4">ประเภท / หมวดหมู่</th>
                    <th className="py-3 px-4 text-right">ต้นทุนต่อชิ้น</th>
                    <th className="py-3 px-4 text-center">จำนวนคงเหลือ</th>
                    <th className="py-3 px-4 text-center">จัดการ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredList.map((item) => {
                    const isProp = item.sku?.startsWith('PROP') || item.grade_origin === '[PROP]' || item.stone_type?.includes('พร็อพ');
                    const order = getOrderForItem(item.sku);
                    return (
                      <tr
                        key={item.id}
                        onClick={() => setActiveModalItem(item)}
                        className="hover:bg-slate-50/80 transition cursor-pointer"
                      >
                        <td className="py-2.5 px-4">
                          {item.r2_thumbnail_url ? (
                            <img
                              src={item.r2_thumbnail_url}
                              alt={item.name}
                              className="w-10 h-10 rounded-xl object-contain bg-slate-100 border border-slate-200"
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400">
                              <Gift className="w-4 h-4" />
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-bold">
                          {isProp ? (
                            <span className="inline-flex items-center gap-1 text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg text-[11px]">
                              📸 {item.sku}
                            </span>
                          ) : (
                            <span className="text-slate-800">{item.sku}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-slate-800 max-w-xs truncate">
                          {item.name}
                        </td>
                        <td className="py-2.5 px-4">
                          {order ? (
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200"
                              title={order.title}
                            >
                              🧾 บิล {order.orderNumber}
                            </span>
                          ) : (
                            <span className="text-slate-300 text-xs">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center gap-1.5">
                            {isProp ? (
                              <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-1.5 py-0.5 rounded border border-indigo-200">
                                📸 พร็อพ
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                                🎁 ของแถม
                              </span>
                            )}
                            <span className="text-slate-500">{item.stone_type}</span>
                          </div>
                        </td>
                        <td className={`py-2.5 px-4 text-right font-bold ${isProp ? 'text-indigo-700' : 'text-emerald-700'}`}>
                          ฿{formatUnitCost(item.cost_price)}
                          {item.sku?.startsWith('GIFT-BAG-') && <span className="text-[10px] text-slate-400 block font-normal">/ ใบ</span>}
                        </td>
                        <td className="py-2.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1 bg-slate-100 rounded-xl p-0.5 border border-slate-200">
                            <button
                              type="button"
                              onClick={() => handleQuickQtyChange(item, -1)}
                              className="p-1 text-slate-600 hover:text-rose-600 rounded-lg hover:bg-white transition"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-mono text-xs font-bold px-1 min-w-[20px] text-center">
                              {item.qty_on_hand}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleQuickQtyChange(item, 1)}
                              className="p-1 text-slate-600 hover:text-emerald-600 rounded-lg hover:bg-white transition"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-center" onClick={(e) => e.stopPropagation()}>
                          <button
                            onClick={() => openEditModal(item)}
                            className="p-1.5 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                            title="แก้ไข"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Detail Modal */}
        {activeModalItem && (
          <div
            onClick={() => setActiveModalItem(null)}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl relative space-y-4 cursor-default"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <span className={`font-mono text-xs font-bold px-2.5 py-0.5 rounded-lg ${
                    activeModalItem.sku?.startsWith('PROP') || activeModalItem.grade_origin === '[PROP]' || activeModalItem.stone_type?.includes('พร็อพ')
                      ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}>
                    {activeModalItem.sku}
                  </span>
                  {activeModalItem.sku?.startsWith('PROP') || activeModalItem.grade_origin === '[PROP]' || activeModalItem.stone_type?.includes('พร็อพ') ? (
                    <span className="text-xs font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded-lg flex items-center gap-1">
                      <span>📸 พร็อพถ่ายรูป & ตกแต่งฉาก</span>
                    </span>
                  ) : (
                    <span className="text-xs text-slate-400">
                      {activeModalItem.stone_type}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => setActiveModalItem(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Image Preview */}
              <div className="w-full aspect-square bg-slate-50 rounded-2xl overflow-hidden border border-slate-200 flex items-center justify-center p-4">
                {activeModalItem.r2_thumbnail_url ? (
                  <img
                    src={activeModalItem.r2_thumbnail_url}
                    alt={activeModalItem.name}
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <Gift className="w-12 h-12 text-slate-300" />
                )}
              </div>

              <div>
                <h3 className="font-bold text-slate-900 text-base leading-snug">
                  {activeModalItem.name}
                </h3>
                <div className="flex items-center justify-between mt-3 text-sm">
                  <span className="text-slate-500">
                    {activeModalItem.sku?.startsWith('GIFT-BAG-') ? 'ต้นทุนต่อใบ:' : 'ต้นทุนต่อชิ้น:'}
                  </span>
                  <strong className={`${
                    activeModalItem.sku?.startsWith('PROP') || activeModalItem.grade_origin === '[PROP]' || activeModalItem.stone_type?.includes('พร็อพ')
                      ? 'text-indigo-700'
                      : 'text-emerald-700'
                  } font-extrabold text-base`}>
                    ฿{formatUnitCost(activeModalItem.cost_price)}
                  </strong>
                </div>
                <div className="flex items-center justify-between mt-1 text-sm">
                  <span className="text-slate-500">คงเหลือในสต็อก:</span>
                  <strong className="text-slate-900 font-bold font-mono">
                    {activeModalItem.qty_on_hand} {activeModalItem.sku?.startsWith('GIFT-BAG-') ? 'ใบ' : 'ชิ้น'}
                  </strong>
                </div>
                {activeModalItem.storage_location && (
                  <div className="flex items-center justify-between mt-1 text-sm">
                    <span className="text-slate-500">ตำแหน่งจัดเก็บ:</span>
                    <span className="text-slate-700 font-medium">
                      {activeModalItem.storage_location}
                    </span>
                  </div>
                )}

                {/* Associated Expense Order Info */}
                {(() => {
                  const order = getOrderForItem(activeModalItem.sku);
                  if (!order) return null;
                  return (
                    <div className="mt-3 p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-800 flex items-center gap-1.5">
                          <Receipt className="w-3.5 h-3.5 text-emerald-600" />
                          บิลคำสั่งซื้อ #{order.orderNumber} (ในค่าใช้จ่าย)
                        </span>
                        <span className="font-bold text-emerald-700">฿{order.amount.toLocaleString()}</span>
                      </div>
                      <p className="text-slate-600 text-[11px] font-medium leading-relaxed">
                        {order.title}
                      </p>
                      <div className="text-[10px] text-slate-500">
                        ร้าน: <strong>{order.vendor}</strong> • หลักฐาน: <strong>{order.files}</strong>
                      </div>
                      <div className="flex items-center gap-2 pt-1 flex-wrap">
                        {order.receiptUrls.map((url, idx) => (
                          <a
                            key={url}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-800 underline"
                          >
                            <FileText className="w-3 h-3" />
                            ดูสลิปบิล {order.receiptUrls.length > 1 ? `#${idx + 1}` : ''}
                          </a>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  onClick={() => openEditModal(activeModalItem)}
                  className="px-4 py-2 text-xs font-bold rounded-xl bg-blue-600 text-white hover:bg-blue-700 transition flex items-center gap-1.5"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>แก้ไขข้อมูล</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Edit Modal */}
        {editingItem && (
          <div
            onClick={() => setEditingItem(null)}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 cursor-pointer"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl p-6 max-w-md w-full shadow-2xl relative space-y-4 cursor-default"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h4 className="font-bold text-slate-900 text-sm">แก้ไขรายการของแถม</h4>
                <button
                  onClick={() => setEditingItem(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3 text-xs">
                <div>
                  <label className="font-semibold text-slate-600 block mb-1">ชื่อของแถม</label>
                  <input
                    type="text"
                    value={editForm.name || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-semibold text-slate-600 block mb-1">ต้นทุน (฿)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0"
                      value={editForm.cost_price === undefined || editForm.cost_price === null ? '' : editForm.cost_price}
                      onFocus={(e) => { if (e.target.value === '0') e.target.select(); }}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setEditForm((f) => ({
                          ...f,
                          cost_price: raw === '' ? undefined : parseFloat(raw),
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:ring-2 focus:ring-emerald-500 font-bold text-emerald-700"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-600 block mb-1">จำนวนคงเหลือ</label>
                    <input
                      type="number"
                      min="0"
                      placeholder="0"
                      value={editForm.qty_on_hand === undefined || editForm.qty_on_hand === null ? '' : editForm.qty_on_hand}
                      onFocus={(e) => { if (e.target.value === '0') e.target.select(); }}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setEditForm((f) => ({
                          ...f,
                          qty_on_hand: raw === '' ? undefined : parseInt(raw, 10),
                        }));
                      }}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:ring-2 focus:ring-emerald-500 font-mono font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="font-semibold text-slate-600 block mb-1">หมวดหมู่</label>
                  <input
                    type="text"
                    value={editForm.stone_type || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, stone_type: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingItem(null)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleEditSave}
                  disabled={isSaving}
                  className="px-5 py-2 text-xs font-bold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'กำลังบันทึก...' : 'บันทึก'}</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
