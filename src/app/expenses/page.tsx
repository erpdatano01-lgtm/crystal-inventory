'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import ImageUploader from '@/components/ImageUploader';
import {
  fetchExpenses,
  fetchStockLots,
  fetchProducts,
  createExpenseWithOptionalLot,
  deleteExpense,
  resetTestData,
} from '@/lib/inventoryService';
import {
  Expense,
  StockLot,
  Product,
  ExpenseCategory,
  EXPENSE_CATEGORIES_CONFIG,
} from '@/types';
import {
  Receipt,
  PlusCircle,
  Calendar,
  Layers,
  FolderOpen,
  ExternalLink,
  Eye,
  X,
  Sparkles,
  CheckCircle2,
  DollarSign,
  Scale,
  Trash2,
  FileSpreadsheet,
  Pencil,
  Save,
  ChevronLeft,
  ChevronRight,
  ScanLine,
} from 'lucide-react';
import GoogleSheetsModal from '@/components/GoogleSheetsModal';

function parseReceiptUrls(raw?: string | null): string[] {
  if (!raw) return [];
  if (raw.startsWith('[') && raw.endsWith(']')) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch {}
  }
  return raw.split(',').map((s) => s.trim()).filter(Boolean);
}

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [lots, setLots] = useState<StockLot[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [showSheetsModal, setShowSheetsModal] = useState(false);
  
  // Multi-image Lightbox state
  const [lightboxImages, setLightboxImages] = useState<string[]>([]);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  const openLightbox = (urls: string[] | string, initialIdx = 0) => {
    const list = Array.isArray(urls) ? urls : parseReceiptUrls(urls);
    if (list.length > 0) {
      setLightboxImages(list);
      setLightboxIndex(Math.max(0, Math.min(initialIdx, list.length - 1)));
    }
  };

  const closeLightbox = () => {
    setLightboxImages([]);
    setLightboxIndex(0);
  };

  const setSelectedReceiptUrl = (url: string | null) => {
    if (url) openLightbox(url);
    else closeLightbox();
  };

  // Edit Expense state
  const [activeDetailExpense, setActiveDetailExpense] = useState<Expense | null>(null);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [editForm, setEditForm] = useState<Partial<Expense>>({});
  const [isSaving, setIsSaving] = useState(false);

  // Form states
  const [expenseDate, setExpenseDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [category, setCategory] = useState<ExpenseCategory>('STOCK_LOT');
  const [title, setTitle] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('โอนเงิน (Mobile Banking)');
  const [driveDocUrl, setDriveDocUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [receiptImages, setReceiptImages] = useState<string[]>([]);

  // Special STOCK_LOT auto lot creation
  const [autoCreateLot, setAutoCreateLot] = useState(true);
  const [lotCode, setLotCode] = useState('');
  const [totalWeightGrams, setTotalWeightGrams] = useState('');
  const [driveLotFolderUrl, setDriveLotFolderUrl] = useState('');
  const [lotNotes, setLotNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Auto-generate lot code helper
  const generateLotCode = () => {
    const now = new Date();
    const yyyymm = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const prefix = `LOT-${yyyymm}-`;

    const existingNums = lots
      .filter((l) => l.lot_code.startsWith(prefix))
      .map((l) => parseInt(l.lot_code.replace(prefix, ''), 10))
      .filter((n) => !isNaN(n));

    const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
    return `${prefix}${String(nextNum).padStart(2, '0')}`;
  };

  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        const [e, l, p] = await Promise.all([
          fetchExpenses(),
          fetchStockLots(),
          fetchProducts(),
        ]);
        setExpenses(e);
        setLots(l);
        setProducts(p);
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const handleDeleteExpense = async (id: string, title: string) => {
    if (!confirm(`ยืนยันการลบรายการค่าใช้จ่าย "${title}"?`)) {
      return;
    }
    const ok = await deleteExpense(id);
    if (ok) {
      setExpenses((prev) => prev.filter((e) => e.id !== id));
      alert('ลบรายการค่าใช้จ่ายเรียบร้อยแล้ว');
    } else {
      alert('เกิดข้อผิดพลาดในการลบรายการ');
    }
  };

  const openEditModal = (expense: Expense) => {
    setEditingExpense(expense);
    setEditForm({
      expense_date: expense.expense_date,
      category: expense.category,
      title: expense.title,
      vendor_name: expense.vendor_name,
      total_amount: expense.total_amount,
      payment_method: expense.payment_method,
      r2_receipt_url: expense.r2_receipt_url,
      drive_doc_url: expense.drive_doc_url,
      notes: expense.notes,
    });
    setActiveDetailExpense(null);
  };

  const handleEditSave = async () => {
    if (!editingExpense) return;
    setIsSaving(true);
    try {
      const res = await fetch(`/api/expenses?id=${editingExpense.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editForm),
      });
      if (!res.ok) throw new Error('Update failed');
      setExpenses((prev) =>
        prev.map((e) => (e.id === editingExpense.id ? { ...e, ...editForm } as Expense : e))
      );
      setEditingExpense(null);
      alert('แก้ไขรายการค่าใช้จ่ายเรียบร้อยแล้ว ✓');
    } catch {
      alert('เกิดข้อผิดพลาดในการแก้ไขค่าใช้จ่าย');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetTestExpenses = async () => {
    if (!confirm('⚠️ คำเตือน: คุณต้องการ "ล้างประวัติค่าใช้จ่ายและล็อตทดสอบทั้งหมด" ใช่หรือไม่?')) {
      return;
    }
    const ok = await resetTestData('expenses');
    if (ok) {
      setExpenses([]);
      setLots([]);
      alert('ล้างข้อมูลค่าใช้จ่ายและล็อตทดสอบเรียบร้อยแล้ว');
    } else {
      alert('เกิดข้อผิดพลาดในการล้างข้อมูล');
    }
  };

  // Update suggested lot code when opening form or category changes
  useEffect(() => {
    if (category === 'STOCK_LOT') {
      setLotCode(generateLotCode());
    }
  }, [category, lots]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !totalAmount) {
      alert('กรุณาระบุชื่อรายการและยอดเงิน');
      return;
    }

    const numAmount = parseFloat(totalAmount) || 0;
    setIsSubmitting(true);

    try {
      const payload: Parameters<typeof createExpenseWithOptionalLot>[0] = {
        expense: {
          expense_date: expenseDate,
          category,
          title: title.trim(),
          vendor_name: vendorName.trim() || null,
          total_amount: numAmount,
          payment_method: paymentMethod || null,
          r2_receipt_url: receiptImages.length > 0 ? receiptImages.join(',') : null,
          drive_doc_url: driveDocUrl.trim() || null,
          notes: notes.trim() || null,
        },
      };

      if (category === 'STOCK_LOT' && autoCreateLot && lotCode.trim()) {
        payload.createLot = {
          lot_code: lotCode.trim(),
          total_weight_grams: totalWeightGrams ? parseFloat(totalWeightGrams) : undefined,
          drive_lot_folder_url: driveLotFolderUrl.trim() || undefined,
          notes: lotNotes.trim() || undefined,
        };
      }

      const result = await createExpenseWithOptionalLot(payload);

      setExpenses((prev) => [result.expense, ...prev]);
      if (result.lot) {
        setLots((prev) => [result.lot!, ...prev]);
      }

      // Reset
      setTitle('');
      setVendorName('');
      setTotalAmount('');
      setDriveDocUrl('');
      setNotes('');
      setReceiptImages([]);
      setTotalWeightGrams('');
      setDriveLotFolderUrl('');
      setLotNotes('');
      setShowAddForm(false);
      alert('บันทึกค่าใช้จ่าย' + (result.lot ? ` และเปิดล็อต ${result.lot.lot_code} เรียบร้อย!` : ' สำเร็จ!'));
    } catch (err: any) {
      console.error(err);
      alert('เกิดข้อผิดพลาด: ' + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Calculation of categorized totals
  const stoneExpenseSum = useMemo(() => {
    return expenses
      .filter((e) => e.category === 'STOCK_LOT')
      .reduce((sum, e) => sum + Number(e.total_amount || 0), 0);
  }, [expenses]);

  const packagingExpenseSum = useMemo(() => {
    return expenses
      .filter((e) => e.category === 'PACKAGING' || e.category === 'SHIPPING')
      .reduce((sum, e) => sum + Number(e.total_amount || 0), 0);
  }, [expenses]);

  const freebieExpenseSum = useMemo(() => {
    return expenses
      .filter((e) => e.category === 'FREEBIE_GIFT')
      .reduce((sum, e) => sum + Number(e.total_amount || 0), 0);
  }, [expenses]);

  const otherOperatingSum = useMemo(() => {
    return expenses
      .filter((e) => e.category !== 'STOCK_LOT' && e.category !== 'PACKAGING' && e.category !== 'SHIPPING' && e.category !== 'FREEBIE_GIFT')
      .reduce((sum, e) => sum + Number(e.total_amount || 0), 0);
  }, [expenses]);

  const totalExpenseSum = useMemo(() => {
    return expenses.reduce((sum, e) => sum + Number(e.total_amount || 0), 0);
  }, [expenses]);

  // Tab filter & search state
  const [selectedCategoryTab, setSelectedCategoryTab] = useState<'ALL' | 'STOCK_LOT' | 'PACKAGING' | 'FREEBIE_GIFT' | 'OTHER'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredExpenses = useMemo(() => {
    return expenses.filter((e) => {
      // Tab filter
      if (selectedCategoryTab === 'STOCK_LOT' && e.category !== 'STOCK_LOT') return false;
      if (selectedCategoryTab === 'PACKAGING' && e.category !== 'PACKAGING' && e.category !== 'SHIPPING') return false;
      if (selectedCategoryTab === 'FREEBIE_GIFT' && e.category !== 'FREEBIE_GIFT') return false;
      if (selectedCategoryTab === 'OTHER' && (e.category === 'STOCK_LOT' || e.category === 'PACKAGING' || e.category === 'SHIPPING' || e.category === 'FREEBIE_GIFT')) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const titleMatch = e.title.toLowerCase().includes(q);
        const vendorMatch = e.vendor_name?.toLowerCase().includes(q) || false;
        const notesMatch = e.notes?.toLowerCase().includes(q) || false;
        return titleMatch || vendorMatch || notesMatch;
      }
      return true;
    });
  }, [expenses, selectedCategoryTab, searchQuery]);

  const filteredSum = useMemo(() => {
    return filteredExpenses.reduce((sum, e) => sum + Number(e.total_amount || 0), 0);
  }, [filteredExpenses]);

  return (
    <div className="min-h-screen flex flex-col pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-16 bg-[#fafafa] md:pl-64 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-0">
      <Navbar />

      <main className="max-w-7xl w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-5 flex-1">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
              ค่าใช้จ่าย &amp; ล็อตนำเข้า
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 tabular-nums">
              ยอดรวมทั้งหมด <strong className="font-semibold text-slate-900">฿{totalExpenseSum.toLocaleString()}</strong>
            </p>
          </div>

          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end flex-wrap">
            <button
              type="button"
              onClick={() => setShowSheetsModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 font-semibold text-xs cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
              title="ดึงข้อมูลค่าใช้จ่ายและล็อตหินไปแสดงผลบน Google Sheets"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500" />
              <span>Sheets</span>
            </button>

            <Link
              href="/expenses/intake"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 font-semibold text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
              title="อัปโหลดรูปใบเสร็จ แกะรายการ และนำเข้าสต็อกแบบนับชิ้น"
            >
              <ScanLine className="w-3.5 h-3.5 text-purple-600" />
              <span>สแกนบิลเข้าสต็อก</span>
            </Link>

            <button
              type="button"
              onClick={() => setShowAddForm(!showAddForm)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>{showAddForm ? 'ปิดแบบฟอร์ม' : 'บันทึกค่าใช้จ่าย'}</span>
            </button>
          </div>
        </div>

        {/* 5-Column Category Filter & Cost Summary Strip */}
        <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {/* Card 1: Stock Lots */}
          <button
            type="button"
            onClick={() => setSelectedCategoryTab(selectedCategoryTab === 'STOCK_LOT' ? 'ALL' : 'STOCK_LOT')}
            className={`p-4 text-left cursor-pointer transition-colors flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500 ${
              selectedCategoryTab === 'STOCK_LOT'
                ? 'bg-slate-900 text-white'
                : 'hover:bg-slate-50 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className={`text-xs font-semibold ${selectedCategoryTab === 'STOCK_LOT' ? 'text-slate-300' : 'text-slate-500'}`}>
                ต้นทุนหิน (Stone)
              </span>
              <Layers className={`w-3.5 h-3.5 shrink-0 ${selectedCategoryTab === 'STOCK_LOT' ? 'text-purple-300' : 'text-purple-600'}`} />
            </div>
            <div className="mt-2.5">
              <div className={`text-lg sm:text-xl font-bold tracking-tight tabular-nums ${selectedCategoryTab === 'STOCK_LOT' ? 'text-white' : 'text-slate-900'}`}>
                ฿{stoneExpenseSum.toLocaleString()}
              </div>
              <span className={`text-[11px] mt-0.5 block tabular-nums ${selectedCategoryTab === 'STOCK_LOT' ? 'text-slate-300' : 'text-slate-500'}`}>
                {expenses.filter((e) => e.category === 'STOCK_LOT').length} ล็อต
              </span>
            </div>
          </button>

          {/* Card 2: Packaging & Shipping */}
          <button
            type="button"
            onClick={() => setSelectedCategoryTab(selectedCategoryTab === 'PACKAGING' ? 'ALL' : 'PACKAGING')}
            className={`p-4 text-left cursor-pointer transition-colors flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500 ${
              selectedCategoryTab === 'PACKAGING'
                ? 'bg-slate-900 text-white'
                : 'hover:bg-slate-50 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className={`text-xs font-semibold ${selectedCategoryTab === 'PACKAGING' ? 'text-slate-300' : 'text-slate-500'}`}>
                แพ็คเกจจิ้ง &amp; ส่ง
              </span>
              <Receipt className={`w-3.5 h-3.5 shrink-0 ${selectedCategoryTab === 'PACKAGING' ? 'text-amber-300' : 'text-amber-600'}`} />
            </div>
            <div className="mt-2.5">
              <div className={`text-lg sm:text-xl font-bold tracking-tight tabular-nums ${selectedCategoryTab === 'PACKAGING' ? 'text-white' : 'text-amber-700'}`}>
                ฿{packagingExpenseSum.toLocaleString()}
              </div>
              <span className={`text-[11px] mt-0.5 block tabular-nums ${selectedCategoryTab === 'PACKAGING' ? 'text-slate-300' : 'text-slate-500'}`}>
                {expenses.filter((e) => e.category === 'PACKAGING' || e.category === 'SHIPPING').length} รายการ
              </span>
            </div>
          </button>

          {/* Card 3: Freebie Gifts */}
          <button
            type="button"
            onClick={() => setSelectedCategoryTab(selectedCategoryTab === 'FREEBIE_GIFT' ? 'ALL' : 'FREEBIE_GIFT')}
            className={`p-4 text-left cursor-pointer transition-colors flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500 ${
              selectedCategoryTab === 'FREEBIE_GIFT'
                ? 'bg-slate-900 text-white'
                : 'hover:bg-slate-50 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className={`text-xs font-semibold ${selectedCategoryTab === 'FREEBIE_GIFT' ? 'text-slate-300' : 'text-slate-500'}`}>
                ของแถมลูกค้า
              </span>
              <Sparkles className={`w-3.5 h-3.5 shrink-0 ${selectedCategoryTab === 'FREEBIE_GIFT' ? 'text-emerald-300' : 'text-emerald-600'}`} />
            </div>
            <div className="mt-2.5">
              <div className={`text-lg sm:text-xl font-bold tracking-tight tabular-nums ${selectedCategoryTab === 'FREEBIE_GIFT' ? 'text-white' : 'text-emerald-700'}`}>
                ฿{freebieExpenseSum.toLocaleString()}
              </div>
              <span className={`text-[11px] mt-0.5 block tabular-nums ${selectedCategoryTab === 'FREEBIE_GIFT' ? 'text-slate-300' : 'text-slate-500'}`}>
                {expenses.filter((e) => e.category === 'FREEBIE_GIFT').length} รายการ
              </span>
            </div>
          </button>

          {/* Card 4: Props & Tools */}
          <button
            type="button"
            onClick={() => setSelectedCategoryTab(selectedCategoryTab === 'OTHER' ? 'ALL' : 'OTHER')}
            className={`p-4 text-left cursor-pointer transition-colors flex flex-col justify-between focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500 ${
              selectedCategoryTab === 'OTHER'
                ? 'bg-slate-900 text-white'
                : 'hover:bg-slate-50 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className={`text-xs font-semibold ${selectedCategoryTab === 'OTHER' ? 'text-slate-300' : 'text-slate-500'}`}>
                พรอพ &amp; อื่นๆ
              </span>
              <Sparkles className={`w-3.5 h-3.5 shrink-0 ${selectedCategoryTab === 'OTHER' ? 'text-slate-300' : 'text-slate-500'}`} />
            </div>
            <div className="mt-2.5">
              <div className={`text-lg sm:text-xl font-bold tracking-tight tabular-nums ${selectedCategoryTab === 'OTHER' ? 'text-white' : 'text-slate-800'}`}>
                ฿{otherOperatingSum.toLocaleString()}
              </div>
              <span className={`text-[11px] mt-0.5 block tabular-nums ${selectedCategoryTab === 'OTHER' ? 'text-slate-300' : 'text-slate-500'}`}>
                {expenses.filter((e) => e.category !== 'STOCK_LOT' && e.category !== 'PACKAGING' && e.category !== 'SHIPPING' && e.category !== 'FREEBIE_GIFT').length} รายการ
              </span>
            </div>
          </button>

          {/* Card 5: All Total */}
          <button
            type="button"
            onClick={() => setSelectedCategoryTab('ALL')}
            className={`p-4 text-left cursor-pointer transition-colors flex flex-col justify-between col-span-2 sm:col-span-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-purple-500 ${
              selectedCategoryTab === 'ALL'
                ? 'bg-slate-900 text-white'
                : 'hover:bg-slate-50 text-slate-900'
            }`}
          >
            <div className="flex items-center justify-between gap-2 w-full">
              <span className={`text-xs font-semibold ${selectedCategoryTab === 'ALL' ? 'text-slate-300' : 'text-slate-500'}`}>
                รวมทุกหมวด
              </span>
              <DollarSign className={`w-3.5 h-3.5 shrink-0 ${selectedCategoryTab === 'ALL' ? 'text-rose-400' : 'text-rose-600'}`} />
            </div>
            <div className="mt-2.5">
              <div className={`text-lg sm:text-xl font-bold tracking-tight tabular-nums ${selectedCategoryTab === 'ALL' ? 'text-rose-400' : 'text-rose-600'}`}>
                ฿{totalExpenseSum.toLocaleString()}
              </div>
              <span className={`text-[11px] mt-0.5 block tabular-nums ${selectedCategoryTab === 'ALL' ? 'text-slate-300' : 'text-slate-500'}`}>
                ทั้งหมด {expenses.length} รายการ
              </span>
            </div>
          </button>
        </div>

        {/* Add Expense & Auto Lot Form */}
        {showAddForm && (
          <form
            onSubmit={handleSubmit}
            className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 space-y-5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-purple-100 text-purple-700 rounded-xl">
                  <Receipt className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">
                    แบบฟอร์มบันทึกค่าใช้จ่าย
                  </h3>
                  <p className="text-xs text-slate-500">
                    บันทึกข้อมูลลงตาราง expenses พร้อมฟีเจอร์สร้างล็อตสต็อกอัตโนมัติ
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="p-1.5 text-slate-400 hover:text-slate-600 rounded-lg hover:bg-slate-100 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Row 1: Date, Category, Total Amount */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  วันที่เกิดค่าใช้จ่าย (expense_date) *
                </label>
                <input
                  type="date"
                  required
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  หมวดหมู่ค่าใช้จ่าย (category) *
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none font-semibold text-purple-900"
                >
                  {Object.entries(EXPENSE_CATEGORIES_CONFIG).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ยอดเงินรวม (total_amount) บาท *
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  placeholder="0.00"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none font-bold text-rose-600"
                />
              </div>
            </div>

            {/* Row 2: Title & Vendor */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ชื่อรายการ / วัตถุประสงค์ (title) *
                </label>
                <input
                  type="text"
                  required
                  placeholder="เช่น ซื้อก้อนผลึกอเมทิสต์และซิทรินนำเข้าบราซิล ล็อตประจำเดือน"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  ผู้รับเงิน / ร้านค้า (vendor_name)
                </label>
                <input
                  type="text"
                  placeholder="เช่น Minas Gerais Gems, Shopee, ไปรษณีย์ไทย"
                  value={vendorName}
                  onChange={(e) => setVendorName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                />
              </div>
            </div>

            {/* Row 3: Payment method, Google Drive Doc URL */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  วิธีการชำระเงิน (payment_method)
                </label>
                <input
                  type="text"
                  placeholder="เช่น โอนเงินผ่านธนาคาร, บัตรเครดิต, พร้อมเพย์"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                />
              </div>
            </div>

            {/* SPECIAL FEATURE: STOCK_LOT AUTO CREATION */}
            {category === 'STOCK_LOT' && (
              <div className="p-5 bg-gradient-to-br from-purple-50/90 to-indigo-50/80 border-2 border-purple-200 rounded-3xl space-y-4">
                <div className="flex items-center justify-between">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoCreateLot}
                      onChange={(e) => setAutoCreateLot(e.target.checked)}
                      className="w-4 h-4 text-purple-600 rounded focus:ring-purple-500"
                    />
                    <span className="font-bold text-sm text-purple-900 flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-purple-600" />
                      สร้างรหัส Lot สินค้าอัตโนมัติ (บันทึกลงตาราง stock_lots พร้อมกันทันที)
                    </span>
                  </label>
                  <span className="text-xs text-purple-700 font-semibold px-2.5 py-0.5 rounded-full bg-purple-100">
                    Stock Lot Feature
                  </span>
                </div>

                {autoCreateLot && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        รหัส Lot สินค้า (lot_code) *
                      </label>
                      <input
                        type="text"
                        required
                        value={lotCode}
                        onChange={(e) => setLotCode(e.target.value)}
                        className="w-full px-3 py-2 text-base sm:text-sm bg-white border border-purple-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-mono font-bold text-purple-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1 flex items-center gap-1">
                        <Scale className="w-3.5 h-3.5 text-slate-500" />
                        น้ำหนักรวมทั้งล็อต (กรัม)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        placeholder="เช่น 4850"
                        value={totalWeightGrams}
                        onChange={(e) => setTotalWeightGrams(e.target.value)}
                        className="w-full px-3 py-2 text-base sm:text-sm bg-white border border-purple-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Receipt Image Upload (R2 folder: receipts) */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl">
              <ImageUploader
                images={receiptImages}
                onChange={setReceiptImages}
                maxFiles={1}
                folder="receipts"
                label="อัปโหลดรูปสลิป / ใบเสร็จ (r2_receipt_url) - ย่อเป็น WebP ขึ้น R2 อัตโนมัติ"
              />
            </div>

            {/* Notes */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                หมายเหตุเพิ่มเติม (notes)
              </label>
              <textarea
                rows={2}
                placeholder="ระบุบันทึกช่วยจำ เช่น เลขพัสดุ หรือรายละเอียดล็อตสินค้า"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
              />
            </div>

            {/* Actions */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-4 py-3 sm:py-2.5 min-h-[46px] rounded-xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-6 py-3 sm:py-2.5 min-h-[48px] rounded-xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white text-sm font-bold shadow-md shadow-purple-600/25 hover:from-purple-700 hover:to-indigo-700 active:scale-95 transition disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>กำลังบันทึก...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>บันทึกข้อมูล</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* Expenses Table / List */}
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
          {/* List Header with Tabs & Search */}
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3.5 bg-slate-50/50">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0 scrollbar-none">
              <button
                type="button"
                onClick={() => setSelectedCategoryTab('ALL')}
                className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition whitespace-nowrap shadow-xs ${
                  selectedCategoryTab === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                ทั้งหมด ({expenses.length})
              </button>

              <button
                type="button"
                onClick={() => setSelectedCategoryTab('STOCK_LOT')}
                className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shadow-xs ${
                  selectedCategoryTab === 'STOCK_LOT'
                    ? 'bg-purple-900 text-white'
                    : 'bg-white text-purple-800 hover:bg-purple-50 border border-purple-200'
                }`}
              >
                <span>💎 เฉพาะค่าหิน ({expenses.filter((e) => e.category === 'STOCK_LOT').length})</span>
                <span className="text-[10px] opacity-80">฿{stoneExpenseSum.toLocaleString()}</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedCategoryTab('PACKAGING')}
                className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shadow-xs ${
                  selectedCategoryTab === 'PACKAGING'
                    ? 'bg-amber-600 text-white'
                    : 'bg-white text-amber-800 hover:bg-amber-50 border border-amber-200'
                }`}
              >
                <span>📦 แพ็คเกจจิ้ง ({expenses.filter((e) => e.category === 'PACKAGING' || e.category === 'SHIPPING').length})</span>
                <span className="text-[10px] opacity-80">฿{packagingExpenseSum.toLocaleString()}</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedCategoryTab('FREEBIE_GIFT')}
                className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shadow-xs ${
                  selectedCategoryTab === 'FREEBIE_GIFT'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-white text-emerald-800 hover:bg-emerald-50 border border-emerald-200'
                }`}
              >
                <span>🎁 ของแถม ({expenses.filter((e) => e.category === 'FREEBIE_GIFT').length})</span>
                <span className="text-[10px] opacity-80">฿{freebieExpenseSum.toLocaleString()}</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedCategoryTab('OTHER')}
                className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 whitespace-nowrap shadow-xs ${
                  selectedCategoryTab === 'OTHER'
                    ? 'bg-slate-800 text-white'
                    : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                <span>📸 พรอพ & อื่นๆ ({expenses.filter((e) => e.category !== 'STOCK_LOT' && e.category !== 'PACKAGING' && e.category !== 'SHIPPING' && e.category !== 'FREEBIE_GIFT').length})</span>
                <span className="text-[10px] opacity-80">฿{otherOperatingSum.toLocaleString()}</span>
              </button>
            </div>

            {/* Search Box */}
            <div className="relative min-w-[220px]">
              <input
                type="text"
                placeholder="ค้นหาชื่อรายการ, ร้านค้า..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-7 py-2 text-xs bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none"
              />
              <svg className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
              </svg>
              {searchQuery && (
                <button type="button" onClick={() => setSearchQuery('')} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600">
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Subheader info showing filtered count and sum */}
          <div className="px-5 py-2.5 bg-white border-b border-slate-100 flex items-center justify-between text-xs">
            <span className="font-semibold text-slate-600 flex items-center gap-1.5">
              <Receipt className="w-3.5 h-3.5 text-purple-600" />
              {selectedCategoryTab === 'STOCK_LOT'
                ? '💎 รายการต้นทุนเฉพาะหิน'
                : selectedCategoryTab === 'PACKAGING'
                ? '📦 รายการแพ็คเกจจิ้ง'
                : selectedCategoryTab === 'FREEBIE_GIFT'
                ? '🎁 รายการของแถมลูกค้า'
                : selectedCategoryTab === 'OTHER'
                ? '📸 พรอพ & เครื่องมือ & อื่นๆ'
                : 'รายการค่าใช้จ่ายทั้งหมด'}
              <span className="text-slate-400 font-normal">({filteredExpenses.length} รายการ)</span>
            </span>
            <span className="font-bold text-slate-900">
              ยอดรวมรายการที่เลือก: <span className="text-purple-700 font-extrabold text-sm">฿{filteredSum.toLocaleString()}</span>
            </span>
          </div>

          {loading ? (
            <div className="p-12 text-center text-slate-400">
              <div className="w-8 h-8 border-2 border-purple-600 border-t-transparent rounded-full animate-spin mx-auto mb-2" />
              <p className="text-xs font-semibold text-slate-600">กำลังโหลดรายการค่าใช้จ่าย...</p>
            </div>
          ) : filteredExpenses.length === 0 ? (
            <div className="p-12 text-center text-slate-400 space-y-2">
              <Receipt className="w-10 h-10 mx-auto text-purple-300" />
              <p className="text-sm font-semibold text-slate-700">ไม่พบรายการค่าใช้จ่ายในหมวดหมู่นี้</p>
              <p className="text-xs text-slate-400">ลองเปลี่ยนแท็บตัวกรองหรือล้างคำค้นหา</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredExpenses.map((item) => {
                const catConfig =
                  EXPENSE_CATEGORIES_CONFIG[item.category] ||
                  EXPENSE_CATEGORIES_CONFIG.OTHER;

                // Check if there is an associated lot
                const linkedLot = lots.find((l) => l.expense_id === item.id);

                return (
                  <div
                    key={item.id}
                    onClick={() => setActiveDetailExpense(item)}
                    className="p-3.5 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 hover:bg-purple-50/40 transition cursor-pointer group"
                  >
                    <div className="flex items-start gap-3">
                      {(() => {
                        const receiptList = parseReceiptUrls(item.r2_receipt_url);
                        if (receiptList.length === 0) {
                          return (
                            <div className="p-2.5 rounded-xl bg-purple-50 text-purple-700 mt-0.5 shrink-0 group-hover:scale-105 transition">
                              <Receipt className="w-5 h-5" />
                            </div>
                          );
                        }
                        return (
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              openLightbox(receiptList, 0);
                            }}
                            className="relative w-12 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0 cursor-pointer hover:opacity-90 group/img shadow-xs bg-slate-100"
                            title={`คลิกเพื่อดูรูปบิล/สลิป (${receiptList.length} รูป)`}
                          >
                            <img
                              src={receiptList[0]}
                              alt={item.title}
                              className="w-full h-full object-cover"
                              loading="lazy"
                            />
                            {receiptList.length > 1 && (
                              <div className="absolute top-0.5 right-0.5 bg-black/75 text-white font-mono text-[9px] font-bold px-1 py-0.5 rounded leading-none shadow-xs">
                                +{receiptList.length}
                              </div>
                            )}
                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover/img:opacity-100 flex items-center justify-center transition">
                              <Eye className="w-4 h-4 text-white" />
                            </div>
                          </div>
                        );
                      })()}

                      <div>
                        <div className="flex items-center gap-2 flex-wrap mb-1">
                          <span className="font-bold text-slate-900 text-sm sm:text-base group-hover:text-purple-800 transition">
                            {item.title}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${catConfig.badgeClass}`}
                          >
                            {catConfig.label}
                          </span>
                          {linkedLot && (() => {
                            const lotProds = products.filter((p) => p.lot_id === linkedLot.id);
                            return (
                              <Link
                                href={`/products?lot=${linkedLot.id}`}
                                onClick={(e) => e.stopPropagation()}
                                className="text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-purple-100 hover:bg-purple-200 text-purple-800 border border-purple-200 inline-flex items-center gap-1 transition"
                                title={`คลิกเพื่อดูสินค้าในล็อตนี้ (ลงแล้ว ${lotProds.length} ชิ้น)`}
                              >
                                📦 {linkedLot.lot_code} (ลงแล้ว {lotProds.length} ชิ้น) ↗
                              </Link>
                            );
                          })()}
                        </div>

                        <div className="flex items-center gap-3 text-xs text-slate-500 flex-wrap">
                          <span className="flex items-center gap-1">
                            <Calendar className="w-3.5 h-3.5 text-slate-400" />
                            {item.expense_date}
                          </span>
                          {item.vendor_name && (
                            <span>• ร้าน/ผู้ขาย: {item.vendor_name}</span>
                          )}
                          {item.payment_method && (
                            <span>• จ่ายโดย: {item.payment_method}</span>
                          )}
                        </div>

                        {item.notes && (
                          <p className="text-xs text-slate-400 mt-1 italic">
                            {item.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between w-full sm:w-auto gap-3 self-end sm:self-center">
                      <span className="text-base sm:text-lg font-bold text-rose-600">
                        -฿{Number(item.total_amount).toLocaleString()}
                      </span>

                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        {(() => {
                          const receiptList = parseReceiptUrls(item.r2_receipt_url);
                          if (receiptList.length === 0) return null;
                          return (
                            <button
                              onClick={() => openLightbox(receiptList, 0)}
                              className="px-2.5 py-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 rounded-xl text-xs font-semibold flex items-center gap-1 transition"
                              title={`ดูรูปบิล (${receiptList.length} รูป)`}
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>{receiptList.length > 1 ? `บิล (${receiptList.length})` : 'สลิป R2'}</span>
                            </button>
                          );
                        })()}

                        {item.drive_doc_url && (
                          <a
                            href={item.drive_doc_url}
                            target="_blank"
                            rel="noreferrer"
                            className="p-1.5 text-slate-500 hover:text-purple-600 hover:bg-slate-100 rounded-xl transition"
                            title="เปิดเอกสารใน Google Drive"
                          >
                            <FolderOpen className="w-4 h-4" />
                          </a>
                        )}

                        {/* Edit Expense Button */}
                        <button
                          onClick={() => openEditModal(item)}
                          className="p-2.5 sm:p-2 text-blue-500 hover:text-blue-700 hover:bg-blue-50 rounded-xl transition"
                          title="แก้ไขรายการค่าใช้จ่ายนี้"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>

                        {/* Delete Expense Button */}
                        <button
                          onClick={() => handleDeleteExpense(item.id, item.title)}
                          className="p-2.5 sm:p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition"
                          title="ลบรายการค่าใช้จ่ายนี้"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Expense Detail Modal (View Full Information) */}
        {activeDetailExpense && (
          <div
            onClick={() => setActiveDetailExpense(null)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 cursor-pointer"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-t-3xl sm:rounded-3xl max-w-xl w-full max-h-[90dvh] sm:max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl cursor-default"
            >
              {/* Sticky Header */}
              <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-4 border-b border-slate-100 bg-white gap-2">
                <div className="flex items-center gap-2 flex-wrap min-w-0">
                  <span
                    className={`text-xs font-bold px-3 py-1 rounded-full border ${
                      EXPENSE_CATEGORIES_CONFIG[activeDetailExpense.category]?.badgeClass || ''
                    }`}
                  >
                    {EXPENSE_CATEGORIES_CONFIG[activeDetailExpense.category]?.label || activeDetailExpense.category}
                  </span>
                  {lots.find((l) => l.expense_id === activeDetailExpense.id) && (
                    <span className="text-xs font-mono font-bold px-3 py-1 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                      🔗 {lots.find((l) => l.expense_id === activeDetailExpense.id)?.lot_code}
                    </span>
                  )}
                </div>
                <button
                  onClick={() => setActiveDetailExpense(null)}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition shrink-0"
                  aria-label="ปิดหน้าต่าง"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-5">
                {/* Title & Amount */}
                <div>
                  <h3 className="text-xl sm:text-2xl font-black text-slate-900">
                    {activeDetailExpense.title}
                  </h3>
                  <div className="text-2xl sm:text-3xl font-black text-rose-600 mt-1">
                    -฿{Number(activeDetailExpense.total_amount).toLocaleString()}
                  </div>
                </div>

                {/* Details Grid */}
                <div className="grid grid-cols-2 gap-3.5 bg-slate-50 p-4 rounded-2xl border border-slate-200/80 text-xs">
                  <div>
                    <span className="text-slate-400 block mb-0.5">วันที่บันทึก</span>
                    <span className="font-semibold text-slate-800 text-sm flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-purple-600" />
                      {activeDetailExpense.expense_date}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block mb-0.5">วิธีชำระเงิน</span>
                    <span className="font-semibold text-slate-800 text-sm">
                      {activeDetailExpense.payment_method || '-'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block mb-0.5">ร้านค้า / ผู้ขาย (Vendor)</span>
                    <span className="font-semibold text-slate-800 text-sm">
                      {activeDetailExpense.vendor_name || '-'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block mb-0.5">รหัสล็อตสินค้าที่ผูก</span>
                    {(() => {
                      const linkedLot = lots.find((l) => l.expense_id === activeDetailExpense.id);
                      if (!linkedLot) return <span className="font-semibold text-slate-400 text-sm">ไม่ได้เปิดล็อต</span>;
                      const lotProds = products.filter((p) => p.lot_id === linkedLot.id);
                      const lotWeight = lotProds.reduce((sum, p) => sum + (Number(p.weight_grams) || 0), 0);
                      const lotCost = lotProds.reduce((sum, p) => sum + (Number(p.cost_price) || 0), 0);
                      return (
                        <div className="space-y-1">
                          <Link
                            href={`/products?lot=${linkedLot.id}`}
                            className="font-bold text-purple-700 hover:text-purple-900 text-sm font-mono inline-flex items-center gap-1 hover:underline"
                          >
                            📦 {linkedLot.lot_code} ↗
                          </Link>
                          <div className="text-[11px] text-slate-500 space-y-0.5 mt-1">
                            <div>• ลงสินค้าแล้ว: <strong className="text-purple-800">{lotProds.length} ชิ้น</strong></div>
                            <div>• น้ำหนักที่ลงแล้ว: <strong className="text-indigo-800">{lotWeight.toLocaleString()}g</strong> {linkedLot.total_weight_grams ? ` / ${linkedLot.total_weight_grams.toLocaleString()}g` : ''}</div>
                            <div>• ทุนที่จัดสรรแล้ว: <strong className="text-emerald-700">฿{lotCost.toLocaleString()}</strong> / ฿{linkedLot.total_cost.toLocaleString()}</div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>

                {/* Notes */}
                {activeDetailExpense.notes && (
                  <div className="p-3.5 bg-amber-50/60 rounded-2xl border border-amber-200/60 text-xs">
                    <span className="font-bold text-amber-900 block mb-1">หมายเหตุ:</span>
                    <p className="text-slate-700 whitespace-pre-wrap">{activeDetailExpense.notes}</p>
                  </div>
                )}

                {/* Receipt Preview */}
                {(() => {
                  const detailReceipts = parseReceiptUrls(activeDetailExpense.r2_receipt_url);
                  if (detailReceipts.length === 0) return null;
                  return (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-700 block">
                          สลิป / หลักฐานบิล (Cloudflare R2) • {detailReceipts.length} รูป
                        </span>
                        <span className="text-[11px] text-slate-400">คลิกที่รูปเพื่อดูขนาดเต็ม</span>
                      </div>
                      <div className={`grid gap-2.5 ${detailReceipts.length === 1 ? 'grid-cols-1' : detailReceipts.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                        {detailReceipts.map((url, idx) => (
                          <div
                            key={url + idx}
                            onClick={() => openLightbox(detailReceipts, idx)}
                            className="relative rounded-2xl overflow-hidden border border-slate-200 bg-slate-100 max-h-56 cursor-pointer group shadow-xs"
                          >
                            <img
                              src={url}
                              alt={`Receipt ${idx + 1}`}
                              className="w-full h-full object-contain max-h-52 group-hover:scale-105 transition"
                            />
                            <div className="absolute top-2 left-2 bg-black/75 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg backdrop-blur-xs">
                              รูปที่ {idx + 1}/{detailReceipts.length}
                            </div>
                            <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition flex items-center justify-center text-white text-xs font-bold gap-1">
                              <Eye className="w-4 h-4" /> ดูขนาดเต็ม
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {/* External Links */}
                {activeDetailExpense.drive_doc_url && (
                  <div>
                    <a
                      href={activeDetailExpense.drive_doc_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-purple-50 text-purple-700 hover:bg-purple-100 text-xs font-bold border border-purple-200 transition"
                    >
                      <FolderOpen className="w-4 h-4" />
                      <span>เปิดเอกสารใน Google Drive</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
              </div>

              {/* Pinned Actions Footer */}
              <div className="shrink-0 px-5 sm:px-6 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2.5">
                <button
                  onClick={() => {
                    handleDeleteExpense(activeDetailExpense.id, activeDetailExpense.title);
                    setActiveDetailExpense(null);
                  }}
                  className="px-3.5 py-2.5 min-h-[42px] text-xs font-bold rounded-xl bg-red-50 text-red-600 hover:bg-red-100 border border-red-200/60 transition flex items-center gap-1.5 active:scale-95"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>ลบรายการนี้</span>
                </button>

                <div className="flex items-center gap-2 ml-auto">
                  <button
                    onClick={() => setActiveDetailExpense(null)}
                    className="px-4 py-2.5 min-h-[42px] text-xs font-semibold rounded-xl bg-slate-200/80 text-slate-700 hover:bg-slate-200 transition active:scale-95"
                  >
                    ปิด
                  </button>
                  <button
                    onClick={() => openEditModal(activeDetailExpense)}
                    className="px-4 py-2.5 min-h-[42px] text-xs font-bold rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700 transition flex items-center gap-1.5 shadow-sm active:scale-95"
                  >
                    <Pencil className="w-4 h-4" />
                    <span>แก้ไขข้อมูล</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Edit Expense Modal */}
        {editingExpense && (
          <div
            onClick={() => setEditingExpense(null)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 cursor-pointer"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-t-3xl sm:rounded-3xl max-w-lg w-full max-h-[90dvh] sm:max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl cursor-default"
            >
              {/* Sticky Modal Header */}
              <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-3.5 border-b border-slate-100 bg-white gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 bg-blue-100 text-blue-700 rounded-xl shrink-0">
                    <Pencil className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-slate-900 text-sm truncate">แก้ไขรายการค่าใช้จ่าย</h3>
                    <p className="text-xs text-slate-500 truncate">{editingExpense.title}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleEditSave}
                    disabled={isSaving}
                    className="px-3.5 py-2 min-h-[38px] text-xs font-bold rounded-xl bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition flex items-center gap-1.5 disabled:opacity-60 shadow-sm"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSaving ? 'กำลังบันทึก...' : 'บันทึก'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingExpense(null)}
                    className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition"
                    aria-label="ปิดหน้าต่าง"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Form fields */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">วันที่จ่าย</label>
                    <input
                      type="date"
                      value={editForm.expense_date || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, expense_date: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">หมวดหมู่</label>
                    <select
                      value={editForm.category || 'OTHER'}
                      onChange={(e) => setEditForm((f) => ({ ...f, category: e.target.value as ExpenseCategory }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 bg-white"
                    >
                      {Object.entries(EXPENSE_CATEGORIES_CONFIG).map(([key, config]) => (
                        <option key={key} value={key}>
                          {config.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600 block mb-1">ชื่อรายการค่าใช้จ่าย</label>
                  <input
                    type="text"
                    value={editForm.title || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, title: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">จำนวนเงิน (฿)</label>
                    <input
                      type="number"
                      step="any"
                      value={editForm.total_amount || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, total_amount: parseFloat(e.target.value) }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 font-bold text-rose-600"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">ร้านค้า / ผู้ขาย</label>
                    <input
                      type="text"
                      value={editForm.vendor_name || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, vendor_name: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600 block mb-1">วิธีชำระเงิน</label>
                  <input
                    type="text"
                    value={editForm.payment_method || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, payment_method: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                </div>

                <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                  <ImageUploader
                    images={parseReceiptUrls(editForm.r2_receipt_url)}
                    onChange={(imgs) => setEditForm((f) => ({ ...f, r2_receipt_url: imgs.join(',') || null }))}
                    maxFiles={5}
                    folder="receipts"
                    label="รูปสลิป / ใบเสร็จ (ถ่ายด้วยกล้อง หรือเลือกจากเครื่องได้หลายรูป)"
                  />
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-600 block mb-1">หมายเหตุเพิ่มเติม</label>
                  <textarea
                    rows={2}
                    value={editForm.notes || ''}
                    onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                  />
                </div>
              </div>

              {/* Pinned Sticky Actions Footer */}
              <div className="shrink-0 px-5 sm:px-6 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-slate-200 bg-white flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingExpense(null)}
                  className="flex-1 sm:flex-initial px-4 py-3 sm:py-2.5 min-h-[46px] text-sm font-semibold rounded-2xl bg-slate-100 text-slate-700 hover:bg-slate-200 active:scale-95 transition"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={handleEditSave}
                  disabled={isSaving}
                  className="flex-[2] sm:flex-initial px-6 py-3 sm:py-2.5 min-h-[46px] text-sm font-bold rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white hover:from-blue-700 hover:to-indigo-700 shadow-md shadow-blue-600/25 active:scale-95 transition flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <Save className="w-4 h-4" />
                  <span>{isSaving ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Multi-Image Lightbox for Receipt Images */}
        {lightboxImages.length > 0 && (
          <div
            onClick={closeLightbox}
            className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 cursor-pointer animate-in fade-in duration-150"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl p-4 sm:p-5 max-w-2xl w-full max-h-[92dvh] flex flex-col relative shadow-2xl cursor-default"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-slate-900 text-sm">
                    สลิป / ใบเสร็จรับเงิน (Cloudflare R2)
                  </h4>
                  {lightboxImages.length > 1 && (
                    <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800">
                      หน้า {lightboxIndex + 1} จาก {lightboxImages.length}
                    </span>
                  )}
                </div>
                <button
                  onClick={closeLightbox}
                  className="p-1.5 text-slate-400 hover:text-slate-600 rounded-xl hover:bg-slate-100 transition"
                  aria-label="ปิด"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Main Image with Prev / Next */}
              <div className="relative overflow-hidden py-3 flex-1 flex items-center justify-center min-h-[300px] max-h-[68vh] bg-slate-900/5 rounded-2xl my-2">
                <img
                  src={lightboxImages[lightboxIndex]}
                  alt={`Receipt page ${lightboxIndex + 1}`}
                  className="max-h-[62vh] max-w-full object-contain rounded-xl select-none"
                />

                {lightboxImages.length > 1 && (
                  <>
                    <button
                      onClick={() => setLightboxIndex((prev) => (prev > 0 ? prev - 1 : lightboxImages.length - 1))}
                      className="absolute left-2 top-1/2 -translate-y-1/2 p-2 bg-black/50 hover:bg-black/75 text-white rounded-full transition backdrop-blur-xs shadow-md"
                      title="หน้ารูปก่อนหน้า"
                    >
                      <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button
                      onClick={() => setLightboxIndex((prev) => (prev < lightboxImages.length - 1 ? prev + 1 : 0))}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-2 bg-black/50 hover:bg-black/75 text-white rounded-full transition backdrop-blur-xs shadow-md"
                      title="หน้ารูปถัดไป"
                    >
                      <ChevronRight className="w-5 h-5" />
                    </button>
                  </>
                )}
              </div>

              {/* Thumbnail Bar for Switching */}
              {lightboxImages.length > 1 && (
                <div className="flex items-center justify-center gap-2 pt-1 overflow-x-auto">
                  {lightboxImages.map((imgUrl, idx) => (
                    <button
                      key={imgUrl + idx}
                      onClick={() => setLightboxIndex(idx)}
                      className={`relative w-12 h-12 rounded-xl overflow-hidden border-2 transition shrink-0 ${
                        lightboxIndex === idx
                          ? 'border-purple-600 ring-2 ring-purple-300 shadow-md scale-105'
                          : 'border-slate-200 opacity-60 hover:opacity-100'
                      }`}
                    >
                      <img src={imgUrl} alt={`Thumb ${idx + 1}`} className="w-full h-full object-cover" />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30 text-white text-[10px] font-bold">
                        {idx + 1}
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Google Sheets Live Feed Modal */}
        <GoogleSheetsModal
          isOpen={showSheetsModal}
          onClose={() => setShowSheetsModal(false)}
          defaultTab="expenses"
        />
      </main>
    </div>
  );
}
