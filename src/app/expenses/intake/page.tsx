'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import Navbar from '@/components/Navbar';
import {
  fetchProducts,
  fetchStockLots,
  classifyProductWarehouse,
  formatUnitCost,
  generateNextLotCode,
  type WarehouseCategory,
} from '@/lib/inventoryService';
import {
  WAREHOUSE_PRESETS,
  getWarehousePreset,
  calculateProratedCosts,
  calculateRestockUnitCost,
  suggestNextSku,
  inferWarehouseAndCategory,
  parseThaiReceiptText,
  round2,
  type CostAllocationMode,
  type IntakeItemMode,
  type RestockCostStrategy,
  type ParsedReceiptResult,
} from '@/lib/receiptIntake';
import {
  EXPENSE_CATEGORIES_CONFIG,
  type ExpenseCategory,
  type Product,
  type StockLot,
} from '@/types';
import { compressAndConvertToWebP } from '@/utils/imageCompression';
import {
  ArrowLeft,
  UploadCloud,
  ScanLine,
  Plus,
  Trash2,
  Copy,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Eye,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  PackagePlus,
  RefreshCw,
  FileText,
  Layers,
  Receipt,
  Sparkles,
  ExternalLink,
  Camera,
  ImagePlus,
  Merge,
} from 'lucide-react';

interface UploadedReceiptFile {
  id: string;
  name: string;
  previewUrl: string;
  r2Url: string | null;
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  status: 'uploading' | 'ready' | 'error';
  errorMessage?: string;
}

interface EditableIntakeRow {
  id: string;
  mode: IntakeItemMode;
  existing_product_id: string;
  sku: string;
  name: string;
  warehouse: WarehouseCategory;
  stone_type: string;
  pack_qty: number;
  pieces_per_pack: number;
  line_subtotal: number;
  manual_unit_cost: number | null;
  selling_price: number;
  restock_cost_strategy: RestockCostStrategy;
  storage_location: string;
  r2_thumbnail_url: string;
  thumbnail_uploading?: boolean;
  confidence?: number;
}

interface IntakeSuccessResult {
  expense: { id: string; title: string; total_amount: number; expense_date: string };
  lot: { lot_code: string } | null;
  createdProducts: Array<{ id: string; sku: string; name: string; qty_on_hand: number; cost_price: number; stone_type: string }>;
  restockedProducts: Array<{
    id: string;
    sku: string;
    name: string;
    previous_qty: number;
    added_qty: number;
    new_qty: number;
    previous_cost: number;
    new_cost: number;
  }>;
  expenseOnlyCount: number;
  warnings: string[];
}

function makeRowId(): string {
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function fileToBase64(file: File): Promise<{
  base64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const match = result.match(/^data:([^;]+);base64,(.+)$/);
      if (!match) {
        reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
        return;
      }
      const rawMime = match[1].toLowerCase();
      const mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif' =
        rawMime === 'image/png'
          ? 'image/png'
          : rawMime === 'image/webp'
            ? 'image/webp'
            : rawMime === 'image/gif'
              ? 'image/gif'
              : 'image/jpeg';
      resolve({ base64: match[2], mimeType });
    };
    reader.onerror = () => reject(new Error('เกิดข้อผิดพลาดในการอ่านไฟล์'));
    reader.readAsDataURL(file);
  });
}

