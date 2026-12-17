'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import SoldOutSash from '@/components/SoldOutSash';
import {
  fetchProducts,
  fetchStockLots,
  createProduct,
  updateProductStatus,
  deleteProduct,
  isNonStoneFreebie,
  isStoneFreebie,
  isStoneProduct,
  generateSmartSku,
  generateGiftSku,
  inferShapeFromSkuOrName,
  buildAutoProductName,
  generateSequentialSkus,
} from '@/lib/inventoryService';
import {
  Product,
  StockLot,
  ProductStatus,
  STATUS_CONFIG,
  STONE_SHAPES,
  AdCampaign,
  CAMPAIGN_COLORS_CONFIG,
} from '@/types';
import {
  PackageCheck,
  Search,
  Filter,
  LayoutGrid,
  List,
  Eye,
  EyeOff,
  Copy,
  Check,
  Video,
  FolderOpen,
  PlusCircle,
  Sparkles,
  Scale,
  MapPin,
  ExternalLink,
  DollarSign,
  Layers,
  ChevronDown,
  X,
  FileSpreadsheet,
  Trash2,
  Pencil,
  Save,
  Printer,
  Gift,
  Tag,
  TableProperties,
} from 'lucide-react';
import GoogleSheetsModal from '@/components/GoogleSheetsModal';
import BarcodePrintModal from '@/components/BarcodePrintModal';
import DimensionInputs from '@/components/DimensionInputs';
import BulkPieceRows, {
  BulkPieceInput,
  resolveBulkPieceRows,
} from '@/components/BulkPieceRows';
import ImageUploader from '@/components/ImageUploader';
import VideoUploader from '@/components/VideoUploader';
import StoneTypeCombobox from '@/components/StoneTypeCombobox';
import StoneShapeIcon from '@/components/StoneShapeIcon';
import PrepQuickFillSheet from '@/components/PrepQuickFillSheet';
import {
  StoneShapeItem,
  StoneTypeItem,
  getStoneShapes,
  getStoneTypes,
  saveStoneTypes,
  getHideCostPreference,
  setHideCostPreference,
  fetchCloudSettings,
} from '@/lib/settingsService';