export default function ReceiptIntakePage() {
  // Existing catalog & lots for SKU collision avoidance & restock picker
  const [products, setProducts] = useState<Product[]>([]);
  const [lots, setLots] = useState<StockLot[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);

  // Server OCR/AI capability check
  const [aiStatus, setAiStatus] = useState<{
    checked: boolean;
    aiAvailable: boolean;
    provider: 'gemini' | 'openai' | 'offline_ocr';
  }>({ checked: false, aiAvailable: false, provider: 'offline_ocr' });

  // Uploaded receipt pages
  const [receiptFiles, setReceiptFiles] = useState<UploadedReceiptFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  // Lightbox preview for receipts
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  // Scanning state
  const [autoScanOnUpload, setAutoScanOnUpload] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState(0);
  const [scanStageText, setScanStageText] = useState('');
  const [scanNotice, setScanNotice] = useState<{
    type: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  // Raw OCR / Paste text panel
  const [showTextPanel, setShowTextPanel] = useState(false);
  const [rawOcrText, setRawOcrText] = useState('');

  // Bill summary fields
  const [expenseDate, setExpenseDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [category, setCategory] = useState<ExpenseCategory>('PACKAGING');
  const [title, setTitle] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [shippingFee, setShippingFee] = useState('');
  const [discountAmount, setDiscountAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('ShopeePay / โอนเงิน');
  const [notes, setNotes] = useState('');

  // Optional Stock Lot (only when category === 'STOCK_LOT')
  const [autoCreateLot, setAutoCreateLot] = useState(true);
  const [lotCode, setLotCode] = useState('');
  const [totalWeightGrams, setTotalWeightGrams] = useState('');

  // Proration mode ('PROPORTIONAL' | 'EQUAL' | 'MANUAL')
  const [costAllocationMode, setCostAllocationMode] = useState<CostAllocationMode>('PROPORTIONAL');

  // Line items
  const [rows, setRows] = useState<EditableIntakeRow[]>([]);

  // Restock search query per row (for quick filtering)
  const [restockFilter, setRestockFilter] = useState<Record<string, string>>({});

  // Submit states (preserve form inputs on error!)
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<IntakeSuccessResult | null>(null);

  // Load products, lots, and AI capability
  useEffect(() => {
    let active = true;
    async function init() {
      setLoadingCatalog(true);
      try {
        const [prodData, lotData, capRes] = await Promise.all([
          fetchProducts(),
          fetchStockLots(),
          fetch('/api/expenses/parse-receipt').then((r) => (r.ok ? r.json() : null)).catch(() => null),
        ]);
        if (!active) return;
        setProducts(prodData);
        setLots(lotData);
        if (capRes) {
          setAiStatus({
            checked: true,
            aiAvailable: Boolean(capRes.aiAvailable),
            provider: capRes.provider || 'offline_ocr',
          });
        } else {
          setAiStatus({ checked: true, aiAvailable: false, provider: 'offline_ocr' });
        }
      } finally {
        if (active) setLoadingCatalog(false);
      }
    }
    init();
    return () => {
      active = false;
    };
  }, []);

  // Suggest next Lot Code when category switches to STOCK_LOT (after lots finished loading)
  useEffect(() => {
    if (category === 'STOCK_LOT' && !lotCode && !loadingCatalog) {
      setLotCode(generateNextLotCode(lots));
    }
  }, [category, lots, lotCode, loadingCatalog]);

  // Countable existing products for restock picker (sorted nicely)
  const sortedProducts = useMemo(() => {
    return [...products].sort((a, b) => a.sku.localeCompare(b.sku));
  }, [products]);

  const productById = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) map.set(p.id, p);
    return map;
  }, [products]);

  // Live Proration calculation
  const numericNetTotal = useMemo(() => {
    const n = parseFloat(totalAmount);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [totalAmount]);

  const proratedMap = useMemo(() => {
    const results = calculateProratedCosts(
      rows.map((r) => ({
        id: r.id,
        pack_qty: r.pack_qty,
        pieces_per_pack: r.pieces_per_pack,
        line_subtotal: r.line_subtotal,
        manual_unit_cost: r.manual_unit_cost,
      })),
      numericNetTotal,
      costAllocationMode
    );
    const map = new Map<string, (typeof results)[number]>();
    for (const res of results) map.set(res.id, res);
    return map;
  }, [rows, numericNetTotal, costAllocationMode]);

  // Summary metrics
  const summaryStats = useMemo(() => {
    const grossSum = round2(rows.reduce((s, r) => s + (Number(r.line_subtotal) || 0), 0));
    let allocatedSum = 0;
    let totalNewPieces = 0;
    let createCount = 0;
    let restockCount = 0;
    let expenseOnlyCount = 0;

    for (const r of rows) {
      const pr = proratedMap.get(r.id);
      if (pr) allocatedSum += pr.net_line_total;
      if (r.mode === 'CREATE') {
        createCount++;
        totalNewPieces += pr?.total_pieces || 0;
      } else if (r.mode === 'RESTOCK') {
        restockCount++;
        totalNewPieces += pr?.total_pieces || 0;
      } else {
        expenseOnlyCount++;
      }
    }

    return {
      grossSum,
      allocatedSum: round2(allocatedSum),
      diffFromGross: round2(numericNetTotal - grossSum),
      totalNewPieces,
      createCount,
      restockCount,
      expenseOnlyCount,
    };
  }, [rows, proratedMap, numericNetTotal]);

  // ------------------------------------------------------------------
  // Receipt File Upload (Compress WebP -> /api/upload + Auto-Scan)
  // ------------------------------------------------------------------
  const handleAddFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (!incoming.length) return;

    const remainingSlots = Math.max(0, 5 - receiptFiles.length);
    const selected = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      setScanNotice({
        type: 'info',
        message: 'รองรับใบเสร็จสูงสุด 5 หน้าต่อบิล',
      });
    }

    const newlyPrepared: UploadedReceiptFile[] = [];

    for (const file of selected) {
      const id = `rcp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const localPreviewUrl = URL.createObjectURL(file);

      try {
        // Compress slightly (max 1600px) to keep OCR crisp while staying well under payload limits
        const compressed = await compressAndConvertToWebP(file, 1600, 0.88);
        const encoded = await fileToBase64(compressed.file);

        const entry: UploadedReceiptFile = {
          id,
          name: file.name || `receipt-${Date.now()}.webp`,
          previewUrl: localPreviewUrl,
          r2Url: null,
          base64: encoded.base64,
          mimeType: encoded.mimeType,
          status: 'uploading',
        };
        newlyPrepared.push(entry);

        setReceiptFiles((prev) => [...prev, entry]);

        const formData = new FormData();
        formData.append('file', compressed.file);
        formData.append('folder', 'receipts');

        void fetch('/api/upload', {
          method: 'POST',
          body: formData,
        })
          .then(async (uploadRes) => {
            if (!uploadRes.ok) {
              const errJson = await uploadRes.json().catch(() => ({}));
              throw new Error(errJson.error || 'อัปโหลดรูปใบเสร็จไม่สำเร็จ');
            }
            const uploadData = await uploadRes.json();
            setReceiptFiles((prev) =>
              prev.map((item) =>
                item.id === id
                  ? { ...item, r2Url: uploadData.url, status: 'ready' }
                  : item
              )
            );
          })
          .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : 'อัปโหลดล้มเหลว';
            setReceiptFiles((prev) =>
              prev.map((item) =>
                item.id === id ? { ...item, status: 'error', errorMessage: msg } : item
              )
            );
          });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'อ่านไฟล์รูปไม่สำเร็จ';
        setReceiptFiles((prev) => [
          ...prev,
          {
            id,
            name: file.name || 'receipt.jpg',
            previewUrl: localPreviewUrl,
            r2Url: null,
            base64: '',
            mimeType: 'image/jpeg',
            status: 'error',
            errorMessage: msg,
          },
        ]);
      }
    }

    if (autoScanOnUpload && newlyPrepared.length > 0 && !isScanning) {
      const combined = [...receiptFiles, ...newlyPrepared];
      await runReceiptScan(combined);
    }
  };

  // Support Ctrl+V / Cmd+V screenshot paste anywhere on the page
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (successResult) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        e.preventDefault();
        void handleAddFiles(imageFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  });

  const removeReceiptFile = (id: string) => {
    setReceiptFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  // ------------------------------------------------------------------
  // Apply Parsed Receipt Result to Form + Editable Table
  // ------------------------------------------------------------------
  const applyParsedResult = (parsed: ParsedReceiptResult, sourceLabel: string) => {
    if (parsed.expense_date) setExpenseDate(parsed.expense_date);
    if (parsed.vendor_name) setVendorName(parsed.vendor_name);
    if (parsed.title) setTitle(parsed.title);
    if (parsed.expense_category) setCategory(parsed.expense_category);
    if (parsed.total_amount != null && parsed.total_amount > 0) {
      setTotalAmount(String(parsed.total_amount));
    }
    if (parsed.shipping_fee != null) setShippingFee(String(parsed.shipping_fee));
    if (parsed.discount_amount != null) setDiscountAmount(String(parsed.discount_amount));
    if (parsed.payment_method) setPaymentMethod(parsed.payment_method);
    if (parsed.notes) setNotes(parsed.notes);

    if (parsed.items && parsed.items.length > 0) {
      const allocatedSkus: string[] = [];
      const mappedRows: EditableIntakeRow[] = parsed.items.map((it) => {
        const inferred = inferWarehouseAndCategory(it.name);
        const warehouse = it.suggested_warehouse || inferred.warehouse;
        const preset = getWarehousePreset(warehouse);
        const matchedSub = preset.subCategories.find(
          (s) => s.label === it.suggested_category
        );
        const stoneType = matchedSub?.label || inferred.stone_type || preset.subCategories[0].label;
        const prefix = matchedSub?.skuPrefix || inferred.skuPrefix || preset.defaultSkuPrefix;
        const sku = suggestNextSku(prefix, products, allocatedSkus);
        allocatedSkus.push(sku);

        return {
          id: makeRowId(),
          mode: 'CREATE',
          existing_product_id: '',
          sku,
          name: it.name,
          warehouse,
          stone_type: stoneType,
          pack_qty: Math.max(1, it.pack_qty || 1),
          pieces_per_pack: Math.max(1, it.pieces_per_pack || 1),
          line_subtotal: Math.max(0, it.line_subtotal || 0),
          manual_unit_cost: null,
          selling_price: 0,
          restock_cost_strategy: 'WEIGHTED_AVG',
          storage_location: '',
          r2_thumbnail_url: '',
          confidence: it.confidence,
        };
      });

      setRows(mappedRows);
      setScanNotice({
        type: 'success',
        message: `${sourceLabel}: พบ ${mappedRows.length} รายการสินค้า กรุณาตรวจสอบจำนวนชิ้นและคลังปลายทางก่อนบันทึก`,
      });
    } else {
      setScanNotice({
        type: 'info',
        message: `${sourceLabel}: อ่านข้อมูลหัวบิลแล้ว แต่ไม่พบแถวสินค้าชัดเจน สามารถกด "เพิ่มรายการสินค้า" หรือแก้ข้อความ OCR ด้านล่างได้`,
      });
      if (rows.length === 0) addEmptyRow();
    }
  };

  // ------------------------------------------------------------------
  // Dual-Mode Receipt Scan (Server AI Vision -> Local Tesseract.js OCR Fallback)
  // ------------------------------------------------------------------
  const runReceiptScan = async (filesOverride?: UploadedReceiptFile[]) => {
    const sourceFiles = filesOverride ?? receiptFiles;
    const readyFiles = sourceFiles.filter((f) => f.base64);
    if (readyFiles.length === 0) {
      setScanNotice({
        type: 'error',
        message: 'กรุณาอัปโหลดรูปใบเสร็จอย่างน้อย 1 รูปก่อนกดสแกน',
      });
      return;
    }

    setIsScanning(true);
    setScanProgress(10);
    setScanNotice(null);
    setSubmitError(null);

    try {
      // Step 1: Try Server AI Vision if available
      setScanStageText('กำลังตรวจสอบระบบอ่านใบเสร็จ...');
      const aiRes = await fetch('/api/expenses/parse-receipt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          images: readyFiles.map((f) => ({
            base64: f.base64,
            mimeType: f.mimeType,
          })),
        }),
      });

      const aiJson = await aiRes.json().catch(() => ({}));

      if (aiRes.ok && aiJson.parsed && (aiJson.mode === 'ai_gemini' || aiJson.mode === 'ai_openai')) {
        setScanProgress(100);
        const engineLabel =
          aiJson.mode === 'ai_gemini' ? 'AI Vision (Gemini)' : 'AI Vision (OpenAI)';
        applyParsedResult(aiJson.parsed, engineLabel);
        return;
      }

      // Step 2: Local Private Offline OCR using Tesseract.js (tha+eng) in browser
      setScanStageText('กำลังโหลดเครื่องมือ OCR ภาษาไทย+อังกฤษในเครื่อง...');
      setScanProgress(15);

      const { createWorker } = await import('tesseract.js');
      const totalPages = readyFiles.length;
      let currentPage = 0;

      const worker = await createWorker('tha+eng', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text' && typeof m.progress === 'number') {
            const pageBase = (currentPage / totalPages) * 80;
            const pageSpan = 80 / totalPages;
            setScanProgress(Math.min(95, Math.round(15 + pageBase + m.progress * pageSpan)));
            setScanStageText(
              `กำลังอ่านข้อความใบเสร็จหน้า ${currentPage + 1}/${totalPages} (${Math.round(m.progress * 100)}%)...`
            );
          }
        },
      });

      const collectedTexts: string[] = [];
      try {
        for (let idx = 0; idx < readyFiles.length; idx++) {
          currentPage = idx;
          setScanStageText(`กำลังสแกนใบเสร็จหน้า ${idx + 1}/${totalPages}...`);
          const dataUrl = `data:${readyFiles[idx].mimeType};base64,${readyFiles[idx].base64}`;
          const {
            data: { text },
          } = await worker.recognize(dataUrl);
          if (text?.trim()) collectedTexts.push(text.trim());
        }
      } finally {
        await worker.terminate();
      }

      const combinedText = collectedTexts.join('\n--- หน้าถัดไป ---\n');
      setRawOcrText(combinedText);
      setShowTextPanel(true);
      setScanProgress(100);

      if (!combinedText.trim()) {
        setScanNotice({
          type: 'info',
          message:
            'OCR ไม่พบข้อความชัดเจนในรูป ลองเพิ่มรายการด้านล่างด้วยตนเอง หรือคัดลอกข้อความจากแอปมาวางในช่อง OCR',
        });
        return;
      }

      const parsed = parseThaiReceiptText(combinedText);
      applyParsedResult(parsed, 'OCR ออฟไลน์ (Tesseract.js)');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถสแกนใบเสร็จได้';
      setScanNotice({
        type: 'error',
        message: `เกิดข้อผิดพลาดระหว่างสแกน: ${msg} (คุณยังสามารถกรอกรายการด้านล่างต่อได้ทันที)`,
      });
    } finally {
      setIsScanning(false);
      setScanStageText('');
    }
  };

  const handleParseFromRawText = () => {
    if (!rawOcrText.trim()) return;
    const parsed = parseThaiReceiptText(rawOcrText);
    applyParsedResult(parsed, 'แกะจากข้อความใบเสร็จ');
  };

  // ------------------------------------------------------------------
  // Row Manipulation Helpers
  // ------------------------------------------------------------------
  const addEmptyRow = (defaultWarehouse?: WarehouseCategory) => {
    const wh: WarehouseCategory =
      defaultWarehouse ||
      (category === 'FREEBIE_GIFT'
        ? 'GIFT_NON_STONE'
        : category === 'STOCK_LOT'
          ? 'STONE_SALE'
          : category === 'OTHER'
            ? 'STAND'
            : 'PACKAGING');

    const preset = getWarehousePreset(wh);
    const firstSub = preset.subCategories[0];
    const pendingSkus = rows.map((r) => r.sku);
    const nextSku = suggestNextSku(firstSub.skuPrefix, products, pendingSkus);

    setRows((prev) => [
      ...prev,
      {
        id: makeRowId(),
        mode: 'CREATE',
        existing_product_id: '',
        sku: nextSku,
        name: '',
        warehouse: wh,
        stone_type: firstSub.label,
        pack_qty: 1,
        pieces_per_pack: 1,
        line_subtotal: 0,
        manual_unit_cost: null,
        selling_price: 0,
        restock_cost_strategy: 'WEIGHTED_AVG',
        storage_location: '',
        r2_thumbnail_url: '',
      },
    ]);
  };

  const handleRowThumbnailUpload = async (rowId: string, file: File) => {
    if (!file.type.startsWith('image/')) return;
    const targetRow = rows.find((r) => r.id === rowId);
    updateRow(rowId, { thumbnail_uploading: true });
    try {
      const compressed = await compressAndConvertToWebP(file, 900, 0.85);
      const formData = new FormData();
      formData.append('file', compressed.file);
      formData.append('folder', 'products');
      if (targetRow?.sku) formData.append('sku', targetRow.sku);

      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'อัปโหลดรูปสินค้าไม่สำเร็จ');
      }
      const data = await res.json();
      updateRow(rowId, { r2_thumbnail_url: data.url, thumbnail_uploading: false });
    } catch (err: unknown) {
      updateRow(rowId, { thumbnail_uploading: false });
      setSubmitError(err instanceof Error ? err.message : 'อัปโหลดรูปสินค้าไม่สำเร็จ');
    }
  };

  const handleMergeAllToSingleSku = () => {
    if (rows.length === 0) return;
    const first = rows[0];
    const totalPieces = rows.reduce(
      (sum, r) => sum + Math.max(1, (r.pack_qty || 1) * (r.pieces_per_pack || 1)),
      0
    );
    const grossSum = round2(rows.reduce((sum, r) => sum + (Number(r.line_subtotal) || 0), 0));
    const firstThumb = rows.find((r) => r.r2_thumbnail_url)?.r2_thumbnail_url || '';

    setCostAllocationMode('EQUAL');
    setRows([
      {
        ...first,
        id: makeRowId(),
        mode: 'CREATE',
        existing_product_id: '',
        name: title.trim() || first.name,
        pack_qty: 1,
        pieces_per_pack: totalPieces,
        line_subtotal: numericNetTotal > 0 ? numericNetTotal : grossSum,
        manual_unit_cost: null,
        r2_thumbnail_url: firstThumb,
      },
    ]);
  };

  const updateRow = (id: string, patch: Partial<EditableIntakeRow>) => {
    setRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, ...patch } : row))
    );
  };

  const handleWarehouseChange = (rowId: string, nextWh: WarehouseCategory) => {
    const preset = getWarehousePreset(nextWh);
    const firstSub = preset.subCategories[0];
    const otherSkus = rows.filter((r) => r.id !== rowId).map((r) => r.sku);
    const nextSku = suggestNextSku(firstSub.skuPrefix, products, otherSkus);
    updateRow(rowId, {
      warehouse: nextWh,
      stone_type: firstSub.label,
      sku: nextSku,
    });
  };

  const handleSubCategoryChange = (rowId: string, warehouse: WarehouseCategory, subLabel: string) => {
    const preset = getWarehousePreset(warehouse);
    const matched = preset.subCategories.find((s) => s.label === subLabel);
    const otherSkus = rows.filter((r) => r.id !== rowId).map((r) => r.sku);
    const nextSku = matched
      ? suggestNextSku(matched.skuPrefix, products, otherSkus)
      : undefined;
    updateRow(rowId, {
      stone_type: subLabel,
      ...(nextSku ? { sku: nextSku } : {}),
    });
  };

  const handleSelectExistingProduct = (rowId: string, productId: string) => {
    const prod = productById.get(productId);
    if (!prod) {
      updateRow(rowId, { existing_product_id: '' });
      return;
    }
    const wh = classifyProductWarehouse(prod);
    updateRow(rowId, {
      existing_product_id: prod.id,
      sku: prod.sku,
      name: prod.name,
      warehouse: wh,
      stone_type: prod.stone_type || getWarehousePreset(wh).subCategories[0].label,
    });
  };

  const duplicateRow = (row: EditableIntakeRow) => {
    const preset = getWarehousePreset(row.warehouse);
    const matched = preset.subCategories.find((s) => s.label === row.stone_type);
    const nextSku = suggestNextSku(
      matched?.skuPrefix || preset.defaultSkuPrefix,
      products,
      rows.map((r) => r.sku)
    );
    setRows((prev) => [
      ...prev,
      {
        ...row,
        id: makeRowId(),
        sku: row.mode === 'CREATE' ? nextSku : row.sku,
      },
    ]);
  };

  const removeRow = (id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  // ------------------------------------------------------------------
  // Submit Entire Receipt -> Expense + Countable Stock
  // ------------------------------------------------------------------
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    if (receiptFiles.some((f) => f.status === 'uploading')) {
      setSubmitError('กรุณารออัปโหลดรูปใบเสร็จให้เสร็จก่อนกดบันทึก');
      return;
    }

    if (!title.trim()) {
      setSubmitError('กรุณาระบุชื่อบิล / รายการค่าใช้จ่าย');
      return;
    }

    const numTotal = parseFloat(totalAmount);
    if (!Number.isFinite(numTotal) || numTotal <= 0) {
      setSubmitError('กรุณาระบุยอดชำระสุทธิ (มากกว่า 0 บาท)');
      return;
    }

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (!r.name.trim()) {
        setSubmitError(`แถวที่ ${i + 1}: กรุณาระบุชื่อสินค้า`);
        return;
      }
      if (r.mode === 'CREATE' && !r.sku.trim()) {
        setSubmitError(`แถวที่ ${i + 1}: กรุณาระบุรหัส SKU สำหรับสินค้าใหม่`);
        return;
      }
      if (r.mode === 'RESTOCK' && !r.existing_product_id) {
        setSubmitError(`แถวที่ ${i + 1}: กรุณาเลือก SKU เดิมที่ต้องการเติมสต็อก`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const uploadedReceiptUrls = receiptFiles
        .map((f) => f.r2Url)
        .filter((u): u is string => Boolean(u));

      const extraCostNoteParts: string[] = [];
      if (shippingFee && parseFloat(shippingFee) > 0) {
        extraCostNoteParts.push(`ค่าส่ง ฿${shippingFee}`);
      }
      if (discountAmount && parseFloat(discountAmount) > 0) {
        extraCostNoteParts.push(`ส่วนลด -฿${discountAmount}`);
      }
      const combinedNotes = [notes.trim(), extraCostNoteParts.join(' • ')]
        .filter(Boolean)
        .join(' | ');

      const payload = {
        expense: {
          expense_date: expenseDate,
          category,
          title: title.trim(),
          vendor_name: vendorName.trim() || null,
          total_amount: round2(numTotal),
          payment_method: paymentMethod.trim() || null,
          receipt_urls: uploadedReceiptUrls,
          notes: combinedNotes || null,
        },
        createLot:
          category === 'STOCK_LOT' && autoCreateLot && lotCode.trim()
            ? {
                lot_code: lotCode.trim(),
                total_weight_grams: totalWeightGrams
                  ? parseFloat(totalWeightGrams)
                  : undefined,
              }
            : null,
        items: rows.map((r) => {
          const pr = proratedMap.get(r.id);
          return {
            mode: r.mode,
            existing_product_id: r.mode === 'RESTOCK' ? r.existing_product_id : null,
            sku: r.sku.trim().toUpperCase(),
            name: r.name.trim(),
            warehouse: r.warehouse,
            stone_type: r.stone_type.trim(),
            pack_qty: Math.max(1, Math.round(r.pack_qty || 1)),
            pieces_per_pack: Math.max(1, Math.round(r.pieces_per_pack || 1)),
            line_subtotal: Math.max(0, round2(r.line_subtotal || 0)),
            net_unit_cost: Math.max(0, round2(pr?.net_unit_cost ?? 0)),
            selling_price: Math.max(0, round2(r.selling_price || 0)),
            restock_cost_strategy: r.restock_cost_strategy,
            storage_location: r.storage_location.trim() || null,
            r2_thumbnail_url: r.r2_thumbnail_url || null,
          };
        }),
      };

      const res = await fetch('/api/expenses/intake', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        // Preserve all form state so user never loses entered data
        setSubmitError(data.error || 'บันทึกไม่สำเร็จ กรุณาตรวจสอบข้อมูลอีกครั้ง');
        return;
      }

      setSuccessResult(data as IntakeSuccessResult);

      // Refresh local product catalog so next receipt knows new SKUs
      const freshProducts = await fetchProducts();
      setProducts(freshProducts);
    } catch (err: unknown) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาลองใหม่อีกครั้ง'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResetForNextReceipt = () => {
    receiptFiles.forEach((f) => URL.revokeObjectURL(f.previewUrl));
    setReceiptFiles([]);
    setRawOcrText('');
    setShowTextPanel(false);
    setScanNotice(null);
    setTitle('');
    setVendorName('');
    setTotalAmount('');
    setShippingFee('');
    setDiscountAmount('');
    setNotes('');
    setLotCode('');
    setTotalWeightGrams('');
    setRows([]);
    setSubmitError(null);
    setSuccessResult(null);
  };

  return (
    <div className="min-h-screen flex flex-col pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-16 bg-[#fafafa] md:pl-64 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-0">
      <Navbar />

      <main className="max-w-7xl w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6 flex-1">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Link
                href="/expenses"
                className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                aria-label="กลับหน้าค่าใช้จ่าย"
              >
                <ArrowLeft className="w-4 h-4" />
              </Link>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
                สแกนบิลลงค่าใช้จ่าย &amp; รับสต็อกรายชิ้น
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-500 sm:pl-11">
              อัปโหลดรูปใบเสร็จ Shopee หรือร้านค้าทั่วไป แกะรายการอัตโนมัติ แปลงหน่วยแพ็กเป็นชิ้น และเฉลี่ยต้นทุนสุทธิเข้าคลังในครั้งเดียว
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium border ${
                aiStatus.aiAvailable
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-white text-slate-600 border-slate-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>
                {!aiStatus.checked
                  ? 'กำลังตรวจเครื่องมืออ่านบิล...'
                  : aiStatus.aiAvailable
                    ? `AI Vision พร้อมใช้ (${aiStatus.provider === 'gemini' ? 'Gemini' : 'OpenAI'})`
                    : 'OCR ออฟไลน์ในเครื่อง (Tesseract.js)'}
              </span>
            </span>
          </div>
        </div>

        {/* Success Summary View */}
        {successResult ? (
          <section className="bg-white rounded-2xl border border-emerald-200 p-6 space-y-5">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h2 className="text-lg font-bold text-slate-900">
                  บันทึกบิลและนำเข้าสต็อกเรียบร้อยแล้ว
                </h2>
                <p className="text-sm text-slate-600 mt-0.5 tabular-nums">
                  {successResult.expense.title} • ยอดสุทธิ{' '}
                  <strong className="text-slate-900">
                    ฿{Number(successResult.expense.total_amount).toLocaleString()}
                  </strong>{' '}
                  ({successResult.expense.expense_date})
                </p>
              </div>
            </div>

            {successResult.warnings.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 space-y-1">
                <p className="font-semibold">หมายเหตุเพิ่มเติมจากระบบ:</p>
                {successResult.warnings.map((w, idx) => (
                  <p key={idx}>• {w}</p>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {successResult.createdProducts.length > 0 && (
                <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-slate-900">
                      สร้าง SKU ใหม่เข้าคลัง ({successResult.createdProducts.length} รายการ)
                    </h3>
                  </div>
                  <ul className="divide-y divide-slate-100 text-xs">
                    {successResult.createdProducts.map((p) => (
                      <li key={p.id} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-purple-700 mr-2">
                            {p.sku}
                          </span>
                          <span className="text-slate-800 truncate">{p.name}</span>
                        </div>
                        <div className="shrink-0 tabular-nums text-right text-slate-600">
                          <strong className="text-slate-900">+{p.qty_on_hand}</strong> ชิ้น • ฿
                          {formatUnitCost(p.cost_price)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {successResult.restockedProducts.length > 0 && (
                <div className="rounded-xl border border-slate-200 p-4 space-y-2.5">
                  <h3 className="text-sm font-semibold text-slate-900">
                    เติมสต็อก SKU เดิม ({successResult.restockedProducts.length} รายการ)
                  </h3>
                  <ul className="divide-y divide-slate-100 text-xs">
                    {successResult.restockedProducts.map((r) => (
                      <li key={`${r.id}-${r.new_qty}`} className="py-2 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono font-semibold text-emerald-700 mr-2">
                            {r.sku}
                          </span>
                          <span className="text-slate-800 truncate">{r.name}</span>
                        </div>
                        <div className="shrink-0 tabular-nums text-right text-slate-600">
                          {r.previous_qty} → <strong className="text-emerald-700">{r.new_qty}</strong> ชิ้น • ทุน ฿
                          {formatUnitCost(r.new_cost)}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleResetForNextReceipt}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                <span>สแกนบิลใบถัดไป</span>
              </button>
              <Link
                href="/expenses"
                className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-sm font-semibold transition-colors"
              >
                <Receipt className="w-4 h-4" />
                <span>ดูหน้าค่าใช้จ่าย</span>
              </Link>
              <Link
                href="/products"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors"
              >
                <span>คลังหินขาย</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </Link>
              <Link
                href="/stone-freebies"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors"
              >
                <span>คลังหินของแถม</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </Link>
              <Link
                href="/packaging"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors"
              >
                <span>คลังแพ็คเกจจิ้ง</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </Link>
              <Link
                href="/freebies"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors"
              >
                <span>คลังของแถม</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </Link>
              <Link
                href="/stands"
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors"
              >
                <span>คลังขาตั้ง</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </Link>
            </div>
          </section>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">
            {/* ======================================================= */}
            {/* PART 1: Upload Receipt Images & Auto-Scan               */}
            {/* ======================================================= */}
            <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    อัปโหลดรูปใบเสร็จ / หน้าคำสั่งซื้อ (สูงสุด 5 หน้า)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    รองรับรูปแคปหน้าจอ Shopee หลายหน้า, ใบเสร็จร้านค้า และสลิปโอนเงิน ระบบจะย่อ WebP เก็บขึ้น R2 อัตโนมัติ
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowTextPanel((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-slate-500" />
                    <span>วางข้อความบิล</span>
                    {showTextPanel ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={isScanning || receiptFiles.length === 0}
                    onClick={() => void runReceiptScan()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                  >
                    {isScanning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ScanLine className="w-3.5 h-3.5" />
                    )}
                    <span>{isScanning ? 'กำลังอ่านใบเสร็จ...' : 'สแกนซ้ำอีกครั้ง'}</span>
                  </button>
                </div>
              </div>

              {/* Dropzone + Hidden Inputs */}
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) handleAddFiles(e.target.files);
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
                  if (e.target.files) handleAddFiles(e.target.files);
                  e.target.value = '';
                }}
              />

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  if (e.dataTransfer.files) handleAddFiles(e.dataTransfer.files);
                }}
                className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                  isDragging
                    ? 'border-purple-500 bg-purple-50/50'
                    : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                }`}
              >
                <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={receiptFiles.length >= 5}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-200 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-45"
                  >
                    <UploadCloud className="w-4 h-4 text-purple-600" />
                    <span>เลือกรูปใบเสร็จ ({receiptFiles.length}/5)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => cameraInputRef.current?.click()}
                    disabled={receiptFiles.length >= 5}
                    className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors cursor-pointer sm:hidden disabled:opacity-45"
                  >
                    <Camera className="w-4 h-4 text-slate-600" />
                    <span>ถ่ายรูปใบเสร็จ</span>
                  </button>

                  <span className="text-xs text-slate-500">
                    หรือลากไฟล์รูปมาวาง / กด Ctrl+V (Cmd+V) วางรูปจากคลิปบอร์ด — สแกนให้อัตโนมัติทันที
                  </span>
                </div>

                <div className="mt-2.5 flex items-center justify-center">
                  <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoScanOnUpload}
                      onChange={(e) => setAutoScanOnUpload(e.target.checked)}
                      className="w-3.5 h-3.5 text-purple-600 rounded focus:ring-purple-500"
                    />
                    <span>สแกนและเติมข้อมูลให้อัตโนมัติทันทีที่ใส่รูป</span>
                  </label>
                </div>

                {/* Uploaded Receipt Thumbnails */}
                {receiptFiles.length > 0 && (
                  <div className="mt-4 flex flex-wrap items-center justify-center sm:justify-start gap-3">
                    {receiptFiles.map((file, idx) => (
                      <div
                        key={file.id}
                        className="relative group w-24 h-28 rounded-xl overflow-hidden border border-slate-200 bg-white shrink-0"
                      >
                        <img
                          src={file.previewUrl}
                          alt={`ใบเสร็จหน้า ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-1 left-1 px-1.5 py-0.5 rounded-md bg-slate-900/75 text-white text-[10px] font-mono">
                          {idx + 1}/{receiptFiles.length}
                        </div>

                        {file.status === 'uploading' && (
                          <div className="absolute inset-0 bg-white/75 flex items-center justify-center">
                            <Loader2 className="w-5 h-5 text-purple-600 animate-spin" />
                          </div>
                        )}

                        {file.status === 'error' && (
                          <div
                            className="absolute inset-0 bg-rose-900/70 text-white text-[10px] p-1.5 flex flex-col items-center justify-center text-center"
                            title={file.errorMessage}
                          >
                            <AlertCircle className="w-4 h-4 mb-0.5" />
                            <span>อัปโหลดพลาด</span>
                          </div>
                        )}

                        <div className="absolute bottom-1 inset-x-1 flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => setLightboxIdx(idx)}
                            className="p-1.5 rounded-lg bg-white/90 hover:bg-white text-slate-800 border border-slate-200 cursor-pointer"
                            aria-label={`ดูใบเสร็จหน้า ${idx + 1}`}
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeReceiptFile(file.id)}
                            className="p-1.5 rounded-lg bg-white/90 hover:bg-rose-50 text-rose-600 border border-slate-200 cursor-pointer"
                            aria-label={`ลบใบเสร็จหน้า ${idx + 1}`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Scanning Progress Bar */}
              {isScanning && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-600 tabular-nums">
                    <span>{scanStageText || 'กำลังประมวลผลใบเสร็จ...'}</span>
                    <span className="font-semibold">{scanProgress}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-purple-600 transition-all duration-200"
                      style={{ width: `${Math.max(8, scanProgress)}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Scan Status Banner */}
              {scanNotice && (
                <div
                  className={`flex items-start gap-2.5 p-3.5 rounded-xl border text-xs ${
                    scanNotice.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : scanNotice.type === 'error'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                >
                  {scanNotice.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 shrink-0" />
                  )}
                  <span className="leading-relaxed">{scanNotice.message}</span>
                </div>
              )}

              {/* Optional Raw OCR / Paste Text Box */}
              {showTextPanel && (
                <div className="pt-2 space-y-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="raw-ocr-text"
                      className="text-xs font-semibold text-slate-700"
                    >
                      ข้อความใบเสร็จ (ผล OCR หรือคัดลอกจาก Shopee/LINE มาวาง)
                    </label>
                    <button
                      type="button"
                      onClick={handleParseFromRawText}
                      disabled={!rawOcrText.trim()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold transition-colors cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>แกะรายการจากข้อความนี้</span>
                    </button>
                  </div>
                  <textarea
                    id="raw-ocr-text"
                    rows={4}
                    value={rawOcrText}
                    onChange={(e) => setRawOcrText(e.target.value)}
                    placeholder="ตัวอย่าง:&#10;ร้าน: Shopee (NPP BOX)&#10;กล่องไทยโทน Size 0 (20 ใบ) x2 ฿358&#10;ยอดคำสั่งซื้อทั้งหมด ฿340"
                    className="w-full px-3.5 py-2.5 text-sm sm:text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                  />
                </div>
              )}
            </section>

            {/* ======================================================= */}
            {/* PART 2: Expense Bill Summary                            */}
            {/* ======================================================= */}
            <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  ข้อมูลบิลค่าใช้จ่าย (บันทึกลงหน้า /expenses)
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  {receiptFiles.filter((f) => f.r2Url).length} รูปใบเสร็จพร้อมแนบ
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label
                    htmlFor="intake-date"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    วันที่ใบเสร็จ *
                  </label>
                  <input
                    id="intake-date"
                    type="date"
                    required
                    value={expenseDate}
                    onChange={(e) => setExpenseDate(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="intake-category"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    หมวดค่าใช้จ่าย *
                  </label>
                  <select
                    id="intake-category"
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none font-medium text-slate-900"
                  >
                    {Object.entries(EXPENSE_CATEGORIES_CONFIG).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="intake-total"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    ยอดชำระสุทธิจริง (บาท) *
                  </label>
                  <input
                    id="intake-total"
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    placeholder="เช่น 358.00"
                    value={totalAmount}
                    onChange={(e) => setTotalAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none font-bold text-rose-600 tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="intake-title"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    ชื่อบิล / รายการ *
                  </label>
                  <input
                    id="intake-title"
                    type="text"
                    required
                    placeholder="เช่น กล่องพัสดุ Size 0 + ถุงซิปล็อค LAILA (Shopee)"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="intake-vendor"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    ร้านค้า / แพลตฟอร์ม
                  </label>
                  <input
                    id="intake-vendor"
                    type="text"
                    placeholder="เช่น Shopee (NPP BOX), ร้าน LP"
                    value={vendorName}
                    onChange={(e) => setVendorName(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label
                    htmlFor="intake-payment"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    วิธีชำระเงิน
                  </label>
                  <input
                    id="intake-payment"
                    type="text"
                    value={paymentMethod}
                    onChange={(e) => setPaymentMethod(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="intake-shipping"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    ค่าส่งในบิล (อ้างอิง)
                  </label>
                  <input
                    id="intake-shipping"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0"
                    value={shippingFee}
                    onChange={(e) => setShippingFee(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="intake-discount"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    โค้ดส่วนลด / Coins (อ้างอิง)
                  </label>
                  <input
                    id="intake-discount"
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0"
                    value={discountAmount}
                    onChange={(e) => setDiscountAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="intake-notes"
                    className="block text-xs font-semibold text-slate-700 mb-1"
                  >
                    หมายเหตุ / เลขคำสั่งซื้อ
                  </label>
                  <input
                    id="intake-notes"
                    type="text"
                    placeholder="เช่น เลขบิล Shopee"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                  />
                </div>
              </div>

              {/* Optional Stock Lot section when category === STOCK_LOT */}
              {category === 'STOCK_LOT' && (
                <div className="p-4 rounded-xl bg-purple-50/70 border border-purple-200 space-y-3">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoCreateLot}
                      onChange={(e) => setAutoCreateLot(e.target.checked)}
                      className="w-4 h-4 text-purple-600 rounded focus:ring-purple-500"
                    />
                    <span className="text-xs font-semibold text-purple-900 flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-purple-600" />
                      สร้าง Stock Lot ผูกกับสินค้าทุกชิ้นในบิลนี้
                    </span>
                  </label>
                  {autoCreateLot && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          รหัส Lot
                        </label>
                        <input
                          type="text"
                          value={lotCode}
                          onChange={(e) => setLotCode(e.target.value)}
                          className="w-full px-3 py-2 text-sm font-mono font-semibold bg-white border border-purple-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none text-purple-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          น้ำหนักรวมทั้งล็อต (กรัม)
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          placeholder="ไม่บังคับ"
                          value={totalWeightGrams}
                          onChange={(e) => setTotalWeightGrams(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-white border border-purple-200 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none tabular-nums"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* ======================================================= */}
            {/* PART 3: Countable Stock Line Items & Proration          */}
            {/* ======================================================= */}
            <section className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    รายการสต็อกที่นับเป็นชิ้นในบิลนี้ ({rows.length} รายการ)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    เลือกได้ว่าจะสร้าง SKU ใหม่, เติมสต็อกเข้า SKU เดิม (คำนวณต้นทุนถัวเฉลี่ยให้), หรือลงเฉพาะรายจ่าย
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex rounded-xl border border-slate-200 p-0.5 bg-slate-50 text-xs">
                    {(
                      [
                        { id: 'EQUAL', label: 'หารเท่ากันทุกชิ้น' },
                        { id: 'PROPORTIONAL', label: 'เฉลี่ยตามราคา' },
                        { id: 'MANUAL', label: 'กรอกทุนเอง' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setCostAllocationMode(opt.id)}
                        className={`px-2.5 py-1.5 rounded-lg font-semibold transition-colors cursor-pointer ${
                          costAllocationMode === opt.id
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {rows.length > 1 && (
                    <button
                      type="button"
                      onClick={handleMergeAllToSingleSku}
                      className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-xs font-semibold transition-colors cursor-pointer"
                      title="รวมทุกรายการในบิลนี้เป็น 1 SKU เดียว แล้วหารต้นทุนเท่ากันทุกชิ้น"
                    >
                      <Merge className="w-3.5 h-3.5" />
                      <span>รวมเป็น 1 รหัส SKU</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => addEmptyRow()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>เพิ่มรายการสินค้า</span>
                  </button>
                </div>
              </div>

              {/* Live Cost Proration Reconciliation Bar */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs tabular-nums">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
                  <div>
                    <span className="text-slate-500">รวมราคาหน้าป้าย:</span>{' '}
                    <strong className="text-slate-900">
                      ฿{summaryStats.grossSum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">ยอดจ่ายสุทธิบิล:</span>{' '}
                    <strong className="text-rose-600">
                      ฿{numericNetTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500">ส่วนต่าง (ส่ง/ส่วนลด):</span>{' '}
                    <strong
                      className={
                        summaryStats.diffFromGross < 0
                          ? 'text-emerald-700'
                          : summaryStats.diffFromGross > 0
                            ? 'text-amber-700'
                            : 'text-slate-700'
                      }
                    >
                      {summaryStats.diffFromGross >= 0 ? '+' : ''}฿
                      {summaryStats.diffFromGross.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-slate-700">
                  <span>
                    รับเข้าสุทธิ{' '}
                    <strong className="text-slate-900">
                      {summaryStats.totalNewPieces.toLocaleString()}
                    </strong>{' '}
                    ชิ้น
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    ใหม่ {summaryStats.createCount} • เติม {summaryStats.restockCount}
                    {summaryStats.expenseOnlyCount > 0 ? ` • รายจ่ายอย่างเดียว ${summaryStats.expenseOnlyCount}` : ''}
                  </span>
                </div>
              </div>

              {/* Empty State */}
              {rows.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-10 px-4 text-center space-y-3">
                  <PackagePlus className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-slate-800">
                      ยังไม่มีรายการสต็อกรายชิ้นในบิลนี้
                    </p>
                    <p className="text-xs text-slate-500 max-w-md mx-auto">
                      อัปโหลดรูปใบเสร็จด้านบนแล้วกด &ldquo;สแกนซ้ำอีกครั้ง&rdquo; หรือกดปุ่มด้านล่างเพื่อเพิ่มรายการสินค้าที่นับเป็นชิ้นด้วยตนเอง
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {WAREHOUSE_PRESETS.map((preset) => (
                      <button
                        key={preset.warehouse}
                        type="button"
                        onClick={() => addEmptyRow(preset.warehouse)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-semibold transition-colors cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5 text-purple-600" />
                        <span>เพิ่ม{preset.shortLabel}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {rows.map((row, index) => {
                    const pr = proratedMap.get(row.id);
                    const totalPieces = pr?.total_pieces || Math.max(1, row.pack_qty * row.pieces_per_pack);
                    const netUnitCost = pr?.net_unit_cost ?? 0;
                    const netLineTotal = pr?.net_line_total ?? 0;
                    const preset = getWarehousePreset(row.warehouse);
                    const selectedExisting = row.existing_product_id
                      ? productById.get(row.existing_product_id)
                      : null;

                    const filterTerm = (restockFilter[row.id] || '').trim().toLowerCase();
                    const filteredExistingProducts = filterTerm
                      ? sortedProducts.filter(
                          (p) =>
                            p.sku.toLowerCase().includes(filterTerm) ||
                            p.name.toLowerCase().includes(filterTerm) ||
                            (p.stone_type || '').toLowerCase().includes(filterTerm)
                        )
                      : sortedProducts;

                    const restockPreviewCost = selectedExisting
                      ? calculateRestockUnitCost(
                          selectedExisting.qty_on_hand,
                          selectedExisting.cost_price,
                          totalPieces,
                          netUnitCost,
                          row.restock_cost_strategy
                        )
                      : netUnitCost;

                    return (
                      <div
                        key={row.id}
                        className="rounded-xl border border-slate-200 p-4 space-y-3 bg-white"
                      >
                        {/* Row Header: Index + Mode Switcher + Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-slate-100 text-slate-700 text-xs font-bold tabular-nums">
                              {index + 1}
                            </span>

                            <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
                              {(
                                [
                                  { id: 'CREATE', label: 'สร้าง SKU ใหม่' },
                                  { id: 'RESTOCK', label: 'เติมสต็อก SKU เดิม' },
                                  { id: 'EXPENSE_ONLY', label: 'ลงแค่รายจ่าย' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => updateRow(row.id, { mode: opt.id })}
                                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                                    row.mode === opt.id
                                      ? 'bg-slate-900 text-white'
                                      : 'text-slate-600 hover:text-slate-900'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>

                            {row.confidence != null && (
                              <span className="text-[11px] text-slate-500 tabular-nums">
                                ความมั่นใจ {Math.round(row.confidence * 100)}%
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => duplicateRow(row)}
                              className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                              title="คัดลอกแถวนี้"
                              aria-label="คัดลอกรายการ"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => removeRow(row.id)}
                              className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="ลบแถวนี้"
                              aria-label="ลบรายการ"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {/* Row Body: RESTOCK Selector OR CREATE Fields */}
                        {row.mode === 'RESTOCK' ? (
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="sm:col-span-2 space-y-1.5">
                              <label className="block text-xs font-semibold text-slate-700">
                                เลือก SKU เดิมที่ต้องการเติมสต็อก *
                              </label>
                              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                <input
                                  type="text"
                                  placeholder="ค้นหา SKU หรือชื่อ..."
                                  value={restockFilter[row.id] || ''}
                                  onChange={(e) =>
                                    setRestockFilter((prev) => ({
                                      ...prev,
                                      [row.id]: e.target.value,
                                    }))
                                  }
                                  className="px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                                />
                                <select
                                  value={row.existing_product_id}
                                  onChange={(e) =>
                                    handleSelectExistingProduct(row.id, e.target.value)
                                  }
                                  className="sm:col-span-2 px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none font-medium"
                                >
                                  <option value="">
                                    {loadingCatalog
                                      ? 'กำลังโหลดคลังสินค้า...'
                                      : `-- เลือกสินค้า (${filteredExistingProducts.length} รายการ) --`}
                                  </option>
                                  {filteredExistingProducts.map((p) => (
                                    <option key={p.id} value={p.id}>
                                      [{p.sku}] {p.name} (คงเหลือ {p.qty_on_hand} • ทุน ฿{formatUnitCost(p.cost_price)})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </div>

                            <div>
                              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                                วิธีอัปเดตต้นทุนต่อชิ้น
                              </label>
                              <select
                                value={row.restock_cost_strategy}
                                onChange={(e) =>
                                  updateRow(row.id, {
                                    restock_cost_strategy: e.target
                                      .value as RestockCostStrategy,
                                  })
                                }
                                className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                              >
                                <option value="WEIGHTED_AVG">ถัวเฉลี่ยถ่วงน้ำหนัก (แนะนำ)</option>
                                <option value="LATEST_COST">ใช้ต้นทุนรอบใหม่นี้</option>
                                <option value="KEEP_OLD">คงต้นทุนเดิมไว้</option>
                              </select>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col sm:flex-row gap-3.5 items-start">
                            {/* Product Card Thumbnail Uploader (shows on /freebies, /packaging, /stands cards) */}
                            {row.mode === 'CREATE' && (
                              <div className="shrink-0">
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  รูปปกสินค้า
                                </label>
                                {row.r2_thumbnail_url ? (
                                  <div className="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                                    <img
                                      src={row.r2_thumbnail_url}
                                      alt={row.name || 'รูปสินค้า'}
                                      className="w-full h-full object-cover"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => updateRow(row.id, { r2_thumbnail_url: '' })}
                                      className="absolute top-1 right-1 p-1 rounded-md bg-white/90 hover:bg-rose-50 text-rose-600 border border-slate-200 cursor-pointer"
                                      aria-label="ลบรูปสินค้า"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <label className="w-20 h-20 rounded-xl border-2 border-dashed border-slate-200 hover:border-purple-400 bg-slate-50/70 flex flex-col items-center justify-center gap-1 text-[10px] font-semibold text-slate-500 cursor-pointer transition-colors">
                                    {row.thumbnail_uploading ? (
                                      <Loader2 className="w-4 h-4 text-purple-600 animate-spin" />
                                    ) : (
                                      <>
                                        <ImagePlus className="w-4 h-4 text-purple-600" />
                                        <span>ใส่รูปปก</span>
                                      </>
                                    )}
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        if (f) void handleRowThumbnailUpload(row.id, f);
                                        e.target.value = '';
                                      }}
                                    />
                                  </label>
                                )}
                              </div>
                            )}

                            <div className="flex-1 w-full grid grid-cols-1 sm:grid-cols-12 gap-3">
                              <div className="sm:col-span-5">
                                <label className="block text-xs font-semibold text-slate-700 mb-1">
                                  ชื่อสินค้า *
                                </label>
                                <input
                                  type="text"
                                  required
                                  placeholder="เช่น แม่เหล็กติดตู้เย็น คริสต์มาส"
                                  value={row.name}
                                  onChange={(e) => updateRow(row.id, { name: e.target.value })}
                                  className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                                />
                              </div>

                              {row.mode === 'CREATE' && (
                                <>
                                  <div className="sm:col-span-3">
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                      คลังปลายทาง
                                    </label>
                                    <select
                                      value={row.warehouse}
                                      onChange={(e) =>
                                        handleWarehouseChange(
                                          row.id,
                                          e.target.value as WarehouseCategory
                                        )
                                      }
                                      className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none font-medium"
                                    >
                                      {WAREHOUSE_PRESETS.map((w) => (
                                        <option key={w.warehouse} value={w.warehouse}>
                                          {w.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  <div className="sm:col-span-2">
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                      หมวดย่อย
                                    </label>
                                    <select
                                      value={row.stone_type}
                                      onChange={(e) =>
                                        handleSubCategoryChange(
                                          row.id,
                                          row.warehouse,
                                          e.target.value
                                        )
                                      }
                                      className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                                    >
                                      {preset.subCategories.map((sub) => (
                                        <option key={sub.label} value={sub.label}>
                                          {sub.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>

                                  <div className="sm:col-span-2">
                                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                                      รหัส SKU *
                                    </label>
                                    <input
                                      type="text"
                                      required
                                      value={row.sku}
                                      onChange={(e) =>
                                        updateRow(row.id, {
                                          sku: e.target.value.toUpperCase(),
                                        })
                                      }
                                      className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs font-mono font-semibold text-purple-800 bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                                    />
                                  </div>
                                </>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Row Numbers: Pack x Pieces = Total Pieces + Line Subtotal -> Net Unit Cost */}
                        <div className="grid grid-cols-2 sm:grid-cols-12 gap-3 pt-1 items-end">
                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              จำนวนแพ็ค/ชุด
                            </label>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              value={row.pack_qty}
                              onChange={(e) =>
                                updateRow(row.id, {
                                  pack_qty: Math.max(1, parseInt(e.target.value, 10) || 1),
                                })
                              }
                              className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none tabular-nums font-semibold"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              ชิ้นต่อแพ็ค
                            </label>
                            <input
                              type="number"
                              min={1}
                              step={1}
                              value={row.pieces_per_pack}
                              onChange={(e) =>
                                updateRow(row.id, {
                                  pieces_per_pack: Math.max(
                                    1,
                                    parseInt(e.target.value, 10) || 1
                                  ),
                                })
                              }
                              className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none tabular-nums font-semibold"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              รวมจำนวนชิ้น
                            </label>
                            <div className="px-3 py-2 min-h-[40px] rounded-lg bg-slate-100 border border-slate-200 text-xs font-bold text-slate-900 flex items-center justify-between tabular-nums">
                              <span>{totalPieces.toLocaleString()}</span>
                              <span className="text-[11px] font-normal text-slate-500">ชิ้น</span>
                            </div>
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              ราคาหน้าป้ายรวม (฿)
                            </label>
                            <input
                              type="number"
                              min={0}
                              step="0.01"
                              value={row.line_subtotal}
                              onChange={(e) =>
                                updateRow(row.id, {
                                  line_subtotal: Math.max(0, parseFloat(e.target.value) || 0),
                                })
                              }
                              className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none tabular-nums"
                            />
                          </div>

                          <div className="sm:col-span-2">
                            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                              {costAllocationMode === 'EQUAL'
                                ? 'ทุนสุทธิ/ชิ้น (หารเท่ากัน)'
                                : costAllocationMode === 'PROPORTIONAL'
                                  ? 'ทุนสุทธิ/ชิ้น (อัตโนมัติ)'
                                  : 'ทุนสุทธิ/ชิ้น (กรอกเอง)'}
                            </label>
                            {costAllocationMode !== 'MANUAL' ? (
                              <div className="px-3 py-2 min-h-[40px] rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800 flex items-center justify-between tabular-nums">
                                <span>฿{formatUnitCost(netUnitCost)}</span>
                                <span className="text-[10px] font-normal text-emerald-700">
                                  รวม ฿{netLineTotal.toLocaleString()}
                                </span>
                              </div>
                            ) : (
                              <input
                                type="number"
                                min={0}
                                step="0.01"
                                value={row.manual_unit_cost ?? netUnitCost}
                                onChange={(e) =>
                                  updateRow(row.id, {
                                    manual_unit_cost: Math.max(
                                      0,
                                      parseFloat(e.target.value) || 0
                                    ),
                                  })
                                }
                                className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-white border border-emerald-300 rounded-lg focus:ring-2 focus:ring-purple-500 outline-none tabular-nums font-bold text-emerald-800"
                              />
                            )}
                          </div>

                          <div className="col-span-2 sm:col-span-2">
                            {row.mode === 'CREATE' ? (
                              <>
                                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                  จุดเก็บ (ไม่บังคับ)
                                </label>
                                <input
                                  type="text"
                                  placeholder="เช่น ชั้น B2"
                                  value={row.storage_location}
                                  onChange={(e) =>
                                    updateRow(row.id, { storage_location: e.target.value })
                                  }
                                  className="w-full px-3 py-2 min-h-[40px] text-sm sm:text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                                />
                              </>
                            ) : (
                              <div className="text-[11px] text-slate-500 text-right tabular-nums pb-2">
                                {row.mode === 'EXPENSE_ONLY'
                                  ? 'บันทึกในยอดบิลเท่านั้น'
                                  : selectedExisting
                                    ? `ใหม่: ${selectedExisting.qty_on_hand + totalPieces} ชิ้น`
                                    : 'ยังไม่ได้เลือก SKU'}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Restock Live Weighted-Avg Preview */}
                        {row.mode === 'RESTOCK' && selectedExisting && (
                          <div className="px-3.5 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2 tabular-nums">
                            <span>
                              สต็อกเดิม <strong>{selectedExisting.qty_on_hand}</strong> ชิ้น + รับเพิ่ม{' '}
                              <strong className="text-emerald-700">+{totalPieces}</strong> → รวม{' '}
                              <strong className="text-slate-900">
                                {selectedExisting.qty_on_hand + totalPieces}
                              </strong>{' '}
                              ชิ้น
                            </span>
                            <span>
                              ต้นทุนเดิม ฿{formatUnitCost(selectedExisting.cost_price)} → ต้นทุนใหม่{' '}
                              <strong className="text-purple-700">
                                ฿{formatUnitCost(restockPreviewCost)}/ชิ้น
                              </strong>
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Error Banner (preserves all form input!) */}
            {submitError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
              >
                <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">ไม่สามารถบันทึกได้</p>
                  <p className="text-xs mt-0.5">{submitError}</p>
                </div>
              </div>
            )}

            {/* Submit Bar */}
            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
              <Link
                href="/expenses"
                className="inline-flex items-center justify-center px-4 py-3 min-h-[46px] rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-sm font-semibold transition-colors"
              >
                ยกเลิกและกลับหน้าค่าใช้จ่าย
              </Link>

              <button
                type="submit"
                disabled={isSubmitting}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[46px] rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>กำลังบันทึกค่าใช้จ่ายและอัปเดตสต็อก...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                      <span>
                      ตกลง &amp; บันทึกบิล{rows.length > 0 ? ` + รับเข้าสต็อก (${summaryStats.totalNewPieces.toLocaleString()} ชิ้น)` : ''}
                    </span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </main>

      {/* Receipt Lightbox Preview */}
      {lightboxIdx !== null && receiptFiles[lightboxIdx] && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
          onClick={() => setLightboxIdx(null)}
        >
          <div
            className="relative max-w-3xl w-full max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between text-white text-xs px-1">
              <span className="font-mono">
                หน้า {lightboxIdx + 1} / {receiptFiles.length} — {receiptFiles[lightboxIdx].name}
              </span>
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
                aria-label="ปิดรูปใบเสร็จ"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative flex items-center justify-center w-full">
              {receiptFiles.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIdx(
                      (lightboxIdx - 1 + receiptFiles.length) % receiptFiles.length
                    )
                  }
                  className="p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white mr-2 cursor-pointer"
                  aria-label="หน้าก่อนหน้า"
                >
                  <ChevronLeft className="w-5 h-5" />
                </button>
              )}

              <img
                src={receiptFiles[lightboxIdx].previewUrl}
                alt={`ใบเสร็จหน้า ${lightboxIdx + 1}`}
                className="max-h-[78vh] max-w-full rounded-xl object-contain bg-white"
              />

              {receiptFiles.length > 1 && (
                <button
                  type="button"
                  onClick={() =>
                    setLightboxIdx((lightboxIdx + 1) % receiptFiles.length)
                  }
                  className="p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white ml-2 cursor-pointer"
                  aria-label="หน้าถัดไป"
                >
                  <ChevronRight className="w-5 h-5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