export default function ProductsPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [lots, setLots] = useState<StockLot[]>([]);
  const [loading, setLoading] = useState(true);
  const [showSheetsModal, setShowSheetsModal] = useState(false);
  const [showBarcodeModal, setShowBarcodeModal] = useState(false);
  const [barcodeTargetProducts, setBarcodeTargetProducts] = useState<Product[]>([]);

  const openBarcodeModal = (items?: Product[]) => {
    setBarcodeTargetProducts(items && items.length > 0 ? items : []);
    setShowBarcodeModal(true);
  };

  // Customer View Mode: hides cost_price & min_price (Defaults to TRUE)
  const [isCustomerView, setIsCustomerView] = useState(true);

  // Filter & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedStatus, setSelectedStatus] = useState<string>('');
  const [selectedLotId, setSelectedLotId] = useState<string>('');
  const [selectedLocation, setSelectedLocation] = useState<string>('');
  const [showLocationMenu, setShowLocationMenu] = useState(false);
  const locationMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!showLocationMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (locationMenuRef.current && !locationMenuRef.current.contains(e.target as Node)) {
        setShowLocationMenu(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowLocationMenu(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [showLocationMenu]);
  const [selectedCampaignTag, setSelectedCampaignTag] = useState<string>('');
  const [campaigns, setCampaigns] = useState<AdCampaign[]>([]);
  const [productTypeFilter, setProductTypeFilter] = useState<'ALL' | 'SALE' | 'FREEBIE'>('ALL');
  const [printStatusFilter, setPrintStatusFilter] = useState<'ALL' | 'UNPRINTED' | 'PRINTED'>('ALL');
  const [printedMap, setPrintedMap] = useState<Record<string, string>>({});
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [showQuickFill, setShowQuickFill] = useState(false);

  // Read ?lot= and ?type= parameter from URL on load
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const paramLot = params.get('lot');
      if (paramLot) setSelectedLotId(paramLot);
      const paramStatus = params.get('status');
      if (paramStatus) setSelectedStatus(paramStatus);
      const paramType = params.get('type');
      if (paramType === 'freebie' || paramType === 'gift') {
        setProductTypeFilter('FREEBIE');
      }
    }
  }, []);

  // Compute Active Lot stats for instant progress tracking
  const activeLot = useMemo(() => {
    if (!selectedLotId) return null;
    return lots.find((l) => l.id === selectedLotId) || null;
  }, [selectedLotId, lots]);

  const activeLotStats = useMemo(() => {
    if (!selectedLotId) return null;
    const lotProds = products.filter((p) => p.lot_id === selectedLotId);
    const count = lotProds.length;
    const totalWeight = lotProds.reduce((sum, p) => sum + (Number(p.weight_grams) || 0), 0);
    const totalCost = lotProds.reduce((sum, p) => sum + (Number(p.cost_price) || 0), 0);
    const totalSelling = lotProds.reduce((sum, p) => sum + (Number(p.selling_price) || 0), 0);
    return { count, totalWeight, totalCost, totalSelling };
  }, [selectedLotId, products]);

  // Toast Notification state
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Detail Modal
  const [activeModalProduct, setActiveModalProduct] = useState<Product | null>(null);
  // Damaged / Convert to Freebie Modal
  const [damagedModalProduct, setDamagedModalProduct] = useState<Product | null>(null);
  const [damagedNote, setDamagedNote] = useState('');
  const [isHandlingDamaged, setIsHandlingDamaged] = useState(false);
  // Edit Modal
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editForm, setEditForm] = useState<Partial<Product>>({});
  const [editShape, setEditShape] = useState<string>('Sphere');
  const [editNameManuallyEdited, setEditNameManuallyEdited] = useState<boolean>(false);
  const [editBulkWeightMode, setEditBulkWeightMode] = useState<'EQUAL' | 'DIFFERENT'>('EQUAL');
  const [editBulkPieces, setEditBulkPieces] = useState<Record<number, BulkPieceInput>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [stones, setStones] = useState<StoneTypeItem[]>([]);
  const [shapes, setShapes] = useState<StoneShapeItem[]>([]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 2500);
  };

  useEffect(() => {
    setIsCustomerView(getHideCostPreference());
    setStones(getStoneTypes());
    setShapes(getStoneShapes());
    fetchCloudSettings().then((cloud) => {
      if (cloud) {
        if (typeof cloud.hideCost === 'boolean') {
          setIsCustomerView(cloud.hideCost);
        }
        if (cloud.stones && cloud.stones.length > 0) {
          setStones(cloud.stones);
        }
        if (cloud.shapes && cloud.shapes.length > 0) {
          setShapes(cloud.shapes);
        }
      }
    });
    async function load() {
      setLoading(true);
      try {
        const [p, l, cRes, bpRes] = await Promise.all([
          fetchProducts(),
          fetchStockLots(),
          fetch('/api/campaigns').then((r) => r.json()).catch(() => ({ campaigns: [] })),
          fetch('/api/products/barcode-printed').then((r) => r.json()).catch(() => ({ printed: {} })),
        ]);
        setProducts(p);
        setLots(l);
        if (Array.isArray(cRes?.campaigns)) {
          setCampaigns(cRes.campaigns);
        }
        if (bpRes?.printed && typeof bpRes.printed === 'object') {
          setPrintedMap(bpRes.printed);
        }
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  const handleDeleteProduct = async (id: string, sku: string) => {
    if (!confirm(`ยืนยันการลบสินค้า "${sku}" ออกจากสต็อก? (การลบนี้ไม่สามารถย้อนกลับได้)`)) {
      return;
    }
    const ok = await deleteProduct(id);
    if (ok) {
      setProducts((prev) => prev.filter((p) => p.id !== id));
      if (activeModalProduct?.id === id) setActiveModalProduct(null);
      showToast(`ลบสินค้า ${sku} สำเร็จแล้ว`);
    } else {
      alert('เกิดข้อผิดพลาดในการลบสินค้า');
    }
  };

  const handleSubmitDamagedAction = async (action: 'DAMAGED' | 'CONVERT_TO_FREEBIE') => {
    if (!damagedModalProduct) return;
    setIsHandlingDamaged(true);
    try {
      const res = await fetch('/api/products/handle-damaged', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: damagedModalProduct.id,
          action,
          note: damagedNote,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data?.error || 'เกิดข้อผิดพลาดในการดำเนินการ');
        return;
      }
      if (data.product) {
        setProducts((prev) =>
          prev.map((p) => (p.id === data.product.id ? { ...p, ...data.product } : p))
        );
      }
      showToast(
        action === 'CONVERT_TO_FREEBIE'
          ? `🎁 ย้าย ${data.product?.sku || damagedModalProduct.sku} ไปคลังหินของแถมแล้ว!`
          : `💔 บันทึก ${damagedModalProduct.sku} เป็นแตกเสียหาย (DAMAGED) แล้ว`
      );
      setDamagedModalProduct(null);
      setDamagedNote('');
    } catch (err) {
      console.error(err);
      alert('เกิดข้อผิดพลาดในการบันทึก');
    } finally {
      setIsHandlingDamaged(false);
    }
  };

  const openEditModal = (product: Product) => {
    const detectedShape = inferShapeFromSkuOrName(
      product.sku,
      product.name,
      product.storage_location,
      shapes
    );
    const hasRealStone = Boolean(product.stone_type && product.stone_type !== 'รอระบุชนิดหิน');
    const detectedStone = hasRealStone ? product.stone_type : stones[0]?.id || 'Amethyst';
    const isFreebieItem = Boolean(product.is_freebie || product.sku?.startsWith('GIFT'));
    const isDraftSku = Boolean(product.sku?.startsWith('DRAFT-'));
    const isDraftAutoName =
      !product.name ||
      product.name.startsWith('หินรอลงข้อมูล') ||
      /^.+\s#\d+$/.test(product.name.trim());
    const otherSkus = products.filter((p) => p.id !== product.id).map((p) => p.sku);

    const autoSku = isDraftSku
      ? isFreebieItem
        ? generateGiftSku(otherSkus, {
            isStone: true,
            stoneType: detectedStone,
            shapeId: detectedShape,
            customShapes: shapes,
            customStones: stones,
          })
        : generateSmartSku(detectedStone, otherSkus, detectedShape, shapes, stones)
      : product.sku;

    const autoName = buildAutoProductName(detectedStone, detectedShape, isFreebieItem);
    const initialName = isDraftAutoName ? autoName : product.name;
    const isManualName = !isDraftAutoName && Boolean(product.name && product.name.trim() !== autoName);

    setEditingProduct(product);
    setEditShape(detectedShape);
    setEditNameManuallyEdited(isManualName);
    setEditBulkWeightMode('EQUAL');
    setEditBulkPieces({
      0: {
        weight: product.weight_grams != null ? String(product.weight_grams) : '',
        dimensions: product.dimensions || '',
        costPrice: product.cost_price ? String(product.cost_price) : '',
        sellingPrice: product.selling_price ? String(product.selling_price) : '',
        minPrice: product.min_price != null ? String(product.min_price) : '',
      },
    });
    setEditForm({
      sku: autoSku,
      lot_id: product.lot_id,
      status: product.status,
      item_type: product.item_type || 'UNIQUE',
      is_freebie: isFreebieItem,
      name: initialName,
      stone_type: detectedStone,
      weight_grams: product.weight_grams,
      dimensions: product.dimensions,
      grade_origin: product.grade_origin === 'รอลงข้อมูลเพิ่มเติม' ? '' : product.grade_origin,
      cost_price: product.status === 'PREP' && !product.cost_price ? undefined : product.cost_price,
      selling_price: product.status === 'PREP' && !product.selling_price ? undefined : product.selling_price,
      min_price: product.min_price,
      storage_location: product.storage_location || detectedShape,
      campaign_tag: product.campaign_tag || null,
      qty_on_hand: product.qty_on_hand,
      r2_thumbnail_url: product.r2_thumbnail_url,
      drive_video_url: product.drive_video_url,
      drive_media_folder_url: product.drive_media_folder_url,
    });
    setActiveModalProduct(null);
  };

  const editOtherSkus = useMemo(
    () => products.filter((p) => p.id !== editingProduct?.id).map((p) => p.sku),
    [products, editingProduct?.id]
  );

  const syncEditIdentity = (updates: {
    shape?: string;
    stone?: string;
    freebie?: boolean;
  }) => {
    const prevShape = editShape;
    const nextShape = updates.shape ?? editShape;
    const nextStone = updates.stone ?? (editForm.stone_type || stones[0]?.id || 'Amethyst');
    const nextFreebie = updates.freebie ?? Boolean(editForm.is_freebie);

    if (updates.shape !== undefined) {
      setEditShape(nextShape);
    }
    setEditBulkPieces((prev) => {
      const next: Record<number, BulkPieceInput> = {};
      for (const [k, v] of Object.entries(prev)) {
        const { sku: _s, ...rest } = v;
        next[Number(k)] = rest;
      }
      return next;
    });

    const nextSku = nextFreebie
      ? generateGiftSku(editOtherSkus, {
          isStone: true,
          stoneType: nextStone,
          shapeId: nextShape,
          customShapes: shapes,
          customStones: stones,
        })
      : generateSmartSku(nextStone, editOtherSkus, nextShape, shapes, stones);

    setEditForm((f) => {
      const prevLoc = (f.storage_location || '').trim();
      const shouldSyncLoc =
        updates.shape !== undefined &&
        (!prevLoc || prevLoc === prevShape || shapes.some((s) => s.id === prevLoc));

      return {
        ...f,
        stone_type: nextStone,
        is_freebie: nextFreebie,
        sku: nextSku,
        ...(nextFreebie ? { selling_price: 0, min_price: 0 } : {}),
        ...(shouldSyncLoc ? { storage_location: nextShape } : {}),
        ...(!editNameManuallyEdited
          ? { name: buildAutoProductName(nextStone, nextShape, nextFreebie) }
          : {}),
      };
    });
  };

  const editSelectedLot = editForm.lot_id ? lots.find((l) => l.id === editForm.lot_id) : undefined;
  const editLotProducts = editSelectedLot
    ? products.filter((p) => p.lot_id === editSelectedLot.id)
    : [];
  const editLotCount = editLotProducts.length;
  const editLotTotalWeight = editLotProducts.reduce(
    (sum, p) => sum + (Number(p.weight_grams) || 0),
    0
  );
  const editLotAllocatedCost = editLotProducts.reduce(
    (sum, p) => sum + (Number(p.cost_price) || 0),
    0
  );

  const conflictingEditSkuProduct = editingProduct
    ? products.find(
        (p) =>
          p.id !== editingProduct.id &&
          p.sku.trim().toUpperCase() === (editForm.sku || '').trim().toUpperCase()
      )
    : undefined;

  const isEditBulk = editForm.item_type === 'BULK';
  const editBulkCount = isEditBulk ? Math.max(2, Number(editForm.qty_on_hand) || 2) : 1;
  const isEditSplitByWeight = isEditBulk && editBulkWeightMode === 'DIFFERENT';

  const editBulkAutoSkus = useMemo(
    () => generateSequentialSkus(editForm.sku || '', editBulkCount, editOtherSkus),
    [editForm.sku, editBulkCount, editOtherSkus]
  );

  const editBulkResolved = useMemo(
    () =>
      resolveBulkPieceRows(
        editBulkCount,
        editBulkAutoSkus,
        editBulkPieces,
        editOtherSkus,
        Boolean(editForm.is_freebie)
      ),
    [editBulkCount, editBulkAutoSkus, editBulkPieces, editOtherSkus, editForm.is_freebie]
  );

  const editBulkSkus = editBulkResolved.rows.map((r) => r.sku);
  const editBulkHasInvalidOrDupSku = isEditSplitByWeight && editBulkResolved.hasInvalidOrDupSku;
  const editBulkTotalWeight = editBulkResolved.totalWeight;

  const handleEditSave = async (overrideStatus?: ProductStatus) => {
    if (!editingProduct) return;
    const cleanSku = (editForm.sku || '').trim().toUpperCase();
    if (!cleanSku) {
      alert('กรุณากรอกรหัส SKU');
      return;
    }

    if (isEditSplitByWeight) {
      if (editBulkHasInvalidOrDupSku) {
        alert('พบรหัส SKU ว่างหรือซ้ำในรายการแยกชิ้น กรุณาตรวจสอบรหัสหน้าช่องน้ำหนักอีกครั้ง');
        return;
      }
    } else if (conflictingEditSkuProduct) {
      alert(
        `รหัส SKU "${cleanSku}" ซ้ำกับสินค้า "${conflictingEditSkuProduct.name}" ที่มีอยู่ในคลังแล้ว กรุณาใช้รหัสอื่น`
      );
      return;
    }

    setIsSaving(true);
    try {
      const finalStatus = overrideStatus || editForm.status || 'AVAILABLE';

      if (isEditSplitByWeight) {
        const firstRow = editBulkResolved.rows[0];
        const firstSku = firstRow.sku.trim().toUpperCase();
        const isGift = Boolean(editForm.is_freebie);
        const firstPayload = {
          ...editForm,
          sku: firstSku,
          item_type: 'UNIQUE' as const,
          qty_on_hand: 1,
          weight_grams: firstRow.weight ? parseFloat(firstRow.weight) : null,
          dimensions: firstRow.dimensions.trim() || null,
          cost_price: parseFloat(firstRow.costPrice) || 0,
          selling_price: isGift ? 0 : parseFloat(firstRow.sellingPrice) || 0,
          min_price: isGift ? 0 : firstRow.minPrice ? parseFloat(firstRow.minPrice) : null,
          status: finalStatus,
        };

        const res = await fetch(`/api/products?id=${editingProduct.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(firstPayload),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'Update failed');
        }
        await res.json();

        const extraCreated: Product[] = [];
        for (let i = 1; i < editBulkResolved.rows.length; i++) {
          const row = editBulkResolved.rows[i];
          const pieceSku = row.sku.trim().toUpperCase();
          const created = await createProduct({
            sku: pieceSku,
            lot_id: editForm.lot_id || null,
            name: (editForm.name || editingProduct.name).trim(),
            stone_type: editForm.stone_type || editingProduct.stone_type,
            item_type: 'UNIQUE',
            is_freebie: isGift,
            weight_grams: row.weight ? parseFloat(row.weight) : null,
            dimensions: row.dimensions.trim() || null,
            grade_origin: editForm.grade_origin || null,
            cost_price: parseFloat(row.costPrice) || 0,
            selling_price: isGift ? 0 : parseFloat(row.sellingPrice) || 0,
            min_price: isGift ? 0 : row.minPrice ? parseFloat(row.minPrice) : null,
            qty_on_hand: 1,
            status: finalStatus,
            r2_thumbnail_url: editForm.r2_thumbnail_url || null,
            r2_gallery_urls: editingProduct.r2_gallery_urls || [],
            drive_video_url: editForm.drive_video_url || null,
            drive_media_folder_url: editForm.drive_media_folder_url || null,
            storage_location: editForm.storage_location || null,
            campaign_tag: editForm.campaign_tag || null,
          });
          extraCreated.push(created);
        }

        setProducts((prev) => [
          ...extraCreated.reverse(),
          ...prev.map((p) => (p.id === editingProduct.id ? { ...p, ...firstPayload } : p)),
        ]);
        setEditingProduct(null);
        showToast(
          `แยกบันทึก ${editBulkCount} ชิ้น (${editBulkSkus[0]} – ${editBulkSkus[editBulkCount - 1]}) สำเร็จแล้ว ✓`
        );
      } else {
        const payload = {
          ...editForm,
          cost_price: Number(editForm.cost_price) || 0,
          selling_price: Number(editForm.selling_price) || 0,
          sku: cleanSku,
          qty_on_hand:
            editForm.item_type === 'BULK'
              ? Math.max(2, Number(editForm.qty_on_hand) || 2)
              : Number(editForm.qty_on_hand ?? 1),
          ...(overrideStatus ? { status: overrideStatus } : {}),
        };
        const res = await fetch(`/api/products?id=${editingProduct.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || 'Update failed');
        }
        await res.json();
        setProducts((prev) =>
          prev.map((p) => (p.id === editingProduct.id ? { ...p, ...payload } : p))
        );
        setEditingProduct(null);
        showToast(`แก้ไขสินค้า ${cleanSku} สำเร็จแล้ว ✓`);
      }
    } catch (err: any) {
      alert(err?.message || 'เกิดข้อผิดพลาดในการแก้ไขสินค้า');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetTestData = async () => {
    if (!confirm('⚠️ คำเตือน: คุณต้องการ "ล้างข้อมูลสินค้าทดสอบทั้งหมด" ใช่หรือไม่? เพื่อให้สต็อกกลับมาว่างสะอาดพร้อมใส่สินค้าจริง')) {
      return;
    }
    const ok = await fetch('/api/reset-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: 'products' }),
    }).then((r) => r.ok);
    if (ok) {
      setProducts([]);
      showToast('ล้างข้อมูลสินค้าทดสอบเรียบร้อยแล้ว');
    } else {
      alert('เกิดข้อผิดพลาดในการล้างข้อมูล');
    }
  };

  // Separate stone products vs non-stone freebies & packaging cleanly
  const stoneProducts = useMemo(
    () => products.filter((p) => isStoneProduct(p)),
    [products]
  );

  const prepProducts = useMemo(
    () => stoneProducts.filter((p) => p.status === 'PREP'),
    [stoneProducts]
  );

  const prepCount = prepProducts.length;

  const stoneFreebiesCount = useMemo(
    () => products.filter((p) => isStoneFreebie(p)).length,
    [products]
  );

  const nonStoneFreebiesCount = useMemo(
    () => products.filter((p) => isNonStoneFreebie(p)).length,
    [products]
  );

  // Distinct storage locations available across stone products only
  const availableLocations = useMemo(() => {
    const locSet = new Set<string>();
    stoneProducts.forEach((p) => {
      if (p.storage_location) locSet.add(p.storage_location);
    });
    return Array.from(locSet).sort();
  }, [stoneProducts]);

  const isPrintableStone = (p: Product) => {
    const sku = (p.sku || '').toUpperCase();
    return (
      !sku.startsWith('DRAFT-') &&
      !sku.startsWith('GIFT') &&
      !p.is_freebie &&
      p.status !== 'PREP' &&
      p.status !== 'SOLD'
    );
  };

  const unprintedStones = useMemo(
    () => stoneProducts.filter((p) => isPrintableStone(p) && !printedMap[p.id]),
    [stoneProducts, printedMap]
  );

  const handleMarkBarcodePrinted = async (productIds: string[]) => {
    if (!productIds || productIds.length === 0) return;
    const now = new Date().toISOString();
    setPrintedMap((prev) => {
      const next = { ...prev };
      productIds.forEach((id) => {
        if (id) next[id] = now;
      });
      return next;
    });
    try {
      const res = await fetch('/api/products/barcode-printed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ productIds, printed: true }),
      });
      const data = await res.json();
      if (data?.printed && typeof data.printed === 'object') {
        setPrintedMap(data.printed);
      }
      showToast(`บันทึกสถานะปริ้นรหัสแล้ว (${productIds.length} รายการ)`);
    } catch {
      // optimistic state already updated
    }
  };

  // Filtered products list
  const filteredProducts = useMemo(() => {
    return stoneProducts.filter((p) => {
      if (productTypeFilter === 'FREEBIE' && !p.sku?.toUpperCase().startsWith('GIFT')) {
        return false;
      }
      if (productTypeFilter === 'SALE' && p.sku?.toUpperCase().startsWith('GIFT')) {
        return false;
      }

      if (printStatusFilter === 'UNPRINTED') {
        if (!isPrintableStone(p) || Boolean(printedMap[p.id])) return false;
      } else if (printStatusFilter === 'PRINTED') {
        if (!isPrintableStone(p) || !printedMap[p.id]) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchSku = p.sku.toLowerCase().includes(q);
        const matchName = p.name.toLowerCase().includes(q);
        const matchStone = p.stone_type.toLowerCase().includes(q);
        const matchLoc = p.storage_location?.toLowerCase().includes(q) || false;
        if (!matchSku && !matchName && !matchStone && !matchLoc) {
          return false;
        }
      }

      if (selectedStatus && p.status !== selectedStatus) {
        return false;
      }

      if (selectedLotId && p.lot_id !== selectedLotId) {
        return false;
      }

      if (selectedLocation && p.storage_location !== selectedLocation) {
        return false;
      }

      if (selectedCampaignTag === '__NONE__' && p.campaign_tag) {
        return false;
      } else if (
        selectedCampaignTag &&
        selectedCampaignTag !== '__NONE__' &&
        p.campaign_tag !== selectedCampaignTag
      ) {
        return false;
      }

      return true;
    });
  }, [
    stoneProducts,
    searchQuery,
    selectedStatus,
    selectedLotId,
    selectedLocation,
    selectedCampaignTag,
    productTypeFilter,
    printStatusFilter,
    printedMap,
  ]);

  // Copy Video Link to Clipboard with Toast
  const handleCopyVideoUrl = (p: Product) => {
    if (!p.drive_video_url) {
      showToast('⚠️ ชิ้นนี้ยังไม่ได้ระบุลิงก์วิดีโอ');
      return;
    }
    navigator.clipboard.writeText(p.drive_video_url);
    showToast(`✅ คัดลอกลิงก์วิดีโอ ${p.sku} เรียบร้อย!`);
  };

  // Quick Status Changer
  const handleQuickStatusChange = async (
    p: Product,
    newStatus: ProductStatus
  ) => {
    try {
      const updated = await updateProductStatus(p.id, newStatus);
      if (updated) {
        setProducts((prev) =>
          prev.map((item) => (item.id === p.id ? updated : item))
        );
        if (activeModalProduct?.id === p.id) {
          setActiveModalProduct(updated);
        }
        showToast(
          `เปลี่ยนสถานะเป็น ${STATUS_CONFIG[newStatus].label.split(' (')[0]} สำเร็จ!`
        );
      }
    } catch (err: any) {
      console.error(err);
      alert('เปลี่ยนสถานะล้มเหลว: ' + err.message);
    }
  };

  // Duplicate Product: copy data and navigate to New Stock Entry
  const handleDuplicateProduct = (p: Product) => {
    if (typeof window !== 'undefined') {
      sessionStorage.setItem('crystal_duplicate_item', JSON.stringify(p));
      router.push(`/products/new?duplicate=${encodeURIComponent(p.sku)}`);
    }
  };

  return (
    <div className="min-h-screen flex flex-col pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-12 bg-slate-50 md:pl-64 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-0">
      <Navbar />

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-24 md:bottom-8 right-4 md:right-8 z-50 bg-slate-900 text-white px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-2.5 text-xs sm:text-sm font-semibold animate-in fade-in slide-in-from-bottom duration-200 border border-slate-700">
          <Sparkles className="w-4 h-4 text-amber-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      <main className="max-w-7xl w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-5 flex-1">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-5 border-b border-zinc-200">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900">
              คลังหิน
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 mt-0.5 tabular-nums">
              พบ {filteredProducts.length} ชิ้น (ทั้งหมด {stoneProducts.length} ชิ้น)
            </p>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto justify-start sm:justify-end flex-wrap">
            {/* Discreet Hide/Show Cost Toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !isCustomerView;
                setIsCustomerView(next);
                setHideCostPreference(next);
                showToast(next ? 'ซ่อนราคาทุนแล้ว' : 'แสดงราคาทุนแล้ว');
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer transition-colors border bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50"
              title={isCustomerView ? 'คลิกเพื่อแสดงราคาทุน' : 'คลิกเพื่อซ่อนราคาทุน'}
            >
              {isCustomerView ? (
                <>
                  <EyeOff className="w-3.5 h-3.5 text-zinc-400" />
                  <span>ซ่อนทุน</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5 text-zinc-700" />
                  <span>แสดงทุน</span>
                </>
              )}
            </button>

            {/* Barcode Label Print Button */}
            <button
              type="button"
              onClick={() => openBarcodeModal()}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-50 font-semibold text-xs cursor-pointer transition-colors"
              title="พิมพ์สติกเกอร์บาร์โค้ดติดหิน"
            >
              <Printer className="w-3.5 h-3.5 text-zinc-500" />
              <span>ปริ้นบาร์โค้ด</span>
            </button>

            {/* Batch Print Unprinted Stones Button */}
            <button
              type="button"
              disabled={unprintedStones.length === 0}
              onClick={() => openBarcodeModal(unprintedStones)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-semibold text-xs border transition-colors tabular-nums ${
                unprintedStones.length > 0
                  ? 'bg-purple-50 text-purple-800 border-purple-200 hover:bg-purple-100 cursor-pointer'
                  : 'bg-zinc-50 text-zinc-400 border-zinc-200 cursor-not-allowed'
              }`}
              title="เปิดหน้าพิมพ์รวมเฉพาะหินที่ลงรหัสแล้วและยังไม่เคยปริ้น (ไม่รวม DRAFT และชิ้นที่ขายแล้ว)"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>ปริ้นที่ยังไม่ได้ปริ้น ({unprintedStones.length})</span>
            </button>

            {/* Google Sheets Live Feed Button */}
            <button
              type="button"
              onClick={() => setShowSheetsModal(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-50 font-semibold text-xs cursor-pointer transition-colors"
              title="ดึงข้อมูลสต็อกไปแสดงผลบน Google Sheets"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-500" />
              <span>Sheets</span>
            </button>

            {/* Link to Add Freebie directly */}
            <Link
              href="/products/new?mode=freebie"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-50 font-semibold text-xs transition-colors"
            >
              <Gift className="w-3.5 h-3.5 text-zinc-500" />
              <span>ลงของแถม</span>
            </Link>

            {/* Link to Add Product (Single Primary Accent) */}
            <Link
              href="/products/new"
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-semibold text-xs transition-colors"
            >
              <PlusCircle className="w-3.5 h-3.5" />
              <span>รับหินเข้า</span>
            </Link>
          </div>
        </div>

        {/* Search, Filter & Layout bar */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            {/* Search input */}
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="ค้นหา SKU, ชื่อหิน, ชนิดแร่ หรือที่เก็บ..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-zinc-200 rounded-xl outline-none focus:border-zinc-900 transition"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Quick links + Layout switch */}
            <div className="flex items-center gap-2 self-end sm:self-center flex-wrap">
              <button
                type="button"
                onClick={() =>
                  setSelectedStatus((prev) => (prev === 'PREP' ? '' : 'PREP'))
                }
                className={`px-3 py-2 rounded-xl font-medium text-xs transition border cursor-pointer tabular-nums ${
                  selectedStatus === 'PREP'
                    ? 'bg-amber-600 text-white border-amber-600'
                    : prepCount > 0
                    ? 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                    : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50'
                }`}
              >
                รอลงข้อมูล ({prepCount})
              </button>
              {prepCount > 0 && (
                <button
                  type="button"
                  onClick={() => setShowQuickFill((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl font-semibold text-xs transition border cursor-pointer tabular-nums ${
                    showQuickFill
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  }`}
                  title="เปิดตารางกรอกข้อมูลรวดเดียวเหมือน Excel สำหรับรายการ PREP"
                >
                  <TableProperties className="w-3.5 h-3.5" />
                  <span>กรอกด่วนแบบตาราง ({prepCount})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  setPrintStatusFilter((prev) => (prev === 'UNPRINTED' ? 'ALL' : 'UNPRINTED'))
                }
                className={`px-3 py-2 rounded-xl font-medium text-xs transition border cursor-pointer tabular-nums ${
                  printStatusFilter === 'UNPRINTED'
                    ? 'bg-purple-700 text-white border-purple-700'
                    : unprintedStones.length > 0
                    ? 'bg-purple-50 text-purple-900 border-purple-200 hover:bg-purple-100'
                    : 'bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50'
                }`}
              >
                รอปริ้นรหัส ({unprintedStones.length})
              </button>
              <Link
                href="/stone-freebies"
                className="px-3 py-2 rounded-xl bg-white hover:bg-zinc-50 text-zinc-600 border border-zinc-200 font-medium text-xs transition"
              >
                หินของแถม ({stoneFreebiesCount})
              </Link>
              <Link
                href="/freebies"
                className="px-3 py-2 rounded-xl bg-white hover:bg-zinc-50 text-zinc-600 border border-zinc-200 font-medium text-xs transition"
              >
                ของแถม ({nonStoneFreebiesCount})
              </Link>
              <div className="flex items-center bg-white p-1 rounded-xl border border-zinc-200">
                <button
                  onClick={() => setViewMode('grid')}
                  className={`p-1.5 rounded-lg transition ${
                    viewMode === 'grid'
                      ? 'bg-zinc-900 text-white'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                  title="การ์ดรูปภาพ (Grid)"
                >
                  <LayoutGrid className="w-4 h-4" />
                </button>
                <button
                  onClick={() => setViewMode('table')}
                  className={`p-1.5 rounded-lg transition ${
                    viewMode === 'table'
                      ? 'bg-zinc-900 text-white'
                      : 'text-zinc-500 hover:text-zinc-800'
                  }`}
                  title="ตาราง (Table)"
                >
                  <List className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>

          {/* Filters: Status, Lot ID, Location & Campaign */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">

            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-purple-500 text-slate-700"
            >
              <option value="">สถานะทั้งหมด (All Status)</option>
              <option value="AVAILABLE">พร้อมขาย (AVAILABLE)</option>
              <option value="RESERVED">ติดจอง (RESERVED)</option>
              <option value="SOLD">ขายแล้ว (SOLD)</option>
              <option value="PREP">กำลังเตรียมของ (PREP)</option>
              <option value="IN_TRANSIT">กำลังขนส่ง (IN_TRANSIT)</option>
            </select>

            <select
              value={selectedLotId}
              onChange={(e) => setSelectedLotId(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-purple-500 text-slate-700"
            >
              <option value="">ทุกล็อตสินค้า (All Lots)</option>
              {lots.map((lot) => (
                <option key={lot.id} value={lot.id}>
                  {lot.lot_code}
                </option>
              ))}
            </select>

            <div ref={locationMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setShowLocationMenu((prev) => !prev)}
                aria-expanded={showLocationMenu}
                aria-haspopup="listbox"
                className="w-full px-3 py-2 text-xs font-medium bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-purple-500 text-slate-700 flex items-center justify-between gap-2 cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2 min-w-0">
                  <StoneShapeIcon shape={selectedLocation} className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {selectedLocation || 'ที่เก็บ/ทรงหินทั้งหมด (All Shapes)'}
                  </span>
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${
                    showLocationMenu ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showLocationMenu && (
                <div
                  role="listbox"
                  className="absolute left-0 right-0 mt-1.5 z-30 bg-white border border-slate-200 rounded-xl shadow-lg py-1 max-h-64 overflow-y-auto"
                >
                  <button
                    type="button"
                    role="option"
                    aria-selected={selectedLocation === ''}
                    onClick={() => {
                      setSelectedLocation('');
                      setShowLocationMenu(false);
                    }}
                    className={`w-full px-3 py-2 text-left text-xs flex items-center gap-2 cursor-pointer transition-colors ${
                      selectedLocation === ''
                        ? 'bg-purple-50 text-purple-900 font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <StoneShapeIcon shape="" className="w-4 h-4 shrink-0" />
                    <span className="truncate">ที่เก็บ/ทรงหินทั้งหมด (All Shapes)</span>
                  </button>

                  {availableLocations.map((loc) => {
                    const active = selectedLocation === loc;
                    return (
                      <button
                        key={loc}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setSelectedLocation(loc);
                          setShowLocationMenu(false);
                        }}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center gap-2 cursor-pointer transition-colors ${
                          active
                            ? 'bg-purple-50 text-purple-900 font-semibold'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <StoneShapeIcon shape={loc} className="w-4 h-4 shrink-0" />
                        <span className="truncate">{loc}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <select
              value={selectedCampaignTag}
              onChange={(e) => setSelectedCampaignTag(e.target.value)}
              className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-purple-500 text-slate-700"
            >
              <option value="">ทุกชุดขาย / แคมเปญ</option>
              <option value="__NONE__">⚪ ยังไม่เข้าชุดใดๆ (ว่าง)</option>
              {campaigns.map((camp) => (
                <option key={camp.id} value={camp.id}>
                  🏷️ {camp.id}: {camp.name}
                </option>
              ))}
            </select>

            <select
              value={printStatusFilter}
              onChange={(e) => setPrintStatusFilter(e.target.value as 'ALL' | 'UNPRINTED' | 'PRINTED')}
              className="w-full px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-purple-500 text-slate-700"
            >
              <option value="ALL">สถานะปริ้นทั้งหมด</option>
              <option value="UNPRINTED">ยังไม่ได้ปริ้นรหัส ({unprintedStones.length})</option>
              <option value="PRINTED">ปริ้นรหัสแล้ว</option>
            </select>

            {(searchQuery || selectedStatus || selectedLotId || selectedLocation || selectedCampaignTag || productTypeFilter !== 'ALL' || printStatusFilter !== 'ALL') && (
              <button
                onClick={() => {
                  setSearchQuery('');
                  setSelectedStatus('');
                  setSelectedLotId('');
                  setSelectedLocation('');
                  setSelectedCampaignTag('');
                  setProductTypeFilter('ALL');
                  setPrintStatusFilter('ALL');
                }}
                className="col-span-2 sm:col-span-1 px-3 py-2 text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 rounded-xl transition flex items-center justify-center gap-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                ล้างตัวกรอง
              </button>
            )}
          </div>
        </div>

        {/* ACTIVE LOT PROGRESS CARD */}
        {activeLot && activeLotStats && (
          <div className="bg-gradient-to-r from-purple-900 via-indigo-900 to-slate-900 text-white rounded-3xl p-5 mb-5 shadow-lg border border-purple-500/30">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-xl">📦</span>
                  <h3 className="font-mono text-base font-bold text-amber-300">
                    ล็อต: {activeLot.lot_code}
                  </h3>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-500/30 border border-purple-400/40 text-purple-200">
                    ทุนเปิดล็อต: ฿{activeLot.total_cost.toLocaleString()}
                  </span>
                </div>
                <p className="text-xs text-slate-300">
                  {activeLot.notes || 'ความคืบหน้าการลงรายการหินในล็อตนี้'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Link
                  href="/products/new"
                  className="px-3.5 py-2 bg-purple-600 hover:bg-purple-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-md shadow-purple-600/30"
                >
                  <PlusCircle className="w-3.5 h-3.5" />
                  + ลงหินเพิ่มในล็อตนี้
                </Link>
                <button
                  type="button"
                  onClick={() => setSelectedLotId('')}
                  className="p-2 bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white rounded-xl text-xs transition"
                  title="ปิดมุมมองล็อตนี้"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4 pt-3 border-t border-white/10 text-xs">
              <div className="bg-white/5 p-3 rounded-2xl border border-white/10">
                <span className="text-slate-400 block text-[11px]">ลงแล้วในคลัง</span>
                <span className="font-mono font-bold text-lg text-white">
                  {activeLotStats.count}
                </span>
                <span className="text-slate-400 text-xs"> ชิ้น</span>
              </div>

              <div className="bg-white/5 p-3 rounded-2xl border border-white/10">
                <span className="text-slate-400 block text-[11px]">น้ำหนักที่ลงแล้ว</span>
                <span className="font-mono font-bold text-lg text-cyan-300">
                  {activeLotStats.totalWeight.toLocaleString()}
                </span>
                <span className="text-slate-400 text-xs">
                  {activeLot.total_weight_grams ? ` / ${activeLot.total_weight_grams.toLocaleString()}g` : ' g'}
                </span>
                {activeLot.total_weight_grams && (
                  <span className={`block text-[10px] mt-0.5 ${
                    activeLot.total_weight_grams > activeLotStats.totalWeight ? 'text-amber-300' : 'text-emerald-400'
                  }`}>
                    {activeLot.total_weight_grams > activeLotStats.totalWeight
                      ? `ขาดอีก ${(activeLot.total_weight_grams - activeLotStats.totalWeight).toLocaleString()}g (${Math.round((activeLotStats.totalWeight / activeLot.total_weight_grams) * 100)}%)`
                      : '✓ ครบน้ำหนักล็อตแล้ว'}
                  </span>
                )}
              </div>

              <div className="bg-white/5 p-3 rounded-2xl border border-white/10">
                <span className="text-slate-400 block text-[11px]">ต้นทุนจัดสรรแล้ว</span>
                <span className="font-mono font-bold text-lg text-emerald-400">
                  ฿{activeLotStats.totalCost.toLocaleString()}
                </span>
                <span className="text-slate-400 text-xs">
                  {activeLot.total_cost ? ` / ฿${activeLot.total_cost.toLocaleString()}` : ''}
                </span>
                {activeLot.total_cost > 0 && (
                  <span className={`block text-[10px] mt-0.5 ${
                    activeLot.total_cost > activeLotStats.totalCost ? 'text-slate-400' : 'text-emerald-400'
                  }`}>
                    {activeLot.total_cost > activeLotStats.totalCost
                      ? `เหลือทุน ฿${(activeLot.total_cost - activeLotStats.totalCost).toLocaleString()}`
                      : '✓ จัดสรรทุนครบ'}
                  </span>
                )}
              </div>

              <div className="bg-white/5 p-3 rounded-2xl border border-white/10">
                <span className="text-slate-400 block text-[11px]">มูลค่าขายรวม (คาดการณ์)</span>
                <span className="font-mono font-bold text-lg text-amber-300">
                  ฿{activeLotStats.totalSelling.toLocaleString()}
                </span>
                <span className="block text-[10px] text-emerald-400 mt-0.5">
                  กำไรคาดหวัง ฿{(activeLotStats.totalSelling - activeLotStats.totalCost).toLocaleString()}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* PRODUCTS LIST or PREP QUICK-FILL SHEET */}
        {showQuickFill && prepProducts.length > 0 ? (
          <PrepQuickFillSheet
            prepProducts={prepProducts}
            allProducts={products}
            lots={lots}
            shapes={shapes}
            stones={stones}
            onClose={() => setShowQuickFill(false)}
            onSaved={(updatedItems) => {
              const updatedMap = new Map(updatedItems.map((u) => [u.id, u]));
              setProducts((prev) => prev.map((p) => updatedMap.get(p.id) || p));
              setShowQuickFill(false);
              showToast(`บันทึกข้อมูล ${updatedItems.length} ชิ้นเรียบร้อยแล้ว ✓`);
            }}
          />
        ) : loading ? (
          <div className="bg-white rounded-3xl p-16 text-center text-slate-400 border border-slate-200 shadow-sm">
            <div className="w-8 h-8 border-2 border-purple-600 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
            <p className="text-sm font-semibold text-slate-600">กำลังโหลดรายการสต็อกหิน...</p>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white rounded-3xl p-12 text-center border border-slate-200 shadow-sm space-y-3">
            <PackageCheck className="w-12 h-12 text-purple-300 mx-auto" />
            <h3 className="text-base font-bold text-slate-800">
              {products.length === 0 ? 'ยังไม่มีสินค้าในสต็อก' : 'ไม่พบรายการหินที่ตรงกับเงื่อนไขการค้นหา'}
            </h3>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {products.length === 0
                ? 'กดปุ่ม "+ รับหินเข้าสต็อก" เพื่อเริ่มลงรายการสินค้าชิ้นแรกของคุณ'
                : 'ลองเปลี่ยนคำค้นหา หรือกดล้างตัวกรองเพื่อดูสินค้าทั้งหมด'}
            </p>
            <div className="flex items-center justify-center gap-3 pt-2">
              <Link
                href="/products/new"
                className="px-4 py-2.5 bg-gradient-to-r from-purple-600 to-indigo-600 text-white rounded-xl text-xs font-semibold shadow-md shadow-purple-600/20 hover:from-purple-700 hover:to-indigo-700 transition"
              >
                + รับหินเข้าสต็อกชิ้นแรก
              </Link>
            </div>
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
            {filteredProducts.map((p) => {
              const statusInfo = STATUS_CONFIG[p.status] || STATUS_CONFIG.AVAILABLE;
              const thumb =
                p.r2_thumbnail_url ||
                'https://images.unsplash.com/photo-1598887142487-3c854d51d2c7?auto=format&fit=crop&w=600&q=80';

              return (
                <div
                  key={p.id}
                  className="bg-white rounded-2xl overflow-hidden border border-zinc-200 hover:border-zinc-300 transition flex flex-col justify-between"
                >
                  {/* Top Image Container */}
                  <div className="relative aspect-square bg-zinc-100 overflow-hidden cursor-pointer">
                    <img
                      src={thumb}
                      alt={p.name}
                      onClick={() => setActiveModalProduct(p)}
                      className={`w-full h-full object-cover ${
                        p.status === 'SOLD' || p.grade_origin?.includes('[DAMAGED]') || (Number(p.qty_on_hand) ?? 1) === 0
                          ? 'grayscale-[35%] opacity-75'
                          : ''
                      }`}
                    />
                    {p.grade_origin?.includes('[DAMAGED]') ? (
                      <SoldOutSash label="แตกเสียหาย" />
                    ) : (p.status === 'SOLD' || (Number(p.qty_on_hand) ?? 1) === 0) ? (
                      <SoldOutSash label="ขายแล้ว" />
                    ) : null}

                    {/* Top Badges */}
                    <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 items-start">
                      <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-lg bg-black/75 text-white backdrop-blur">
                        {p.sku}
                      </span>
                      <span
                        className={`text-[9px] font-bold px-2 py-0.5 rounded-full border backdrop-blur ${statusInfo.badgeClass}`}
                      >
                        {statusInfo.label.split(' (')[0]}
                      </span>
                      {isPrintableStone(p) && (
                        printedMap[p.id] ? (
                          <span className="inline-flex items-center gap-1 text-[9px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50/95 text-emerald-800 border border-emerald-200 backdrop-blur">
                            <Check className="w-2.5 h-2.5" />
                            <span>ปริ้นรหัสแล้ว</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[9px] font-semibold px-2 py-0.5 rounded-full bg-white/90 text-slate-600 border border-slate-200 backdrop-blur">
                            <Printer className="w-2.5 h-2.5 text-slate-400" />
                            <span>รอปริ้นรหัส</span>
                          </span>
                        )
                      )}
                      {p.campaign_tag && (() => {
                        const camp = campaigns.find((c) => c.id === p.campaign_tag);
                        const colorCfg = camp
                          ? CAMPAIGN_COLORS_CONFIG[camp.color]
                          : CAMPAIGN_COLORS_CONFIG.purple;
                        return (
                          <span
                            className={`text-[9px] font-mono font-bold px-2 py-0.5 rounded-full border shadow-sm flex items-center gap-1 ${colorCfg.badgeClass}`}
                            title={camp ? `${camp.id}: ${camp.name}` : p.campaign_tag}
                          >
                            <Tag className="w-2.5 h-2.5" />
                            <span>{p.campaign_tag}</span>
                          </span>
                        );
                      })()}
                    </div>

                    {/* Weight / Qty Pill */}
                    <div className="absolute bottom-2.5 left-2.5 px-2 py-0.5 bg-white/90 backdrop-blur rounded-md text-[10px] font-bold text-slate-800 shadow-sm">
                      {p.weight_grams ? `${p.weight_grams} g` : `${p.qty_on_hand} ชิ้น`}
                    </div>

                    {/* Video Link Button */}
                    {p.drive_video_url && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          handleCopyVideoUrl(p);
                        }}
                        className="absolute bottom-2.5 right-2.5 px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-semibold flex items-center gap-1 shadow-md transition active:scale-95"
                        title="กดเพื่อ Copy ลิงก์วิดีโอส่งให้ลูกค้า"
                      >
                        <Video className="w-3 h-3" />
                        <span>Copy คลิป</span>
                      </button>
                    )}
                  </div>

                  {/* Body Info */}
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div
                      onClick={() => setActiveModalProduct(p)}
                      className="cursor-pointer"
                    >
                      <div className="text-[11px] text-purple-700 font-bold mb-0.5">
                        {p.stone_type}
                      </div>
                      <h3 className="font-bold text-sm text-slate-900 line-clamp-1 group-hover:text-purple-600 transition">
                        {p.name}
                      </h3>
                      <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {p.grade_origin || p.dimensions || p.storage_location || '-'}
                      </p>
                    </div>

                    {/* Prices Breakdown (Respects Customer View Mode) */}
                    <div className="p-2.5 bg-slate-50 rounded-2xl border border-slate-100 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] text-slate-400">ราคาขาย</span>
                        {p.sku?.startsWith('GIFT') ? (
                          <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-lg flex items-center gap-1">
                            <Gift className="w-3 h-3 text-emerald-600" />
                            <span>FREE GIFT (ของแถม)</span>
                          </span>
                        ) : !p.selling_price || p.selling_price <= 0 ? (
                          <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-lg">
                            🟡 รอตั้งราคา
                          </span>
                        ) : (
                          <span className="text-base font-black text-slate-900">
                            ฿{p.selling_price.toLocaleString()}
                          </span>
                        )}
                      </div>

                      {/* Hidden in Customer View */}
                      {!isCustomerView && (
                        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/50">
                          <span>
                            ทุน: {!p.cost_price || p.cost_price <= 0 ? (
                              <span className="text-amber-700 font-semibold">ยังไม่ระบุ</span>
                            ) : (
                              <>
                                ฿{p.cost_price.toLocaleString()}
                                {p.item_type === 'BULK' && (p.qty_on_hand || 1) > 1 && (
                                  <span className="text-slate-400 text-[10px] ml-1">
                                    (฿{(p.cost_price / (p.qty_on_hand || 1)).toFixed(2)}/ชิ้น)
                                  </span>
                                )}
                              </>
                            )}
                          </span>
                          {p.min_price ? (
                            <span className="text-amber-700 font-semibold">
                              ต่ำสุด: ฿{p.min_price.toLocaleString()}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </div>

                    {/* Quick Status Buttons: AVAILABLE -> RESERVED -> SOLD */}
                    <div className="space-y-1.5 pt-1">
                      <div className="flex items-center gap-1.5">
                        {p.status === 'PREP' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEditModal(p);
                            }}
                            className="flex-1 py-2 bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-medium rounded-xl transition text-center"
                          >
                            ใส่ข้อมูล →
                          </button>
                        )}

                        {p.status !== 'AVAILABLE' && p.status !== 'PREP' && (
                          <button
                            onClick={() => handleQuickStatusChange(p, 'AVAILABLE')}
                            className="flex-1 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold rounded-xl transition text-center active:scale-95"
                          >
                            พร้อมขาย
                          </button>
                        )}

                        {p.status !== 'RESERVED' && p.status !== 'SOLD' && (
                          <button
                            onClick={() => handleQuickStatusChange(p, 'RESERVED')}
                            className="flex-1 py-2 bg-orange-50 hover:bg-orange-100 text-orange-700 text-xs font-bold rounded-xl transition text-center active:scale-95"
                          >
                            ติดจอง
                          </button>
                        )}

                        {p.status !== 'SOLD' && (
                          <button
                            onClick={() => {
                              if (confirm(`ยืนยันการขาย ${p.sku} (ตัดสต็อกและลง movement)?`)) {
                                handleQuickStatusChange(p, 'SOLD');
                              }
                            }}
                            className="flex-1 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition text-center active:scale-95"
                          >
                            ขายแล้ว
                          </button>
                        )}
                      </div>

                      {/* Barcode, Duplicate, Edit & Delete Product Buttons */}
                      <div className="flex items-center gap-1">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openBarcodeModal([p]);
                          }}
                          className="flex-1 py-2 px-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 text-[11px] font-bold rounded-xl transition flex items-center justify-center gap-1 active:scale-95"
                          title="ปริ้นบาร์โค้ดติดหินชิ้นนี้"
                        >
                          <Printer className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">บาร์โค้ด</span>
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDuplicateProduct(p);
                          }}
                          className="flex-1 py-2 px-1.5 bg-purple-50 hover:bg-purple-100 text-purple-700 text-[11px] font-bold rounded-xl transition flex items-center justify-center gap-1 active:scale-95"
                          title="ทำซ้ำรายการนี้ (คัดลอกข้อมูลไปลงสต็อกชิ้นใหม่)"
                        >
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">ทำซ้ำ</span>
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditModal(p);
                          }}
                          className="flex-1 py-2 px-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 text-[11px] font-bold rounded-xl transition flex items-center justify-center gap-1 active:scale-95"
                          title="แก้ไขสินค้านี้"
                        >
                          <Pencil className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">แก้ไข</span>
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteProduct(p.id, p.sku);
                          }}
                          className="p-2 bg-slate-100 hover:bg-red-50 text-slate-400 hover:text-red-600 rounded-xl transition shrink-0 active:scale-95"
                          title="ลบสินค้านี้ออกจากระบบ"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* TABLE VIEW (FOR DESKTOP) */
          <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50/80 text-slate-600 font-semibold border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">รูป & SKU</th>
                  <th className="py-3 px-4">ชื่อสินค้า / ชนิดหิน</th>
                  <th className="py-3 px-4">น้ำหนัก / ขนาด</th>
                  {!isCustomerView && <th className="py-3 px-4">ราคาทุน</th>}
                  <th className="py-3 px-4">ราคาขาย</th>
                  {!isCustomerView && <th className="py-3 px-4">ราคาต่ำสุด</th>}
                  <th className="py-3 px-4">คงเหลือ</th>
                  <th className="py-3 px-4">สถานะ</th>
                  <th className="py-3 px-4 text-right">การกระทำ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredProducts.map((p) => {
                  const statusInfo = STATUS_CONFIG[p.status] || STATUS_CONFIG.AVAILABLE;
                  const thumb =
                    p.r2_thumbnail_url ||
                    'https://images.unsplash.com/photo-1598887142487-3c854d51d2c7?auto=format&fit=crop&w=100&q=80';

                  return (
                    <tr
                      key={p.id}
                      onClick={() => setActiveModalProduct(p)}
                      className="hover:bg-slate-50 cursor-pointer transition"
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={thumb}
                            alt=""
                            className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                          />
                          <div>
                            <span className="font-mono font-bold text-purple-800 block">
                              {p.sku}
                            </span>
                            {isPrintableStone(p) && (
                              printedMap[p.id] ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 mt-0.5 mr-1">
                                  <Check className="w-2.5 h-2.5" />
                                  <span>ปริ้นรหัสแล้ว</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 border border-slate-200 mt-0.5 mr-1">
                                  <Printer className="w-2.5 h-2.5 text-slate-400" />
                                  <span>รอปริ้นรหัส</span>
                                </span>
                              )
                            )}
                            {p.campaign_tag && (() => {
                              const camp = campaigns.find((c) => c.id === p.campaign_tag);
                              const colorCfg = camp
                                ? CAMPAIGN_COLORS_CONFIG[camp.color]
                                : CAMPAIGN_COLORS_CONFIG.purple;
                              return (
                                <span
                                  className={`inline-flex items-center gap-0.5 text-[9px] font-mono font-bold px-1.5 py-0.5 rounded-full border mt-0.5 ${colorCfg.badgeClass}`}
                                >
                                  <Tag className="w-2.5 h-2.5" />
                                  <span>{p.campaign_tag}</span>
                                </span>
                              );
                            })()}
                          </div>
                        </div>
                      </td>

                      <td className="py-3 px-4 max-w-[200px]">
                        <div className="font-bold text-slate-900 truncate">
                          {p.name}
                        </div>
                        <div className="text-slate-500 text-xs">{p.stone_type}</div>
                      </td>

                      <td className="py-3 px-4">
                        <div>{p.weight_grams ? `${p.weight_grams} g` : '-'}</div>
                        <div className="text-slate-400 text-[11px]">{p.dimensions || '-'}</div>
                      </td>

                      {!isCustomerView && (
                        <td className="py-3 px-4 text-slate-600 font-medium">
                          <div>฿{p.cost_price.toLocaleString()}</div>
                          {p.item_type === 'BULK' && (p.qty_on_hand || 1) > 1 && (
                            <div className="text-[10px] text-slate-400 font-normal">
                              (฿{(p.cost_price / (p.qty_on_hand || 1)).toFixed(2)}/ชิ้น)
                            </div>
                          )}
                        </td>
                      )}

                      <td className="py-3 px-4 font-bold text-slate-900">
                        {p.sku?.startsWith('GIFT') ? (
                          <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 border border-emerald-300 px-2 py-0.5 rounded-lg inline-flex items-center gap-1">
                            <Gift className="w-3 h-3 text-emerald-600" />
                            <span>FREE GIFT</span>
                          </span>
                        ) : !p.selling_price || p.selling_price <= 0 ? (
                          <span className="text-[11px] font-bold text-amber-800 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-lg inline-block">
                            🟡 รอตั้งราคา
                          </span>
                        ) : (
                          `฿${p.selling_price.toLocaleString()}`
                        )}
                      </td>

                      {!isCustomerView && (
                        <td className="py-3 px-4 text-amber-800 font-medium">
                          {p.min_price ? `฿${p.min_price.toLocaleString()}` : '-'}
                        </td>
                      )}

                      <td className="py-3 px-4 font-semibold">
                        {p.qty_on_hand}
                      </td>

                      <td className="py-3 px-4">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${statusInfo.badgeClass}`}>
                          {statusInfo.label.split(' (')[0]}
                        </span>
                      </td>

                      <td
                        className="py-3 px-4 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1.5">
                          {p.drive_video_url && (
                            <button
                              onClick={() => handleCopyVideoUrl(p)}
                              className="p-1.5 text-purple-600 hover:bg-purple-50 rounded-lg transition"
                              title="Copy ลิงก์คลิป"
                            >
                              <Video className="w-4 h-4" />
                            </button>
                          )}
                          <button
                            onClick={() => openBarcodeModal([p])}
                            className="p-1.5 text-amber-700 hover:bg-amber-50 rounded-lg transition"
                            title="ปริ้นสติกเกอร์บาร์โค้ด"
                          >
                            <Printer className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => setActiveModalProduct(p)}
                            className="p-1.5 text-slate-500 hover:bg-slate-100 rounded-lg transition"
                            title="ดูรายละเอียด"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDuplicateProduct(p)}
                            className="p-1.5 text-purple-600 hover:bg-purple-50 rounded-lg transition"
                            title="ทำซ้ำรายการนี้ (คัดลอกข้อมูลไปลงสต็อกชิ้นใหม่)"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => openEditModal(p)}
                            className="p-1.5 text-blue-500 hover:bg-blue-50 rounded-lg transition"
                            title="แก้ไขสินค้า"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(p.id, p.sku)}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                            title="ลบสินค้านี้"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Product Detail Modal */}
        {activeModalProduct && (
          <div
            onClick={() => setActiveModalProduct(null)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 cursor-pointer"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-t-3xl sm:rounded-3xl max-w-2xl w-full max-h-[90dvh] sm:max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl cursor-default"
            >
              {/* Sticky Header */}
              <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-3.5 border-b border-slate-100 bg-white">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="font-mono text-xs font-bold px-2.5 py-1 bg-purple-100 text-purple-800 rounded-lg">
                    {activeModalProduct.sku}
                  </span>
                  <span
                    className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
                      STATUS_CONFIG[activeModalProduct.status].badgeClass
                    }`}
                  >
                    {STATUS_CONFIG[activeModalProduct.status].label}
                  </span>
                </div>
                <button
                  onClick={() => setActiveModalProduct(null)}
                  className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition shrink-0"
                  aria-label="ปิดหน้าต่าง"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Scrollable Body */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-5">
                {/* Image & Video Bar */}
                <div className="relative aspect-video bg-slate-950 rounded-2xl overflow-hidden flex items-center justify-center">
                  <img
                    src={
                      activeModalProduct.r2_thumbnail_url ||
                      'https://images.unsplash.com/photo-1598887142487-3c854d51d2c7?auto=format&fit=crop&w=800&q=80'
                    }
                    alt={activeModalProduct.name}
                    className="w-full h-full object-contain"
                  />
                </div>

                <div>
                  <h3 className="text-xl font-bold text-slate-900">
                    {activeModalProduct.name}
                  </h3>
                  <p className="text-xs text-purple-700 font-semibold mt-0.5">
                    {activeModalProduct.stone_type} • ประเภท: {activeModalProduct.item_type}
                  </p>
                </div>

                {/* Specs Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 bg-slate-50 rounded-xl">
                    <span className="text-slate-400 block">น้ำหนัก</span>
                    <span className="font-bold text-slate-800">
                      {activeModalProduct.weight_grams ? `${activeModalProduct.weight_grams} g` : '-'}
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl">
                    <span className="text-slate-400 block">ขนาด</span>
                    <span className="font-bold text-slate-800">
                      {activeModalProduct.dimensions || '-'}
                    </span>
                  </div>

                  <div className="p-3 bg-slate-50 rounded-xl col-span-2 sm:col-span-1">
                    <span className="text-slate-400 block">ที่เก็บ</span>
                    <span className="font-bold text-slate-800">
                      {activeModalProduct.storage_location || '-'}
                    </span>
                  </div>
                </div>

                {/* Pricing Cards */}
                <div className={`p-4 bg-purple-50/70 border border-purple-100 rounded-2xl ${
                  !isCustomerView ? 'grid grid-cols-2 sm:grid-cols-3 gap-3' : 'flex items-center justify-between'
                }`}>
                  <div>
                    <span className="text-[11px] text-slate-500 block">ราคาขายหน้าร้าน</span>
                    <span className="text-xl font-black text-purple-900">
                      ฿{activeModalProduct.selling_price.toLocaleString()}
                    </span>
                  </div>

                  {!isCustomerView && (
                    <>
                      <div>
                        <span className="text-[11px] text-slate-500 block">ราคาทุน</span>
                        <span className="text-lg font-bold text-slate-800">
                          ฿{activeModalProduct.cost_price.toLocaleString()}
                          {activeModalProduct.item_type === 'BULK' && (activeModalProduct.qty_on_hand || 1) > 1 && (
                            <span className="text-xs font-normal text-slate-500 ml-1.5">
                              (เฉลี่ย ฿{(activeModalProduct.cost_price / (activeModalProduct.qty_on_hand || 1)).toFixed(2)}/ชิ้น)
                            </span>
                          )}
                        </span>
                      </div>

                      <div>
                        <span className="text-[11px] text-slate-500 block">ราคาต่ำสุดที่ลดได้</span>
                        <span className="text-lg font-bold text-amber-800">
                          {activeModalProduct.min_price ? `฿${activeModalProduct.min_price.toLocaleString()}` : '-'}
                        </span>
                      </div>
                    </>
                  )}
                </div>

                {/* Video Player / Preview */}
                {activeModalProduct.drive_video_url && (
                  <div className="space-y-2 p-3 bg-slate-900 rounded-2xl">
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <span className="flex items-center gap-1.5 font-bold">
                        <Video className="w-4 h-4 text-purple-400" />
                        คลิปวิดีโอส่องประกายหิน
                      </span>
                      <button
                        onClick={() => handleCopyVideoUrl(activeModalProduct)}
                        className="px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-bold flex items-center gap-1 transition"
                      >
                        <Copy className="w-3 h-3" />
                        <span>คัดลอกลิงก์</span>
                      </button>
                    </div>
                    {activeModalProduct.drive_video_url.includes('drive.google.com') ? (
                      <a
                        href={activeModalProduct.drive_video_url}
                        target="_blank"
                        rel="noreferrer"
                        className="block p-3 text-center bg-purple-600/30 hover:bg-purple-600/50 rounded-xl text-purple-200 text-xs font-semibold transition"
                      >
                        ▶️ กดเพื่อเปิดดูคลิปวิดีโอในแท็บใหม่
                      </a>
                    ) : (
                      <video
                        src={activeModalProduct.drive_video_url}
                        controls
                        playsInline
                        className="w-full max-h-56 rounded-xl bg-black object-contain"
                      />
                    )}
                  </div>
                )}
              </div>

              {/* Pinned Status Actions Footer */}
              <div className="shrink-0 px-5 sm:px-6 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-slate-200 bg-slate-50 space-y-2">
                <div className="grid grid-cols-4 gap-2">
                  <button
                    onClick={() => openBarcodeModal([activeModalProduct])}
                    className="px-2 py-2.5 min-h-[42px] text-xs font-bold rounded-xl bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200/80 transition flex items-center justify-center gap-1 active:scale-95"
                    title="ปริ้นบาร์โค้ดติดหินชิ้นนี้"
                  >
                    <Printer className="w-4 h-4 shrink-0" />
                    <span className="truncate">บาร์โค้ด</span>
                  </button>
                  <button
                    onClick={() => handleDuplicateProduct(activeModalProduct)}
                    className="px-2 py-2.5 min-h-[42px] text-xs font-bold rounded-xl bg-purple-50 text-purple-700 hover:bg-purple-100 border border-purple-200/60 transition flex items-center justify-center gap-1 active:scale-95"
                    title="คัดลอกทำซ้ำเพื่อรับหินชิ้นใหม่เข้าสต็อก"
                  >
                    <Copy className="w-4 h-4 shrink-0" />
                    <span className="truncate">ทำซ้ำ</span>
                  </button>
                  <button
                    onClick={() => openEditModal(activeModalProduct)}
                    className="px-2 py-2.5 min-h-[42px] text-xs font-bold rounded-xl bg-blue-600 text-white hover:bg-blue-700 transition flex items-center justify-center gap-1 shadow-sm active:scale-95"
                    title="แก้ไขข้อมูลสินค้านี้"
                  >
                    <Pencil className="w-4 h-4 shrink-0" />
                    <span className="truncate">แก้ไข</span>
                  </button>
                  <button
                    onClick={() => handleDeleteProduct(activeModalProduct.id, activeModalProduct.sku)}
                    className="px-2 py-2.5 min-h-[42px] text-xs font-bold rounded-xl bg-red-50 text-red-600 hover:bg-red-100 border border-red-200/60 transition flex items-center justify-center gap-1 active:scale-95"
                    title="ลบสินค้านี้"
                  >
                    <Trash2 className="w-4 h-4 shrink-0" />
                    <span className="truncate">ลบ</span>
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    onClick={() => handleQuickStatusChange(activeModalProduct, 'AVAILABLE')}
                    className="px-2 py-2 min-h-[38px] text-[11px] font-bold rounded-xl bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200/60 transition truncate active:scale-95"
                  >
                    AVAILABLE
                  </button>
                  <button
                    onClick={() => handleQuickStatusChange(activeModalProduct, 'RESERVED')}
                    className="px-2 py-2 min-h-[38px] text-[11px] font-bold rounded-xl bg-orange-50 text-orange-700 hover:bg-orange-100 border border-orange-200/60 transition truncate active:scale-95"
                  >
                    RESERVED
                  </button>
                  <Link
                    href={`/orders?sell=${encodeURIComponent(activeModalProduct.sku)}`}
                    className="px-2 py-2 min-h-[38px] text-[11px] font-bold rounded-xl bg-slate-900 text-white hover:bg-slate-800 transition truncate active:scale-95 flex items-center justify-center"
                  >
                    🧾 เปิดบิลขาย
                  </Link>
                </div>

                {/* Broken / Damaged or Convert to Freebie Action */}
                {!activeModalProduct.sku?.startsWith('GIFT-') && (
                  <button
                    type="button"
                    onClick={() => {
                      setDamagedModalProduct(activeModalProduct);
                      setDamagedNote('');
                      setActiveModalProduct(null);
                    }}
                    className="w-full py-2 min-h-[38px] text-[11px] font-bold rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 transition flex items-center justify-center gap-1.5"
                  >
                    <span>💔 หินแตก/มีตำหนิ (ตัดสูญเสีย หรือ เปลี่ยนเป็นของแถม)</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Edit Product Modal */}
        {editingProduct && (
          <div
            onClick={() => setEditingProduct(null)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4 cursor-pointer"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-t-3xl sm:rounded-3xl max-w-2xl w-full max-h-[90dvh] sm:max-h-[88dvh] flex flex-col overflow-hidden shadow-2xl cursor-default"
            >
              {/* Sticky Modal Header */}
              <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-3.5 border-b border-slate-100 bg-white gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 bg-blue-100 text-blue-700 rounded-xl shrink-0">
                    <Pencil className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="font-bold text-slate-900 text-sm truncate">แก้ไขข้อมูลสินค้า</h3>
                    <p className="text-xs text-slate-500 font-mono truncate">
                      {editForm.sku || editingProduct.sku}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleEditSave()}
                    disabled={
                      isSaving ||
                      (!isEditSplitByWeight && Boolean(conflictingEditSkuProduct)) ||
                      editBulkHasInvalidOrDupSku
                    }
                    className="px-3.5 py-2 min-h-[38px] text-xs font-bold rounded-xl bg-blue-600 text-white hover:bg-blue-700 active:scale-95 transition flex items-center gap-1.5 disabled:opacity-40 disabled:pointer-events-none shadow-sm"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSaving ? 'กำลังบันทึก...' : 'บันทึก'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingProduct(null)}
                    className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-full transition"
                    aria-label="ปิดหน้าต่าง"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Scrollable Edit Form Fields */}
              <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-5">
                {/* SECTION 1: LOT REFERENCE & SKU GENERATION (Identical to /products/new) */}
                <div className="p-4 bg-gradient-to-r from-purple-50/80 via-white to-indigo-50/80 border border-purple-200 rounded-2xl space-y-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-purple-600" />
                      1. อ้างอิงล็อตสินค้า &amp; รหัส SKU
                    </span>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">
                      Auto Generated
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                    {/* Lot ID */}
                    <div>
                      <div className="h-6 flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700">
                          ล็อตนำเข้า (Lot ID)
                        </label>
                        {editSelectedLot && (
                          <span className="text-[10px] text-purple-700 font-bold bg-purple-100 px-1.5 py-0.5 rounded">
                            ฿{Number(editSelectedLot.total_cost || 0).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <select
                        value={editForm.lot_id || ''}
                        onChange={(e) => setEditForm((f) => ({ ...f, lot_id: e.target.value || null }))}
                        className="w-full h-11 px-3.5 text-base sm:text-sm bg-white border border-purple-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-medium transition"
                      >
                        <option value="">-- ไม่ระบุล็อต (หินรับเข้าเดี่ยว) --</option>
                        {lots.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.lot_code} (ทุนรวม: ฿{Number(l.total_cost || 0).toLocaleString()})
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Stone Shape */}
                    <div>
                      <div className="h-6 flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700">
                          รูปทรง (Shape) *
                        </label>
                        <Link
                          href="/settings"
                          target="_blank"
                          className="text-[10px] text-purple-600 hover:text-purple-800 font-bold hover:underline inline-flex items-center gap-1"
                        >
                          ⚙️ จัดการทรง
                        </Link>
                      </div>
                      <select
                        value={editShape}
                        onChange={(e) => syncEditIdentity({ shape: e.target.value })}
                        className="w-full h-11 px-3.5 text-base sm:text-sm bg-white border border-purple-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-semibold text-purple-900 transition"
                      >
                        {shapes.map((sh) => (
                          <option key={sh.id} value={sh.id}>
                            {sh.label} [{sh.code}]
                          </option>
                        ))}
                      </select>
                    </div>

                    {/* Stone Type */}
                    <div>
                      <div className="h-6 flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700">
                          ชนิดหิน (Stone Type) *
                        </label>
                        <Link
                          href="/settings"
                          target="_blank"
                          className="text-[10px] text-purple-600 hover:text-purple-800 font-bold hover:underline inline-flex items-center gap-1"
                        >
                          ⚙️ จัดการหิน
                        </Link>
                      </div>
                      <StoneTypeCombobox
                        value={editForm.stone_type || ''}
                        onChange={(val) => syncEditIdentity({ stone: val })}
                        stones={stones}
                        onAddNewStone={(newStone) => {
                          setStones((prev) => {
                            const next = [...prev.filter((s) => s.id !== newStone.id), newStone];
                            saveStoneTypes(next);
                            return next;
                          });
                        }}
                      />
                    </div>
                  </div>

                  {/* Real-time Lot Progress Card */}
                  {editSelectedLot && (
                    <div className="p-2.5 bg-white/80 border border-purple-200 rounded-xl grid grid-cols-3 gap-2 text-[11px]">
                      <div className="p-1.5 rounded-lg bg-purple-50/60">
                        <span className="text-slate-500 block text-[10px]">ลงแล้วในระบบ</span>
                        <span className="font-bold text-purple-800 text-sm">{editLotCount}</span>
                        <span className="text-slate-400 text-[10px]"> ชิ้น</span>
                      </div>
                      <div className="p-1.5 rounded-lg bg-indigo-50/60">
                        <span className="text-slate-500 block text-[10px]">น้ำหนักที่ลงแล้ว</span>
                        <span className="font-bold text-indigo-800 text-sm">
                          {editLotTotalWeight.toLocaleString()}
                        </span>
                        <span className="text-slate-400 text-[10px]">
                          {editSelectedLot.total_weight_grams
                            ? ` / ${editSelectedLot.total_weight_grams.toLocaleString()}g`
                            : ' g'}
                        </span>
                      </div>
                      <div className="p-1.5 rounded-lg bg-emerald-50/60">
                        <span className="text-slate-500 block text-[10px]">ทุนที่กระจายแล้ว</span>
                        <span className="font-bold text-emerald-700 text-sm">
                          ฿{editLotAllocatedCost.toLocaleString()}
                        </span>
                        <span className="text-slate-400 text-[10px]">
                          {editSelectedLot.total_cost
                            ? ` / ฿${editSelectedLot.total_cost.toLocaleString()}`
                            : ''}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* SKU & Product Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
                    <div>
                      <div className="h-6 flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700">
                          รหัสสินค้า (SKU) *
                        </label>
                        {conflictingEditSkuProduct ? (
                          <button
                            type="button"
                            onClick={() => syncEditIdentity({})}
                            className="text-[10px] font-bold text-rose-700 bg-rose-100 hover:bg-rose-200 px-1.5 py-0.5 rounded border border-rose-300 transition"
                          >
                            ✨ เจนใหม่ไม่ซ้ำ
                          </button>
                        ) : (
                          !editingProduct.sku.startsWith('DRAFT-') &&
                          editForm.sku !== editingProduct.sku && (
                            <button
                              type="button"
                              onClick={() =>
                                setEditForm((f) => ({ ...f, sku: editingProduct.sku }))
                              }
                              className="text-[10px] font-semibold text-slate-600 hover:text-slate-900 hover:underline transition"
                            >
                              ↩️ รหัสเดิม
                            </button>
                          )
                        )}
                      </div>
                      <input
                        type="text"
                        value={editForm.sku || ''}
                        onChange={(e) =>
                          setEditForm((f) => ({ ...f, sku: e.target.value.toUpperCase() }))
                        }
                        className={`w-full h-11 px-3.5 text-base sm:text-sm bg-white rounded-xl outline-none font-mono font-black transition ${
                          conflictingEditSkuProduct
                            ? 'border-2 border-rose-500 text-rose-900 focus:ring-2 focus:ring-rose-500 bg-rose-50/40'
                            : 'border border-purple-300 text-purple-900 focus:ring-2 focus:ring-purple-500'
                        }`}
                      />
                      {conflictingEditSkuProduct && (
                        <p className="text-[11px] font-bold text-rose-600 mt-1">
                          ⚠️ รหัส SKU นี้ซ้ำกับ &quot;{conflictingEditSkuProduct.name}&quot;
                        </p>
                      )}
                    </div>

                    <div className="sm:col-span-2">
                      <div className="h-6 flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700">
                          ชื่อสินค้า / ผลึกหิน (Product Name) *
                        </label>
                        {editNameManuallyEdited && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditNameManuallyEdited(false);
                              setEditForm((f) => ({
                                ...f,
                                name: buildAutoProductName(
                                  f.stone_type || stones[0]?.id || 'Amethyst',
                                  editShape,
                                  Boolean(f.is_freebie)
                                ),
                              }));
                            }}
                            className="text-[10px] font-semibold text-purple-600 hover:text-purple-800 hover:underline transition"
                          >
                            🔄 ตั้งชื่ออัตโนมัติ
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        placeholder="เช่น Uruguay Amethyst Deep Purple Cluster"
                        value={editForm.name || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditForm((f) => ({ ...f, name: val }));
                          setEditNameManuallyEdited(val.trim().length > 0);
                        }}
                        className="w-full h-11 px-3.5 text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-semibold transition"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                      สถานะสต็อก
                    </label>
                    <select
                      value={editForm.status || 'AVAILABLE'}
                      onChange={(e) => setEditForm((f) => ({ ...f, status: e.target.value as ProductStatus }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 bg-white font-semibold"
                    >
                      <option value="AVAILABLE">🟢 พร้อมขาย (AVAILABLE)</option>
                      <option value="RESERVED">🟠 จองแล้ว (RESERVED)</option>
                      <option value="PREP">🟡 กำลังเตรียมของ / ถ่ายรูป (PREP)</option>
                      <option value="IN_TRANSIT">🔵 อยู่ระหว่างขนส่ง (IN_TRANSIT)</option>
                      <option value="SOLD">⚫ ขายแล้ว (SOLD)</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                      สถานะของแถม
                    </label>
                    <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl border border-slate-200">
                      <button
                        type="button"
                        onClick={() => syncEditIdentity({ freebie: false })}
                        className={`py-2 text-xs font-bold rounded-lg transition ${
                          !editForm.is_freebie
                            ? 'bg-white text-purple-700 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        💎 สินค้าขายปกติ
                      </button>
                      <button
                        type="button"
                        onClick={() => syncEditIdentity({ freebie: true })}
                        className={`py-2 text-xs font-bold rounded-lg transition ${
                          editForm.is_freebie
                            ? 'bg-emerald-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        🎁 ของแถม (฿0)
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                      ประเภทการขาย *
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 h-11 p-1 bg-slate-100 rounded-xl border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setEditForm((f) => ({ ...f, item_type: 'UNIQUE' }))}
                        className={`h-full rounded-lg text-xs font-bold transition flex items-center justify-center ${
                          !isEditBulk
                            ? 'bg-purple-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        ชิ้นเดี่ยว (Unique)
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setEditForm((f) => ({
                            ...f,
                            item_type: 'BULK',
                            qty_on_hand: Math.max(2, Number(f.qty_on_hand) || 1),
                          }))
                        }
                        className={`h-full rounded-lg text-xs font-bold transition flex items-center justify-center ${
                          isEditBulk
                            ? 'bg-purple-600 text-white shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        หลายชิ้น (Bulk)
                      </button>
                    </div>
                  </div>

                  {!isEditSplitByWeight ? (
                    <div>
                      <label className="text-xs font-semibold text-slate-600 block mb-1">
                        {isEditBulk ? 'น้ำหนัก (กรัม / ชิ้น)' : 'น้ำหนัก (กรัม)'}
                      </label>
                      <input
                        type="number"
                        step="any"
                        placeholder="เช่น 485.5 g"
                        value={editForm.weight_grams ?? ''}
                        onChange={(e) =>
                          setEditForm((f) => ({
                            ...f,
                            weight_grams: e.target.value ? parseFloat(e.target.value) : null,
                          }))
                        }
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                      />
                    </div>
                  ) : (
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-600">
                          จำนวนชิ้นที่แยกน้ำหนัก
                        </label>
                        <span className="text-[10px] font-bold text-purple-700 bg-purple-100 px-1.5 py-0.5 rounded">
                          รวม {editBulkTotalWeight.toLocaleString()} g
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 h-11">
                        <button
                          type="button"
                          onClick={() =>
                            setEditForm((f) => ({
                              ...f,
                              qty_on_hand: Math.max(2, (Number(f.qty_on_hand) || 2) - 1),
                            }))
                          }
                          className="h-full px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 transition"
                        >
                          −
                        </button>
                        <input
                          type="number"
                          min="2"
                          value={editBulkCount}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            setEditForm((f) => ({
                              ...f,
                              qty_on_hand: isNaN(val) ? 2 : Math.max(2, val),
                            }));
                          }}
                          className="w-full h-full px-3 text-center text-base sm:text-sm bg-white border border-purple-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-bold text-purple-900"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setEditForm((f) => ({
                              ...f,
                              qty_on_hand: Math.max(2, Number(f.qty_on_hand) || 2) + 1,
                            }))
                          }
                          className="h-full px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 transition"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )}

                  {isEditBulk && (
                    <div className="sm:col-span-2 p-3.5 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <div>
                          <div className="text-xs font-bold text-purple-950 flex items-center gap-1.5">
                            <Scale className="w-4 h-4 text-purple-600" />
                            น้ำหนัก / ไซส์ / ราคา แต่ละชิ้นเท่ากันหรือไม่?
                          </div>
                          <p className="text-[11px] text-slate-600 mt-0.5">
                            ถ้าไม่เท่ากัน ระบบจะสร้างรหัส SKU แยกให้และกรอก น้ำหนัก ไซส์ ราคา แยกเป็นรายชิ้น ({editBulkCount} ชิ้น)
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {!isEditSplitByWeight && (
                            <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-xl px-2 h-9">
                              <span className="text-[11px] text-slate-500">จำนวน:</span>
                              <input
                                type="number"
                                min="2"
                                value={editBulkCount}
                                onChange={(e) => {
                                  const val = parseInt(e.target.value, 10);
                                  setEditForm((f) => ({
                                    ...f,
                                    qty_on_hand: isNaN(val) ? 2 : Math.max(2, val),
                                  }));
                                }}
                                className="w-12 text-center text-xs font-bold text-slate-900 outline-none"
                              />
                              <span className="text-[11px] text-slate-500">ชิ้น</span>
                            </div>
                          )}
                          <div className="grid grid-cols-2 gap-1 p-1 bg-white rounded-xl border border-purple-200">
                            <button
                              type="button"
                              onClick={() => setEditBulkWeightMode('EQUAL')}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                                editBulkWeightMode === 'EQUAL'
                                  ? 'bg-purple-600 text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              เท่ากันทุกชิ้น
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditBulkWeightMode('DIFFERENT');
                                setEditForm((f) => ({
                                  ...f,
                                  qty_on_hand: Math.max(2, Number(f.qty_on_hand) || 1),
                                }));
                                setEditBulkPieces((prev) => ({
                                  ...prev,
                                  0: {
                                    weight:
                                      prev[0]?.weight ??
                                      (editForm.weight_grams != null
                                        ? String(editForm.weight_grams)
                                        : ''),
                                    dimensions: prev[0]?.dimensions ?? (editForm.dimensions || ''),
                                    costPrice:
                                      prev[0]?.costPrice ??
                                      (editForm.cost_price ? String(editForm.cost_price) : ''),
                                    sellingPrice:
                                      prev[0]?.sellingPrice ??
                                      (editForm.selling_price
                                        ? String(editForm.selling_price)
                                        : ''),
                                    minPrice:
                                      prev[0]?.minPrice ??
                                      (editForm.min_price != null ? String(editForm.min_price) : ''),
                                    ...(prev[0]?.sku !== undefined ? { sku: prev[0].sku } : {}),
                                  },
                                }));
                              }}
                              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                                editBulkWeightMode === 'DIFFERENT'
                                  ? 'bg-purple-600 text-white shadow-2xs'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              ไม่เท่ากัน (แยกชิ้น)
                            </button>
                          </div>
                        </div>
                      </div>

                      {isEditSplitByWeight && (
                        <BulkPieceRows
                          rows={editBulkResolved.rows}
                          stoneShape={editShape}
                          isFreebie={Boolean(editForm.is_freebie)}
                          totalWeight={editBulkTotalWeight}
                          totalCost={editBulkResolved.totalCost}
                          totalSelling={editBulkResolved.totalSelling}
                          hasInvalidOrDupSku={editBulkHasInvalidOrDupSku}
                          onChangePiece={(idx, patch) =>
                            setEditBulkPieces((prev) => ({
                              ...prev,
                              [idx]: { ...(prev[idx] || {}), ...patch },
                            }))
                          }
                        />
                      )}
                    </div>
                  )}
                  {!isEditSplitByWeight && (
                    <div className="sm:col-span-2">
                      <DimensionInputs
                        value={editForm.dimensions || ''}
                        onChange={(val) => setEditForm((f) => ({ ...f, dimensions: val }))}
                        stoneShape={editShape}
                      />
                    </div>
                  )}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-600">เกรด / แหล่งที่มา</label>
                      <span className="text-[10px] text-slate-400">(เว้นว่างได้)</span>
                    </div>
                    <input
                      type="text"
                      placeholder="เช่น 5A, Top Gem, บราซิล"
                      value={editForm.grade_origin || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, grade_origin: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-purple-600" />
                        ที่เก็บสินค้า (แยกตาม Shape)
                      </label>
                      <span className="text-[10px] text-purple-700 font-bold bg-purple-50 px-1.5 py-0.5 rounded">
                        {editForm.storage_location || 'ยังไม่ระบุ'}
                      </span>
                    </div>
                    <input
                      type="text"
                      list="edit-storage-locations-list"
                      placeholder="เช่น Cabochon, Sphere, Raw"
                      value={editForm.storage_location || ''}
                      onChange={(e) => setEditForm((f) => ({ ...f, storage_location: e.target.value }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-400"
                    />
                    <datalist id="edit-storage-locations-list">
                      {shapes.map((sh) => (
                        <option key={sh.id} value={sh.id}>
                          {sh.label}
                        </option>
                      ))}
                    </datalist>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {shapes.map((sh) => (
                        <button
                          key={sh.id}
                          type="button"
                          onClick={() => setEditForm((f) => ({ ...f, storage_location: sh.id }))}
                          className={`text-[10px] px-2 py-0.5 rounded border transition ${
                            editForm.storage_location === sh.id
                              ? 'bg-purple-600 text-white border-purple-600 font-bold'
                              : 'bg-white text-slate-600 border-slate-200 hover:bg-purple-50 hover:text-purple-700'
                          }`}
                        >
                          {sh.id}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">
                      🏷️ ชุดขาย / แคมเปญ (Campaign Tag)
                    </label>
                    <select
                      value={editForm.campaign_tag || ''}
                      onChange={(e) =>
                        setEditForm((f) => ({ ...f, campaign_tag: e.target.value || null }))
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-purple-400 bg-white font-semibold"
                    >
                      <option value="">⚪ ยังไม่เข้าชุดใดๆ</option>
                      {campaigns.map((c) => (
                        <option key={c.id} value={c.id}>
                          🏷️ {c.id}: {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  {isEditSplitByWeight ? (
                    <div className="sm:col-span-2 p-3.5 bg-purple-50/60 border border-purple-200 rounded-2xl flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        <span className="font-bold text-purple-950 block">
                          แยกกรอก น้ำหนัก • ไซส์ • ราคา รายชิ้นไว้ด้านบนแล้ว
                        </span>
                        <span className="text-[11px] text-slate-500">
                          ทั้งหมด {editBulkCount} รหัส • นน.รวม {editBulkTotalWeight.toLocaleString()} g
                        </span>
                      </div>
                      <div className="flex items-center gap-2 font-bold">
                        <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-800">
                          ทุนรวม ฿{editBulkResolved.totalCost.toLocaleString()}
                        </span>
                        {!editForm.is_freebie && (
                          <span className="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-900">
                            ขายรวม ฿{editBulkResolved.totalSelling.toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : (
                    <>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-600">ราคาทุน (฿)</label>
                      {editForm.cost_price === undefined || editForm.cost_price === null ? (
                        <span className="text-[10px] text-amber-700 font-bold bg-amber-100 px-1.5 py-0.2 rounded border border-amber-300">
                          ยังไม่ระบุ
                        </span>
                      ) : Number(editForm.cost_price) === 0 ? (
                        <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                          ได้ฟรี (฿0)
                        </span>
                      ) : null}
                    </div>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0 (ถ้าได้ฟรีใส่ 0)"
                      value={editForm.cost_price === undefined || editForm.cost_price === null ? '' : editForm.cost_price}
                      onFocus={(e) => { if (e.target.value === '0') e.target.select(); }}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          cost_price: e.target.value === '' ? undefined : parseFloat(e.target.value),
                        }))
                      }
                      className={`w-full px-3.5 py-2.5 rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 ${
                        editForm.cost_price === undefined || editForm.cost_price === null
                          ? 'bg-amber-50/50 border-2 border-amber-300 focus:ring-amber-400'
                          : 'border border-slate-200 focus:ring-blue-400'
                      }`}
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-semibold text-slate-600">ราคาขาย (฿)</label>
                      {(editForm.selling_price === undefined || editForm.selling_price === null || editForm.selling_price <= 0) ? (
                        <span className="text-[10px] text-amber-800 font-bold bg-amber-100 px-1.5 py-0.2 rounded border border-amber-300">
                          🟡 รอตั้งราคา
                        </span>
                      ) : (
                        <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                          ✓ ระบุแล้ว
                        </span>
                      )}
                    </div>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0.00"
                      value={editForm.selling_price === undefined || editForm.selling_price === null ? '' : editForm.selling_price}
                      onFocus={(e) => { if (e.target.value === '0') e.target.select(); }}
                      onChange={(e) =>
                        setEditForm((f) => ({
                          ...f,
                          selling_price: e.target.value === '' ? undefined : parseFloat(e.target.value),
                        }))
                      }
                      className={`w-full px-3.5 py-2.5 rounded-xl text-base sm:text-sm focus:outline-none focus:ring-2 font-bold ${
                        editForm.selling_price === undefined || editForm.selling_price === null || editForm.selling_price <= 0
                          ? 'bg-amber-50 border-2 border-amber-400 text-amber-900 focus:ring-amber-400'
                          : 'border border-slate-200 text-emerald-700 focus:ring-blue-400'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">ราคาต่ำสุดที่ลดได้ (฿)</label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder="0.00"
                      value={editForm.min_price ?? ''}
                      onFocus={(e) => { if (e.target.value === '0') e.target.select(); }}
                      onChange={(e) => setEditForm((f) => ({ ...f, min_price: e.target.value ? parseFloat(e.target.value) : null }))}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 text-amber-800"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-600 block mb-1">จำนวนคงเหลือ</label>
                    <input
                      type="number"
                      min={isEditBulk ? 2 : 0}
                      disabled={editForm.item_type !== 'BULK'}
                      value={isEditBulk ? editBulkCount : editForm.qty_on_hand ?? 1}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setEditForm((f) => ({
                          ...f,
                          qty_on_hand: isEditBulk ? (isNaN(val) ? 2 : Math.max(2, val)) : val || 0,
                        }));
                      }}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-base sm:text-sm focus:outline-none focus:ring-2 focus:ring-blue-400 font-bold disabled:bg-slate-100 disabled:text-slate-400"
                    />
                  </div>
                    </>
                  )}
                  {/* Media: Image & Video from device */}
                  <div className="sm:col-span-2 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
                    <ImageUploader
                      images={editForm.r2_thumbnail_url ? [editForm.r2_thumbnail_url] : []}
                      onChange={(imgs) => setEditForm((f) => ({ ...f, r2_thumbnail_url: imgs[0] || null }))}
                      maxFiles={1}
                      folder="products"
                      sku={editForm.sku}
                      label="รูปหน้าปกสินค้า (ถ่ายด้วยกล้อง หรือเลือกจากเครื่อง)"
                    />
                  </div>

                  <div className="sm:col-span-2 p-3.5 bg-slate-50 border border-slate-200 rounded-2xl">
                    <VideoUploader
                      videoUrl={editForm.drive_video_url || null}
                      onChange={(vUrl) => setEditForm((f) => ({ ...f, drive_video_url: vUrl }))}
                      sku={editForm.sku}
                      label="คลิปวิดีโอของหิน (ถ่ายคลิปสด หรือเลือกจากเครื่อง)"
                    />
                  </div>
                </div>
              </div>

              {/* Pinned Sticky Footer Actions */}
              <div className="shrink-0 px-5 sm:px-6 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-slate-200 bg-white flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="flex-1 sm:flex-initial px-4 py-3 sm:py-2.5 min-h-[46px] text-sm font-semibold rounded-2xl bg-slate-100 text-slate-700 hover:bg-slate-200 active:scale-95 transition"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={() => handleEditSave()}
                  disabled={
                    isSaving ||
                    (!isEditSplitByWeight && Boolean(conflictingEditSkuProduct)) ||
                    editBulkHasInvalidOrDupSku
                  }
                  className="flex-1 sm:flex-initial px-5 py-3 sm:py-2.5 min-h-[46px] text-sm font-medium rounded-xl bg-white border border-zinc-200 text-zinc-800 hover:bg-zinc-50 transition flex items-center justify-center gap-2 disabled:opacity-40 disabled:pointer-events-none"
                >
                  <Save className="w-4 h-4" />
                  <span>
                    {isSaving
                      ? 'กำลังบันทึก...'
                      : isEditSplitByWeight
                      ? `บันทึก (${editBulkCount} ชิ้น)`
                      : 'บันทึก'}
                  </span>
                </button>
                {editingProduct.status === 'PREP' && editForm.status === 'PREP' && (
                  <button
                    type="button"
                    onClick={() => handleEditSave('AVAILABLE')}
                    disabled={
                      isSaving ||
                      (!isEditSplitByWeight && Boolean(conflictingEditSkuProduct)) ||
                      editBulkHasInvalidOrDupSku
                    }
                    className="flex-[2] sm:flex-initial px-5 py-3 sm:py-2.5 min-h-[46px] text-sm font-medium rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 transition flex items-center justify-center gap-2 disabled:opacity-40 disabled:pointer-events-none"
                  >
                    <Check className="w-4 h-4" />
                    <span>
                      {isEditSplitByWeight
                        ? `บันทึก & เปิดขาย (${editBulkCount} ชิ้น)`
                        : 'บันทึก & เปิดขาย'}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Google Sheets Live Feed Modal */}
        <GoogleSheetsModal
          isOpen={showSheetsModal}
          onClose={() => setShowSheetsModal(false)}
          defaultTab="products"
        />

        {/* Barcode Label Print Modal */}
        <BarcodePrintModal
          isOpen={showBarcodeModal}
          onClose={() => setShowBarcodeModal(false)}
          products={products}
          initialSelectedProducts={barcodeTargetProducts}
          onPrintSuccess={handleMarkBarcodePrinted}
        />

        {/* Damaged Stone / Convert to Freebie Modal */}
        {damagedModalProduct && (
          <div
            onClick={() => setDamagedModalProduct(null)}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden"
            >
              <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
                <div>
                  <h3 className="font-bold text-base">จัดการหินแตก / มีตำหนิ</h3>
                  <p className="text-xs text-slate-300 font-mono mt-0.5">
                    {damagedModalProduct.sku} • {damagedModalProduct.name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDamagedModalProduct(null)}
                  className="p-1.5 rounded-full hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center justify-between">
                  <span>ทุนหินชิ้นนี้:</span>
                  <span className="font-bold text-slate-900">
                    ฿{Number(damagedModalProduct.cost_price || 0).toLocaleString()}
                  </span>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    หมายเหตุ (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    placeholder="เช่น ทำตกแตกตอนแพ็ก / บิ่นมุมล่าง"
                    value={damagedNote}
                    onChange={(e) => setDamagedNote(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                  />
                </div>

                <div className="space-y-2.5 pt-1">
                  <button
                    type="button"
                    disabled={isHandlingDamaged}
                    onClick={() => {
                      if (
                        confirm(
                          `ยืนยันตัด "${damagedModalProduct.sku}" เป็นแตกเสียหาย (DAMAGED)?\n\nสต็อกจะเหลือ 0 และจะไม่นับเป็นยอดขายในหน้า /orders`
                        )
                      ) {
                        handleSubmitDamagedAction('DAMAGED');
                      }
                    }}
                    className="w-full p-3.5 rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-left transition disabled:opacity-50"
                  >
                    <p className="font-bold text-sm text-rose-800">
                      💔 1. แจ้งแตกเสียหาย / ตัดสูญเสีย (DAMAGED)
                    </p>
                    <p className="text-[11px] text-rose-600 mt-0.5">
                      ตัดสต็อกเหลือ 0, ถอดออกจากชุดขาย (ถ้ามี), บันทึกประวัติ DAMAGED ไม่ปนกับยอดขาย
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={isHandlingDamaged}
                    onClick={() => {
                      if (
                        confirm(
                          `ยืนยันเปลี่ยน "${damagedModalProduct.sku}" เป็นของแถม (GIFT-${damagedModalProduct.sku})?\n\nราคาขายจะถูกตั้งเป็น ฿0 และย้ายเข้าคลังหินของแถม`
                        )
                      ) {
                        handleSubmitDamagedAction('CONVERT_TO_FREEBIE');
                      }
                    }}
                    className="w-full p-3.5 rounded-2xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-left transition disabled:opacity-50"
                  >
                    <p className="font-bold text-sm text-emerald-800">
                      🎁 2. เปลี่ยนเป็นของแถม (ย้ายไปคลังหินของแถม)
                    </p>
                    <p className="text-[11px] text-emerald-700 mt-0.5">
                      เปลี่ยนรหัสเป็น GIFT-..., ตั้งราคาขาย ฿0, ถอดออกจากชุดขาย เพื่อใช้แถมลูกค้า
                    </p>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
