'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import ImageUploader from '@/components/ImageUploader';
import VideoUploader from '@/components/VideoUploader';
import DimensionInputs from '@/components/DimensionInputs';
import BulkPieceRows, {
  BulkPieceInput,
  resolveBulkPieceRows,
} from '@/components/BulkPieceRows';
import {
  fetchStockLots,
  fetchProducts,
  createProduct,
  generateSmartSku,
  generateGiftSku,
  buildAutoProductName,
  generateSequentialSkus,
} from '@/lib/inventoryService';
import {
  StockLot,
  Product,
  ItemType,
  ProductStatus,
} from '@/types';
import {
  StoneShapeItem,
  StoneTypeItem,
  getStoneShapes,
  getStoneTypes,
  saveStoneTypes,
  fetchCloudSettings,
  groupStoneTypes,
} from '@/lib/settingsService';
import StoneTypeCombobox from '@/components/StoneTypeCombobox';
import {
  PlusCircle,
  Gem,
  Scale,
  Maximize2,
  DollarSign,
  FolderOpen,
  Video,
  CheckCircle2,
  MapPin,
  Sparkles,
  ArrowLeft,
  Layers,
  AlertCircle,
  Copy,
  X,
  Gift,
  Package,
  Tag,
  Camera,
} from 'lucide-react';
import Link from 'next/link';

export default function NewProductPage() {
  const router = useRouter();

  const [lots, setLots] = useState<StockLot[]>([]);
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [existingSkus, setExistingSkus] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);

  // Entry Mode: Quick Photo Draft first vs Full Form
  const [entryMode, setEntryMode] = useState<'QUICK_PHOTO' | 'FULL'>('QUICK_PHOTO');
  const [quickLotId, setQuickLotId] = useState<string>('');
  const [quickStoneType, setQuickStoneType] = useState<string>('');
  const [quickShape, setQuickShape] = useState<string>('');
  const [quickPhotos, setQuickPhotos] = useState<string[]>([]);
  const [quickNames, setQuickNames] = useState<Record<number, string>>({});
  const [isSavingQuick, setIsSavingQuick] = useState(false);
  const [quickProgress, setQuickProgress] = useState<string>('');

  // Freebie Gift states
  const [isFreebie, setIsFreebie] = useState<boolean>(false);
  const [freebieKind, setFreebieKind] = useState<'CRYSTAL' | 'ACCESSORY'>('CRYSTAL');
  const [costZeroFromLot, setCostZeroFromLot] = useState<boolean>(true);
  const [accessoryPreset, setAccessoryPreset] = useState<string>('POUCH');

  // Form states
  const [shapes, setShapes] = useState<StoneShapeItem[]>([]);
  const [stones, setStones] = useState<StoneTypeItem[]>([]);
  const [lotId, setLotId] = useState<string>('');
  const [stoneShape, setStoneShape] = useState<string>('Sphere');
  const [stoneType, setStoneType] = useState<string>('Amethyst');
  const [sku, setSku] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [nameEditedManually, setNameEditedManually] = useState<boolean>(false);
  const [itemType, setItemType] = useState<ItemType>('UNIQUE');
  const [bulkWeightMode, setBulkWeightMode] = useState<'EQUAL' | 'DIFFERENT'>('EQUAL');
  const [bulkPieces, setBulkPieces] = useState<Record<number, BulkPieceInput>>({});
  const [weightGrams, setWeightGrams] = useState<string>('');
  const [dimensions, setDimensions] = useState<string>('');
  const [gradeOrigin, setGradeOrigin] = useState<string>('');
  const [costPrice, setCostPrice] = useState<string>('');
  const [sellingPrice, setSellingPrice] = useState<string>('');
  const [minPrice, setMinPrice] = useState<string>('');
  const [qtyOnHand, setQtyOnHand] = useState<number>(1);
  const [status, setStatus] = useState<ProductStatus>('AVAILABLE');
  const [storageLocation, setStorageLocation] = useState<string>('Sphere');

  // Media (ไฟล์จากเครื่อง / กล้อง ไม่ต้องใช้ URL)
  const [thumbnailImages, setThumbnailImages] = useState<string[]>([]);
  const [galleryImages, setGalleryImages] = useState<string[]>([]);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasSavedDraft, setHasSavedDraft] = useState(false);
  const [duplicateBanner, setDuplicateBanner] = useState<{
    fromSku: string;
    fromName: string;
    newSku: string;
  } | null>(null);

  const LS_NEW_PRODUCT_DRAFT = 'vivida_new_product_draft_v1';

  // Load lots, custom shapes, custom stones & existing skus (and handle Duplicate action)
  useEffect(() => {
    async function load() {
      setLoading(true);
      try {
        let loadedShapes = getStoneShapes();
        let loadedStones = getStoneTypes();
        setShapes(loadedShapes);
        setStones(loadedStones);

        const [l, p, cloud] = await Promise.all([
          fetchStockLots(),
          fetchProducts(),
          fetchCloudSettings(),
        ]);
        if (cloud) {
          if (cloud.shapes && cloud.shapes.length > 0) {
            loadedShapes = cloud.shapes;
            setShapes(cloud.shapes);
          }
          if (cloud.stones && cloud.stones.length > 0) {
            loadedStones = cloud.stones;
            setStones(cloud.stones);
          }
        }
        setLots(l);
        setAllProducts(p);
        const skus = p.map((prod) => prod.sku);
        setExistingSkus(skus);

        // Check if user clicked "ทำซ้ำ (Duplicate)" from a product
        const dupRaw =
          typeof window !== 'undefined'
            ? sessionStorage.getItem('crystal_duplicate_item')
            : null;

        if (dupRaw) {
          try {
            const dup = JSON.parse(dupRaw) as Product;
            sessionStorage.removeItem('crystal_duplicate_item');

            // Find matching shape
            const skuPrefix = dup.sku.split('-')[0] || '';
            const matchedShape =
              loadedShapes.find((s) => s.code.toUpperCase() === skuPrefix.toUpperCase()) ||
              loadedShapes.find((s) => dup.name.toLowerCase().includes(s.id.toLowerCase())) ||
              loadedShapes[0];

            const shapeToUse = matchedShape?.id || 'Sphere';
            const stoneToUse = dup.stone_type || loadedStones[0]?.id || 'Amethyst';

            setStoneShape(shapeToUse);
            setStoneType(stoneToUse);

            // Pre-fill form fields
            if (dup.lot_id) setLotId(dup.lot_id);
            setName(dup.name || buildAutoProductName(stoneToUse, shapeToUse, false));
            setNameEditedManually(
              Boolean(dup.name && dup.name !== buildAutoProductName(stoneToUse, shapeToUse, false))
            );
            setItemType(dup.item_type || 'UNIQUE');
            if (dup.grade_origin) setGradeOrigin(dup.grade_origin);
            if (dup.storage_location) setStorageLocation(dup.storage_location);
            if (dup.cost_price && dup.cost_price > 0) setCostPrice(String(dup.cost_price));
            if (dup.selling_price && dup.selling_price > 0) setSellingPrice(String(dup.selling_price));
            if (dup.min_price) setMinPrice(String(dup.min_price));
            if (dup.dimensions) setDimensions(dup.dimensions);
            if (dup.weight_grams) setWeightGrams(String(dup.weight_grams));

            // Generate the NEXT sequential SKU for this shape + stone
            const nextSku = generateSmartSku(
              stoneToUse,
              skus,
              shapeToUse,
              loadedShapes,
              loadedStones
            );
            setSku(nextSku);

            setDuplicateBanner({
              fromSku: dup.sku,
              fromName: dup.name,
              newSku: nextSku,
            });
            setEntryMode('FULL');
            return;
          } catch (e) {
            console.warn('Failed to parse duplicate product data:', e);
          }
        }

        // Default initial SKU if not duplicating
        const initialShape = loadedShapes[0]?.id || 'Sphere';
        const initialStone = loadedStones[0]?.id || 'Amethyst';
        setStoneShape(initialShape);
        setStoneType(initialStone);
        setStorageLocation(initialShape);

        const initialSku = generateSmartSku(
          initialStone,
          skus,
          initialShape,
          loadedShapes,
          loadedStones
        );
        setSku(initialSku);
        setName(buildAutoProductName(initialStone, initialShape, false));
        setNameEditedManually(false);

        // Check URL params for ?mode=freebie or ?type=freebie or ?mode=full
        if (typeof window !== 'undefined') {
          const params = new URLSearchParams(window.location.search);
          const hasFreebieParam =
            params.get('mode') === 'freebie' ||
            params.get('type') === 'freebie' ||
            params.get('freebie') === 'true';

          if (params.get('mode') === 'full') {
            setEntryMode('FULL');
          }
          if (hasFreebieParam) {
            setEntryMode('FULL');
            setIsFreebie(true);
            setSellingPrice('0');
            setMinPrice('0');
            const giftSku = generateGiftSku(skus, {
              isStone: true,
              stoneType: initialStone,
              shapeId: initialShape,
              customShapes: loadedShapes,
              customStones: loadedStones,
            });
            setSku(giftSku);
            setName(buildAutoProductName(initialStone, initialShape, true));
            setNameEditedManually(false);
          } else {
            // Restore unsaved form draft from localStorage
            try {
              const rawDraft = localStorage.getItem(LS_NEW_PRODUCT_DRAFT);
              if (rawDraft) {
                const d = JSON.parse(rawDraft);
                if (d && typeof d === 'object') {
                  if (d.entryMode === 'QUICK_PHOTO' || d.entryMode === 'FULL') setEntryMode(d.entryMode);
                  if (typeof d.quickLotId === 'string') setQuickLotId(d.quickLotId);
                  if (typeof d.quickStoneType === 'string') setQuickStoneType(d.quickStoneType);
                  if (typeof d.quickShape === 'string') setQuickShape(d.quickShape);
                  if (Array.isArray(d.quickPhotos)) setQuickPhotos(d.quickPhotos);
                  if (d.quickNames && typeof d.quickNames === 'object') setQuickNames(d.quickNames);
                  if (typeof d.lotId === 'string') setLotId(d.lotId);
                  if (typeof d.stoneShape === 'string' && d.stoneShape) setStoneShape(d.stoneShape);
                  if (typeof d.stoneType === 'string' && d.stoneType) setStoneType(d.stoneType);
                  if (typeof d.name === 'string' && d.name) setName(d.name);
                  if (typeof d.nameEditedManually === 'boolean') setNameEditedManually(d.nameEditedManually);
                  if (d.itemType === 'UNIQUE' || d.itemType === 'BULK') setItemType(d.itemType);
                  if (d.bulkWeightMode === 'EQUAL' || d.bulkWeightMode === 'DIFFERENT') setBulkWeightMode(d.bulkWeightMode);
                  if (d.bulkPieces && typeof d.bulkPieces === 'object') setBulkPieces(d.bulkPieces);
                  if (typeof d.weightGrams === 'string') setWeightGrams(d.weightGrams);
                  if (typeof d.dimensions === 'string') setDimensions(d.dimensions);
                  if (typeof d.gradeOrigin === 'string') setGradeOrigin(d.gradeOrigin);
                  if (typeof d.costPrice === 'string') setCostPrice(d.costPrice);
                  if (typeof d.sellingPrice === 'string') setSellingPrice(d.sellingPrice);
                  if (typeof d.minPrice === 'string') setMinPrice(d.minPrice);
                  if (typeof d.qtyOnHand === 'number') setQtyOnHand(d.qtyOnHand);
                  if (typeof d.status === 'string') setStatus(d.status);
                  if (typeof d.storageLocation === 'string') setStorageLocation(d.storageLocation);
                  if (Array.isArray(d.thumbnailImages)) setThumbnailImages(d.thumbnailImages);
                  if (Array.isArray(d.galleryImages)) setGalleryImages(d.galleryImages);
                  if (typeof d.videoUrl === 'string' || d.videoUrl === null) setVideoUrl(d.videoUrl);
                  setHasSavedDraft(true);
                }
              }
            } catch {
              // ignore invalid draft
            }
          }
        }
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  // Non-stone accessory preset definitions
  const ACCESSORY_PRESETS: Record<
    string,
    { label: string; name: string; skuCode: string; icon: string; defaultCost: number }
  > = {
    POUCH: {
      label: 'ถุงผ้ากำมะหยี่',
      name: 'ถุงผ้ากำมะหยี่ใส่อัญมณี (Velvet Pouch)',
      skuCode: 'POUCH',
      icon: '🟣',
      defaultCost: 3,
    },
    STAND: {
      label: 'ฐานไม้ตั้งหิน',
      name: 'ฐานไม้ธรรมชาติสำหรับวางหิน (Wood Stand)',
      skuCode: 'STAND',
      icon: '🪵',
      defaultCost: 15,
    },
    SAGE: {
      label: 'ไม้หอม / ไวท์เสจ',
      name: 'ไม้หอมพาโลซานโต / ไวท์เสจชำระล้างพลังงาน (Sage/Palo Santo)',
      skuCode: 'SAGE',
      icon: '🌿',
      defaultCost: 20,
    },
    STICKER: {
      label: 'สติกเกอร์ & การ์ด',
      name: 'ชุดสติกเกอร์และโปสการ์ดขอบคุณ (Thank You Card & Stickers)',
      skuCode: 'STICKER',
      icon: '🏷️',
      defaultCost: 2,
    },
    CUSTOM: {
      label: 'ของแถมอื่นๆ',
      name: 'ของสมนาคุณพิเศษจากทางร้าน (Special Gift)',
      skuCode: 'GIFT',
      icon: '🎁',
      defaultCost: 0,
    },
  };

  const applyAccessoryPreset = (presetKey: string) => {
    setAccessoryPreset(presetKey);
    const p = ACCESSORY_PRESETS[presetKey] || ACCESSORY_PRESETS.CUSTOM;
    setName(p.name);
    setNameEditedManually(false);
    setCostPrice(String(p.defaultCost));
    setSellingPrice('0');
    setMinPrice('0');
    setItemType('BULK');
    setBulkWeightMode('EQUAL');
    setQtyOnHand((prev) => (prev <= 1 ? 50 : prev));
    setStorageLocation('Gift Box / เคาน์เตอร์');
    const newSku = generateGiftSku(existingSkus, {
      isStone: false,
      categoryCode: p.skuCode,
    });
    setSku(newSku);
  };

  const clearBulkPieceSkuOverrides = () => {
    setBulkPieces((prev) => {
      const next: Record<number, BulkPieceInput> = {};
      for (const [k, v] of Object.entries(prev)) {
        const { sku: _s, ...rest } = v;
        next[Number(k)] = rest;
      }
      return next;
    });
  };

  const handleModeChange = (freebieMode: boolean) => {
    setIsFreebie(freebieMode);
    clearBulkPieceSkuOverrides();
    if (freebieMode) {
      setSellingPrice('0');
      setMinPrice('0');
      if (freebieKind === 'ACCESSORY') {
        applyAccessoryPreset(accessoryPreset);
      } else {
        const giftSku = generateGiftSku(existingSkus, {
          isStone: true,
          stoneType,
          shapeId: stoneShape,
          customShapes: shapes,
          customStones: stones,
        });
        setSku(giftSku);
        if (!nameEditedManually) {
          setName(buildAutoProductName(stoneType, stoneShape, true));
        }
        if (costZeroFromLot && lotId) {
          setCostPrice('0');
        }
      }
    } else {
      const regSku = generateSmartSku(stoneType, existingSkus, stoneShape, shapes, stones);
      setSku(regSku);
      if (!nameEditedManually) {
        setName(buildAutoProductName(stoneType, stoneShape, false));
      }
      setSellingPrice('');
      setMinPrice('');
      if (itemType === 'BULK' && qtyOnHand === 50) {
        setItemType('UNIQUE');
        setQtyOnHand(1);
      }
    }
  };

  const handleFreebieKindChange = (kind: 'CRYSTAL' | 'ACCESSORY') => {
    setFreebieKind(kind);
    if (kind === 'ACCESSORY') {
      applyAccessoryPreset(accessoryPreset);
    } else {
      const giftSku = generateGiftSku(existingSkus, {
        isStone: true,
        stoneType,
        shapeId: stoneShape,
        customShapes: shapes,
        customStones: stones,
      });
      setSku(giftSku);
      setName(buildAutoProductName(stoneType, stoneShape, true));
      setNameEditedManually(false);
      if (costZeroFromLot && lotId) {
        setCostPrice('0');
      }
    }
  };

  // When stoneShape changes, auto-generate new SKU, update product name, and sync storage location
  const handleStoneShapeChange = (newShape: string) => {
    const prevShape = stoneShape;
    setStoneShape(newShape);
    const newSku = isFreebie
      ? generateGiftSku(existingSkus, {
          isStone: true,
          stoneType,
          shapeId: newShape,
          customShapes: shapes,
          customStones: stones,
        })
      : generateSmartSku(stoneType, existingSkus, newShape, shapes, stones);
    setSku(newSku);
    clearBulkPieceSkuOverrides();

    if (!nameEditedManually) {
      setName(buildAutoProductName(stoneType, newShape, isFreebie));
    }

    // Keep storageLocation separated by shape if empty or previously matching a shape
    if (
      !storageLocation ||
      storageLocation === prevShape ||
      shapes.some((s) => s.id === storageLocation)
    ) {
      setStorageLocation(newShape);
    }
  };

  // When stoneType changes, auto-generate new SKU and update product name if not manually customized
  const handleStoneTypeChange = (newType: string) => {
    setStoneType(newType);
    const newSku = isFreebie
      ? generateGiftSku(existingSkus, {
          isStone: true,
          stoneType: newType,
          shapeId: stoneShape,
          customShapes: shapes,
          customStones: stones,
        })
      : generateSmartSku(newType, existingSkus, stoneShape, shapes, stones);
    setSku(newSku);
    clearBulkPieceSkuOverrides();

    if (!nameEditedManually) {
      setName(buildAutoProductName(newType, stoneShape, isFreebie));
    }
  };

  // Add brand new stone type on the fly
  const handleAddNewStone = (newStone: StoneTypeItem) => {
    setStones((prev) => {
      const next = [...prev.filter((s) => s.id !== newStone.id), newStone];
      saveStoneTypes(next);
      return next;
    });
  };

  // Selected lot details for reference
  const selectedLot = lots.find((l) => l.id === lotId);
  const lotProducts = useMemo(() => {
    if (!lotId) return [];
    return allProducts.filter((p) => p.lot_id === lotId);
  }, [lotId, allProducts]);
  const lotProductCount = lotProducts.length;
  const lotTotalWeight = lotProducts.reduce(
    (sum: number, p: Product) => sum + (Number(p.weight_grams) || 0),
    0
  );
  const lotAllocatedCost = lotProducts.reduce(
    (sum: number, p: Product) => sum + (Number(p.cost_price) || 0),
    0
  );

  // Profit calculation
  const numCost = parseFloat(costPrice) || 0;
  const numSelling = parseFloat(sellingPrice) || 0;
  const profit = numSelling - numCost;
  const marginPct = numSelling > 0 ? Math.round((profit / numSelling) * 100) : 0;

  // Duplicate SKU check
  const isDuplicateSku = Boolean(
    sku.trim() &&
      existingSkus.some(
        (existing) => existing.trim().toUpperCase() === sku.trim().toUpperCase()
      )
  );

  // Sequential SKUs when BULK + DIFFERENT weights (each piece gets its own unique SKU)
  const bulkCount = itemType === 'BULK' ? Math.max(2, qtyOnHand) : 1;
  const isSplitByWeight = itemType === 'BULK' && bulkWeightMode === 'DIFFERENT';

  const bulkAutoSkus = useMemo(
    () => generateSequentialSkus(sku, bulkCount, existingSkus),
    [sku, bulkCount, existingSkus]
  );

  const bulkResolved = useMemo(
    () => resolveBulkPieceRows(bulkCount, bulkAutoSkus, bulkPieces, existingSkus, isFreebie),
    [bulkCount, bulkAutoSkus, bulkPieces, existingSkus, isFreebie]
  );

  const bulkSkus = bulkResolved.rows.map((r) => r.sku);
  const bulkHasInvalidOrDupSku = isSplitByWeight && bulkResolved.hasInvalidOrDupSku;
  const bulkTotalWeight = bulkResolved.totalWeight;

  // Compute sequential DRAFT-YYMM-NNN SKUs without colliding with existingSkus
  const draftSkusPreview = useMemo(() => {
    const now = new Date();
    const yymm = `${String(now.getFullYear()).slice(-2)}${String(now.getMonth() + 1).padStart(2, '0')}`;
    const used = new Set(existingSkus.map((s) => s.trim().toUpperCase()));
    const result: string[] = [];
    let counter = 1;
    for (let i = 0; i < quickPhotos.length; i++) {
      while (true) {
        const candidate = `DRAFT-${yymm}-${String(counter).padStart(3, '0')}`;
        counter++;
        if (!used.has(candidate)) {
          used.add(candidate);
          result.push(candidate);
          break;
        }
      }
    }
    return result;
  }, [quickPhotos.length, existingSkus]);

  const handleQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (quickPhotos.length === 0) {
      alert('กรุณาถ่ายหรือเลือกรูปหินอย่างน้อย 1 รูป');
      return;
    }
    setIsSavingQuick(true);
    try {
      for (let i = 0; i < quickPhotos.length; i++) {
        setQuickProgress(`กำลังบันทึก ${i + 1}/${quickPhotos.length}...`);
        const draftSku = draftSkusPreview[i];
        const customName = quickNames[i]?.trim();
        const fallbackTitle = quickStoneType
          ? `${quickStoneType}${quickShape ? ` ${quickShape}` : ''} #${i + 1}`
          : `หินรอลงข้อมูล #${draftSku.split('-').pop()}`;

        await createProduct({
          sku: draftSku,
          lot_id: quickLotId || null,
          name: customName || fallbackTitle,
          stone_type: quickStoneType || 'รอระบุชนิดหิน',
          item_type: 'UNIQUE',
          is_freebie: false,
          weight_grams: null,
          dimensions: null,
          grade_origin: 'รอลงข้อมูลเพิ่มเติม',
          cost_price: 0,
          selling_price: 0,
          min_price: null,
          qty_on_hand: 1,
          status: 'PREP',
          r2_thumbnail_url: quickPhotos[i],
          r2_gallery_urls: [],
          drive_media_folder_url: null,
          drive_video_url: null,
          storage_location: quickShape || null,
        });
      }

      try {
        localStorage.removeItem(LS_NEW_PRODUCT_DRAFT);
      } catch {
        // ignore
      }
      alert(`บันทึกรูปหินรอลงข้อมูล ${quickPhotos.length} ชิ้นเรียบร้อย! ไปใส่รายละเอียดต่อได้เลย`);
      router.push('/products?status=PREP');
    } catch (err: any) {
      console.error(err);
      alert('บันทึกล้มเหลว: ' + (err?.message || 'เกิดข้อผิดพลาด'));
    } finally {
      setIsSavingQuick(false);
      setQuickProgress('');
    }
  };

  // Auto-save unsaved form draft to localStorage
  useEffect(() => {
    if (loading || duplicateBanner || isFreebie) return;
    try {
      const payload = {
        entryMode,
        quickLotId,
        quickStoneType,
        quickShape,
        quickPhotos,
        quickNames,
        lotId,
        stoneShape,
        stoneType,
        name,
        nameEditedManually,
        itemType,
        bulkWeightMode,
        bulkPieces,
        weightGrams,
        dimensions,
        gradeOrigin,
        costPrice,
        sellingPrice,
        minPrice,
        qtyOnHand,
        status,
        storageLocation,
        thumbnailImages,
        galleryImages,
        videoUrl,
      };
      localStorage.setItem(LS_NEW_PRODUCT_DRAFT, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [
    loading,
    duplicateBanner,
    isFreebie,
    entryMode,
    quickLotId,
    quickStoneType,
    quickShape,
    quickPhotos,
    quickNames,
    lotId,
    stoneShape,
    stoneType,
    name,
    nameEditedManually,
    itemType,
    bulkWeightMode,
    bulkPieces,
    weightGrams,
    dimensions,
    gradeOrigin,
    costPrice,
    sellingPrice,
    minPrice,
    qtyOnHand,
    status,
    storageLocation,
    thumbnailImages,
    galleryImages,
    videoUrl,
  ]);

  const handleClearNewProductDraft = () => {
    if (!confirm('ต้องการล้างข้อมูลที่กรอกค้างไว้ทั้งหมดหรือไม่?')) return;
    try {
      localStorage.removeItem(LS_NEW_PRODUCT_DRAFT);
    } catch {
      // ignore
    }
    window.location.reload();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sku.trim() || !name.trim()) {
      alert('กรุณากรอกรหัส SKU และชื่อสินค้า');
      return;
    }

    if (isSplitByWeight) {
      if (bulkHasInvalidOrDupSku) {
        alert('พบรหัส SKU ว่างหรือซ้ำในรายการแยกชิ้น กรุณาตรวจสอบรหัสหน้าช่องน้ำหนักอีกครั้ง');
        return;
      }
    } else if (isDuplicateSku) {
      const suggested = isFreebie
        ? generateGiftSku(existingSkus, {
            isStone: freebieKind === 'CRYSTAL',
            stoneType,
            shapeId: stoneShape,
            categoryCode: accessoryPreset,
            customShapes: shapes,
            customStones: stones,
          })
        : generateSmartSku(stoneType, existingSkus, stoneShape, shapes, stones);
      alert(`รหัส SKU "${sku.trim()}" มีอยู่ในคลังแล้ว กรุณาใช้รหัสอื่น (เช่น ${suggested})`);
      return;
    }

    setIsSubmitting(true);
    try {
      const finalCost = isFreebie && costZeroFromLot && lotId ? 0 : numCost;
      const finalSelling = isFreebie ? 0 : numSelling;
      const finalMinPrice = isFreebie ? 0 : (minPrice ? parseFloat(minPrice) : null);
      const finalStoneType = isFreebie && freebieKind === 'ACCESSORY' ? 'Accessory' : stoneType;
      const finalGrade = isFreebie
        ? [gradeOrigin.trim(), '[FREEBIE]'].filter(Boolean).join(' ')
        : (gradeOrigin.trim() || null);

      const basePayload = {
        lot_id: lotId || null,
        name: name.trim(),
        stone_type: finalStoneType,
        is_freebie: isFreebie,
        dimensions: dimensions.trim() || null,
        grade_origin: finalGrade,
        cost_price: finalCost,
        selling_price: finalSelling,
        min_price: finalMinPrice,
        status,
        r2_thumbnail_url: thumbnailImages.length > 0 ? thumbnailImages[0] : null,
        r2_gallery_urls: galleryImages,
        drive_media_folder_url: null,
        drive_video_url: videoUrl || null,
        storage_location: storageLocation.trim() || null,
      };

      if (isSplitByWeight) {
        for (let i = 0; i < bulkResolved.rows.length; i++) {
          const row = bulkResolved.rows[i];
          const pieceSku = row.sku.trim().toUpperCase();
          const pieceWeight = row.weight ? parseFloat(row.weight) : null;
          const pieceCost =
            isFreebie && costZeroFromLot && lotId ? 0 : parseFloat(row.costPrice) || 0;
          const pieceSelling = isFreebie ? 0 : parseFloat(row.sellingPrice) || 0;
          const pieceMin = isFreebie ? 0 : row.minPrice ? parseFloat(row.minPrice) : null;

          await createProduct({
            ...basePayload,
            sku: pieceSku,
            item_type: 'UNIQUE',
            weight_grams: pieceWeight,
            dimensions: row.dimensions.trim() || null,
            cost_price: pieceCost,
            selling_price: pieceSelling,
            min_price: pieceMin,
            qty_on_hand: 1,
          });
        }
        alert(
          `บันทึก${isFreebie ? 'ของแถม' : 'สินค้า'} ${bulkCount} ชิ้น (${bulkSkus[0]} – ${bulkSkus[bulkCount - 1]}) เข้าสต็อกสำเร็จ!`
        );
      } else {
        await createProduct({
          ...basePayload,
          sku: sku.trim(),
          item_type: itemType,
          weight_grams: weightGrams ? parseFloat(weightGrams) : null,
          qty_on_hand: itemType === 'UNIQUE' ? 1 : Math.max(1, qtyOnHand),
        });
        alert(`บันทึก${isFreebie ? 'ของแถม' : 'สินค้า'} ${sku} เข้าสต็อกสำเร็จ! พร้อมพิมพ์บาร์โค้ดได้ทันที`);
      }

      try {
        localStorage.removeItem(LS_NEW_PRODUCT_DRAFT);
      } catch {
        // ignore
      }
      router.push(isFreebie && freebieKind === 'ACCESSORY' ? '/freebies' : '/products');
    } catch (err: any) {
      console.error(err);
      alert('บันทึกล้มเหลว: ' + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-16 bg-[#fafafa] md:pl-64 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-0">
      <Navbar />

      <main className="max-w-5xl w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-5 flex-1">
        {/* Header with back button */}
        <div className="flex items-center justify-between gap-3 pb-5 border-b border-zinc-200">
          <div className="flex items-center gap-3">
            <Link
              href="/products"
              className="p-2 rounded-xl bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-900 transition-colors"
              aria-label="กลับไปหน้าคลังหิน"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900">
                รับหินเข้าสต็อก
              </h1>
              <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
                ผูกล็อตนำเข้า สร้าง SKU อัตโนมัติ และแนบรูป/คลิป
              </p>
            </div>
          </div>

          {hasSavedDraft && !duplicateBanner && (
            <button
              type="button"
              onClick={handleClearNewProductDraft}
              className="px-3 py-1.5 rounded-xl bg-white hover:bg-rose-50 text-zinc-500 hover:text-rose-600 border border-zinc-200 text-xs font-semibold cursor-pointer transition-colors shrink-0"
            >
              ล้างฟอร์มที่ค้างไว้
            </button>
          )}
        </div>

        {/* Duplicate Banner */}
        {duplicateBanner && (
          <div className="p-4 bg-gradient-to-r from-purple-50 via-indigo-50 to-amber-50 border-2 border-purple-300 rounded-2xl flex items-center justify-between gap-3 shadow-sm animate-in fade-in slide-in-from-top-2">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-purple-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md">
                <Copy className="w-5 h-5" />
              </div>
              <div>
                <div className="text-xs font-bold text-purple-950 flex flex-wrap items-center gap-2">
                  <span>คัดลอกข้อมูลมาจาก {duplicateBanner.fromSku} ({duplicateBanner.fromName})</span>
                  <span className="text-[10px] bg-purple-600 text-white font-mono font-black px-2 py-0.5 rounded-full shadow-2xs">
                    เจนรหัสใหม่: {duplicateBanner.newSku}
                  </span>
                </div>
                <p className="text-[11px] text-purple-700 mt-0.5">
                  ระบบกรอก ล็อต, ทรงหิน, ชนิดหิน, ชื่อ, และที่เก็บ ให้เรียบร้อยแล้ว — เพียงแค่ถ่ายรูปใหม่ และตรวจสอบน้ำหนัก/ราคา
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setDuplicateBanner(null)}
              className="p-1 rounded-lg text-purple-400 hover:text-purple-700 hover:bg-purple-100 transition shrink-0"
              title="ปิดการแจ้งเตือน"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Mode Switcher: Quick Photo Draft vs Full Form */}
        {!duplicateBanner && (
          <div className="grid grid-cols-2 gap-2 p-1 bg-white border border-zinc-200 rounded-2xl">
            <button
              type="button"
              onClick={() => setEntryMode('QUICK_PHOTO')}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-medium transition flex items-center justify-center gap-2 ${
                entryMode === 'QUICK_PHOTO'
                  ? 'bg-zinc-900 text-white'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50'
              }`}
            >
              <Camera className="w-4 h-4" />
              <span>ถ่ายรูปลงก่อน (รอลงข้อมูล)</span>
            </button>
            <button
              type="button"
              onClick={() => setEntryMode('FULL')}
              className={`py-2.5 px-3 rounded-xl text-xs sm:text-sm font-medium transition flex items-center justify-center gap-2 ${
                entryMode === 'FULL'
                  ? 'bg-zinc-900 text-white'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>กรอกข้อมูลครบเลย</span>
            </button>
          </div>
        )}

        {entryMode === 'QUICK_PHOTO' ? (
          <form
            onSubmit={handleQuickSave}
            className="bg-white p-5 sm:p-8 rounded-2xl border border-zinc-200 space-y-6"
          >
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-zinc-900">
                1. ถ่ายรูปหรือเลือกรูปหิน (ลงได้ทีละหลายก้อน)
              </h3>
              <p className="text-xs text-zinc-500">
                ระบบจะเก็บเป็นสถานะ &quot;กำลังเตรียมของ / รอลงข้อมูล (PREP)&quot; เพื่อไปใส่ชื่อ น้ำหนัก ราคาทีหลังในคลังหิน
              </p>
            </div>

            {/* Optional quick defaults for the whole batch */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded-xl bg-zinc-50 border border-zinc-200">
              <div>
                <label className="text-xs font-medium text-zinc-600 block mb-1">
                  ล็อตนำเข้า (ถ้ามี)
                </label>
                <select
                  value={quickLotId}
                  onChange={(e) => setQuickLotId(e.target.value)}
                  className="w-full h-10 px-3 text-xs sm:text-sm bg-white border border-zinc-200 rounded-xl outline-none focus:border-zinc-900"
                >
                  <option value="">ยังไม่ระบุล็อต</option>
                  {lots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.lot_code} (฿{l.total_cost.toLocaleString()})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 block mb-1">
                  ชนิดหินเริ่มต้น (ไม่บังคับ)
                </label>
                <select
                  value={quickStoneType}
                  onChange={(e) => setQuickStoneType(e.target.value)}
                  className="w-full h-10 px-3 text-xs sm:text-sm bg-white border border-zinc-200 rounded-xl outline-none focus:border-zinc-900"
                >
                  <option value="">คละชนิด / ใส่ทีหลัง</option>
                  {groupStoneTypes(stones).map((g) => (
                    <optgroup key={g.group} label={g.label}>
                      {g.items.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-medium text-zinc-600 block mb-1">
                  รูปทรงเริ่มต้น (ไม่บังคับ)
                </label>
                <select
                  value={quickShape}
                  onChange={(e) => setQuickShape(e.target.value)}
                  className="w-full h-10 px-3 text-xs sm:text-sm bg-white border border-zinc-200 rounded-xl outline-none focus:border-zinc-900"
                >
                  <option value="">ไม่ระบุ / ใส่ทีหลัง</option>
                  {shapes.map((sh) => (
                    <option key={sh.id} value={sh.id}>
                      {sh.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Batch Multi-Photo Uploader */}
            <ImageUploader
              images={quickPhotos}
              onChange={setQuickPhotos}
              maxFiles={20}
              folder="products"
              sku="DRAFT"
              label="ถ่ายรูปหินด้วยกล้อง หรือเลือกรูปหลายก้อนพร้อมกัน (สูงสุด 20 รูป)"
            />

            {/* Draft Preview List */}
            {quickPhotos.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-zinc-100">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-800">
                    รายการที่จะสร้างอัตโนมัติ ({quickPhotos.length} ชิ้น)
                  </span>
                  <span className="text-[11px] text-zinc-400">
                    พิมพ์ชื่อย่อหรือโน้ตกันลืมได้ (ไม่บังคับ)
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                  {quickPhotos.map((url, idx) => (
                    <div
                      key={url + idx}
                      className="rounded-xl border border-zinc-200 bg-zinc-50/70 overflow-hidden flex flex-col"
                    >
                      <div className="relative aspect-square bg-zinc-100">
                        <img
                          src={url}
                          alt={`Draft ${idx + 1}`}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-zinc-900/80 text-white font-mono text-[10px]">
                          {draftSkusPreview[idx]}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setQuickPhotos((prev) => prev.filter((_, i) => i !== idx));
                          }}
                          className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-white/90 text-zinc-700 hover:text-rose-600 flex items-center justify-center border border-zinc-200"
                          title="ลบรูปนี้"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="p-2">
                        <input
                          type="text"
                          value={quickNames[idx] || ''}
                          onChange={(e) =>
                            setQuickNames((prev) => ({ ...prev, [idx]: e.target.value }))
                          }
                          placeholder={`โน้ต/ชื่อก้อน #${idx + 1}`}
                          className="w-full px-2 py-1 text-[11px] bg-white border border-zinc-200 rounded-lg outline-none focus:border-zinc-900"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-4 border-t border-zinc-100">
              <Link
                href="/products"
                className="px-5 py-2.5 rounded-xl border border-zinc-200 text-zinc-700 text-xs sm:text-sm font-medium hover:bg-zinc-50 transition flex items-center justify-center"
              >
                ยกเลิก
              </Link>
              <button
                type="submit"
                disabled={isSavingQuick || quickPhotos.length === 0}
                className="px-6 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs sm:text-sm font-medium transition disabled:opacity-40 flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isSavingQuick
                    ? quickProgress || 'กำลังบันทึก...'
                    : `บันทึกรอลงข้อมูล (${quickPhotos.length} ชิ้น)`}
                </span>
              </button>
            </div>
          </form>
        ) : (
        /* Main Intake Form */
        <form
          onSubmit={handleSubmit}
          className="bg-white p-4 sm:p-8 rounded-3xl border border-slate-200/80 shadow-md space-y-6"
        >
          {/* PRODUCT MODE SELECTOR: Standard Sale vs Freebie Gift */}
          <div className="space-y-1.5">
            <span className="text-xs font-black uppercase tracking-wider text-slate-500 block">
              เลือกรูปแบบสินค้าที่ต้องการลงสต็อก:
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => handleModeChange(false)}
                className={`p-4 rounded-3xl border-2 text-left transition-all flex items-start gap-3.5 shadow-sm cursor-pointer ${
                  !isFreebie
                    ? 'bg-gradient-to-br from-purple-50 via-white to-indigo-50/50 border-purple-500 ring-4 ring-purple-500/15 shadow-md'
                    : 'bg-slate-50 border-slate-200 hover:border-purple-200 opacity-70 hover:opacity-100'
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
                    !isFreebie ? 'bg-purple-600 text-white' : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  <Gem className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className={`text-sm font-black ${!isFreebie ? 'text-purple-950' : 'text-slate-700'}`}>
                      💎 สินค้าปกติสำหรับจำหน่าย
                    </span>
                    {!isFreebie && (
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-purple-600 text-white shadow-2xs">
                        เลือกอยู่ ✓
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    หินตั้งราคาขายปกติ คำนวณต้นทุน กำไร และส่วนลด
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleModeChange(true)}
                className={`p-4 rounded-3xl border-2 text-left transition-all flex items-start gap-3.5 shadow-sm cursor-pointer ${
                  isFreebie
                    ? 'bg-gradient-to-br from-emerald-50 via-white to-teal-50/50 border-emerald-500 ring-4 ring-emerald-500/15 shadow-md'
                    : 'bg-slate-50 border-slate-200 hover:border-emerald-200 opacity-70 hover:opacity-100'
                }`}
              >
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 shadow-sm ${
                    isFreebie ? 'bg-emerald-600 text-white' : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  <Gift className="w-5 h-5" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <span className={`text-sm font-black ${isFreebie ? 'text-emerald-950' : 'text-slate-700'}`}>
                      🎁 ลงเป็นของแถม
                    </span>
                    {isFreebie ? (
                      <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white shadow-2xs">
                        เลือกอยู่ ✓
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                        ราคา ฿0
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    หินแถมในล็อต, ถุงผ้า, ฐานไม้, เสจ • พิมพ์บาร์โค้ด FREE GIFT
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* FREEBIE CONFIGURATION BANNER (When isFreebie is true) */}
          {isFreebie && (
            <div className="p-4 sm:p-5 bg-gradient-to-r from-emerald-50 via-teal-50 to-emerald-50 border-2 border-emerald-300 rounded-3xl space-y-3.5 shadow-xs animate-in fade-in slide-in-from-top-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-emerald-950 flex items-center gap-1.5 uppercase tracking-wider">
                  <Gift className="w-4 h-4 text-emerald-600" />
                  ประเภทของแถม
                </span>
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-600 text-white shadow-2xs">
                  ราคาขาย ฿0 • พิมพ์บาร์โค้ด FREE GIFT
                </span>
              </div>

              {/* Freebie Kind Selector: Crystal vs Accessory */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => handleFreebieKindChange('CRYSTAL')}
                  className={`p-3 rounded-2xl border text-left transition flex items-center gap-3 ${
                    freebieKind === 'CRYSTAL'
                      ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/30 shadow-xs text-emerald-950 font-bold'
                      : 'bg-white/60 border-emerald-200 text-emerald-800 hover:bg-white'
                  }`}
                >
                  <Gem className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div>
                    <div className="text-xs sm:text-sm font-bold">1. หินของแถม</div>
                    <div className="text-[11px] text-slate-500 font-normal">หินกลิ้ง/เกรดรอง คัดจากล็อต หรือซื้อแยก</div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => handleFreebieKindChange('ACCESSORY')}
                  className={`p-3 rounded-2xl border text-left transition flex items-center gap-3 ${
                    freebieKind === 'ACCESSORY'
                      ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/30 shadow-xs text-emerald-950 font-bold'
                      : 'bg-white/60 border-emerald-200 text-emerald-800 hover:bg-white'
                  }`}
                >
                  <Package className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div>
                    <div className="text-xs sm:text-sm font-bold">2. ของแถมทั่วไป / บรรจุภัณฑ์</div>
                    <div className="text-[11px] text-slate-500 font-normal">ถุงผ้ากำมะหยี่, ฐานไม้, เสจ, สติกเกอร์</div>
                  </div>
                </button>
              </div>

              {/* Quick Presets for Accessory */}
              {freebieKind === 'ACCESSORY' && (
                <div className="space-y-2 pt-1 border-t border-emerald-200/60">
                  <span className="text-[11px] font-semibold text-emerald-900 block">
                    เลือกเทมเพลตของแถมสำเร็จรูป (กดแล้วกรอกชื่อและ SKU บาร์โค้ดให้อัตโนมัติ):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(ACCESSORY_PRESETS).map(([k, p]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => applyAccessoryPreset(k)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-2xs ${
                          accessoryPreset === k
                            ? 'bg-emerald-700 text-white ring-2 ring-emerald-400'
                            : 'bg-white text-emerald-900 border border-emerald-200 hover:bg-emerald-100'
                        }`}
                      >
                        <span>{p.icon}</span>
                        <span>{p.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 1: LOT REFERENCE & SKU GENERATION */}
          <div className="p-4 sm:p-5 bg-gradient-to-r from-purple-50/80 via-white to-indigo-50/80 border border-purple-200 rounded-3xl space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-purple-900 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-purple-600" />
                1. อ้างอิงล็อตสินค้า & รหัส SKU
              </span>
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">
                Auto Generated
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              {/* Select lot_id with reference cost */}
              <div>
                <div className="h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    ล็อตนำเข้า (Lot ID)
                  </label>
                  {selectedLot && (
                    <span className="text-[10px] text-purple-700 font-bold bg-purple-100 px-1.5 py-0.5 rounded">
                      ฿{selectedLot.total_cost.toLocaleString()}
                    </span>
                  )}
                </div>
                <select
                  value={lotId}
                  onChange={(e) => setLotId(e.target.value)}
                  className="w-full h-11 px-3.5 text-base sm:text-sm bg-white border border-purple-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-medium transition"
                >
                  <option value="">-- ไม่ระบุล็อต (หินรับเข้าเดี่ยว) --</option>
                  {lots.map((lot) => (
                    <option key={lot.id} value={lot.id}>
                      {lot.lot_code} (ทุนรวม: ฿{lot.total_cost.toLocaleString()})
                    </option>
                  ))}
                </select>

                {/* Freebie Option from Lot: Cost 0 THB vs Apportioned */}
                {isFreebie && selectedLot && (
                  <div className="mt-2 p-2.5 bg-emerald-50 border border-emerald-300 rounded-xl flex items-center justify-between text-xs shadow-2xs">
                    <label className="flex items-center gap-2 cursor-pointer font-bold text-emerald-950">
                      <input
                        type="checkbox"
                        checked={costZeroFromLot}
                        onChange={(e) => {
                          setCostZeroFromLot(e.target.checked);
                          if (e.target.checked) setCostPrice('0');
                        }}
                        className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                      />
                      <span>คิดต้นทุน ฿0 (หินหลักแบกทุนแล้ว)</span>
                    </label>
                    <span className="text-[10px] text-emerald-700">✓ ตัดยอด นน. ในล็อต</span>
                  </div>
                )}

                {/* Real-time Lot Progress Card */}
                {selectedLot && (
                  <div className="mt-2.5 p-3 bg-gradient-to-br from-purple-50 to-indigo-50/60 border border-purple-200 rounded-xl space-y-2 text-xs shadow-sm">
                    <div className="flex items-center justify-between font-bold text-purple-900">
                      <span className="flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                        ความคืบหน้าการลงหินล็อต {selectedLot.lot_code}
                      </span>
                      <Link
                        href={`/products?lot=${selectedLot.id}`}
                        target="_blank"
                        className="text-[11px] text-purple-700 hover:text-purple-900 underline font-semibold flex items-center gap-0.5"
                      >
                        ดูรายการในล็อต ({lotProductCount} ชิ้น) ↗
                      </Link>
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-1 text-[11px]">
                      <div className="bg-white p-2 rounded-lg border border-purple-100 shadow-xs">
                        <span className="text-slate-500 block text-[10px]">ลงแล้วในระบบ</span>
                        <span className="font-bold text-purple-800 text-sm">{lotProductCount}</span>
                        <span className="text-slate-400 text-[10px]"> ชิ้น</span>
                      </div>

                      <div className="bg-white p-2 rounded-lg border border-purple-100 shadow-xs">
                        <span className="text-slate-500 block text-[10px]">น้ำหนักที่ลงแล้ว</span>
                        <span className="font-bold text-indigo-800 text-sm">
                          {lotTotalWeight.toLocaleString()}
                        </span>
                        <span className="text-slate-400 text-[10px]">
                          {selectedLot.total_weight_grams ? ` / ${selectedLot.total_weight_grams.toLocaleString()}g` : ' g'}
                        </span>
                        {selectedLot.total_weight_grams && (
                          <span className={`block text-[9px] font-medium mt-0.5 ${
                            selectedLot.total_weight_grams > lotTotalWeight ? 'text-amber-600' : 'text-emerald-600'
                          }`}>
                            {selectedLot.total_weight_grams > lotTotalWeight
                              ? `ขาดอีก ${(selectedLot.total_weight_grams - lotTotalWeight).toLocaleString()}g`
                              : '✓ ครบน้ำหนักล็อตแล้ว'}
                          </span>
                        )}
                      </div>

                      <div className="bg-white p-2 rounded-lg border border-purple-100 shadow-xs">
                        <span className="text-slate-500 block text-[10px]">ทุนที่กระจายแล้ว</span>
                        <span className="font-bold text-emerald-700 text-sm">
                          ฿{lotAllocatedCost.toLocaleString()}
                        </span>
                        <span className="text-slate-400 text-[10px]">
                          {selectedLot.total_cost ? ` / ฿${selectedLot.total_cost.toLocaleString()}` : ''}
                        </span>
                        {selectedLot.total_cost > 0 && (
                          <span className={`block text-[9px] font-medium mt-0.5 ${
                            selectedLot.total_cost > lotAllocatedCost ? 'text-slate-500' : 'text-emerald-600'
                          }`}>
                            {selectedLot.total_cost > lotAllocatedCost
                              ? `เหลือทุน ฿${(selectedLot.total_cost - lotAllocatedCost).toLocaleString()}`
                              : '✓ ทุนครบแล้ว'}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Stone Shape dropdown (triggers smart SKU) */}
              <div>
                <div className="h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    รูปทรง (Shape) *
                  </label>
                  <Link
                    href="/settings"
                    target="_blank"
                    className="text-[10px] text-purple-600 hover:text-purple-800 font-bold hover:underline inline-flex items-center gap-1"
                    title="ไปที่หน้าตั้งค่าเพื่อเพิ่มหรือแก้ไขรูปทรง"
                  >
                    ⚙️ จัดการทรง
                  </Link>
                </div>
                <select
                  value={stoneShape}
                  onChange={(e) => handleStoneShapeChange(e.target.value)}
                  className="w-full h-11 px-3.5 text-base sm:text-sm bg-white border border-purple-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-semibold text-purple-900 transition"
                >
                  {shapes.map((sh) => (
                    <option key={sh.id} value={sh.id}>
                      {sh.label} [{sh.code}]
                    </option>
                  ))}
                </select>
              </div>

              {/* Stone Type dropdown (triggers smart SKU) */}
              <div>
                <div className="h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    ชนิดหิน (Stone Type) *
                  </label>
                  <Link
                    href="/settings"
                    target="_blank"
                    className="text-[10px] text-purple-600 hover:text-purple-800 font-bold hover:underline inline-flex items-center gap-1"
                    title="ไปที่หน้าตั้งค่าเพื่อเพิ่มหรือแก้ไขชนิดหิน"
                  >
                    ⚙️ จัดการหิน
                  </Link>
                </div>
                <StoneTypeCombobox
                  value={stoneType}
                  onChange={(val) => handleStoneTypeChange(val)}
                  stones={stones}
                  onAddNewStone={handleAddNewStone}
                />
              </div>
            </div>

            {/* SKU and Stone Name */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-1">
              <div>
                <div className="h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    รหัสสินค้า (SKU) *
                  </label>
                  {isDuplicateSku && (
                    <button
                      type="button"
                      onClick={() =>
                        setSku(
                          isFreebie
                            ? generateGiftSku(existingSkus, {
                                isStone: freebieKind === 'CRYSTAL',
                                stoneType,
                                shapeId: stoneShape,
                                categoryCode: accessoryPreset,
                                customShapes: shapes,
                                customStones: stones,
                              })
                            : generateSmartSku(
                                stoneType,
                                existingSkus,
                                stoneShape,
                                shapes,
                                stones
                              )
                        )
                      }
                      className="text-[10px] font-bold text-rose-700 bg-rose-100 hover:bg-rose-200 px-1.5 py-0.5 rounded border border-rose-300 transition"
                    >
                      ✨ เจนรหัสใหม่ไม่ซ้ำ
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value.toUpperCase())}
                  className={`w-full h-11 px-3.5 text-base sm:text-sm bg-white rounded-xl outline-none font-mono font-black transition ${
                    isDuplicateSku
                      ? 'border-2 border-rose-500 text-rose-900 focus:ring-2 focus:ring-rose-500 bg-rose-50/40'
                      : 'border border-purple-300 text-purple-900 focus:ring-2 focus:ring-purple-500'
                  }`}
                />
                {isDuplicateSku && (
                  <p className="text-[11px] font-bold text-rose-600 mt-1">
                    ⚠️ รหัส SKU นี้ซ้ำกับสินค้าที่มีในคลังแล้ว
                  </p>
                )}
              </div>

              <div className="sm:col-span-2">
                <div className="h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    ชื่อสินค้า / ผลึกหิน (Product Name) *
                  </label>
                  {nameEditedManually && !(isFreebie && freebieKind === 'ACCESSORY') && (
                    <button
                      type="button"
                      onClick={() => {
                        setName(buildAutoProductName(stoneType, stoneShape, isFreebie));
                        setNameEditedManually(false);
                      }}
                      className="text-[10px] font-semibold text-purple-600 hover:text-purple-800 hover:underline transition"
                    >
                      🔄 ตั้งชื่ออัตโนมัติ
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  required
                  placeholder="เช่น Uruguay Amethyst Deep Purple Cluster"
                  value={name}
                  onChange={(e) => {
                    const val = e.target.value;
                    setName(val);
                    setNameEditedManually(val.trim().length > 0);
                  }}
                  className="w-full h-11 px-3.5 text-base sm:text-sm placeholder:text-sm bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-semibold transition"
                />
              </div>
            </div>
          </div>

          {/* SECTION 2: PHYSICAL SPECS & TYPE */}
          <div className="space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600 block">
              2. คุณลักษณะและขนาดทางกายภาพ
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <div className="h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    ประเภทการขาย *
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-1.5 h-11 p-1 bg-slate-100 rounded-xl border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setItemType('UNIQUE')}
                    className={`h-full rounded-lg text-xs font-bold transition flex items-center justify-center ${
                      itemType === 'UNIQUE'
                        ? 'bg-purple-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ชิ้นเดี่ยว
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setItemType('BULK');
                      if (qtyOnHand < 2) {
                        setQtyOnHand(2);
                      }
                    }}
                    className={`h-full rounded-lg text-xs font-bold transition flex items-center justify-center ${
                      itemType === 'BULK'
                        ? 'bg-purple-600 text-white shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    หลายชิ้น (สต็อกรวม)
                  </button>
                </div>
              </div>

              {itemType === 'UNIQUE' || bulkWeightMode === 'EQUAL' ? (
                <div>
                  <div className="h-6 flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                      <Scale className="w-3.5 h-3.5 text-slate-500" />
                      {itemType === 'BULK' ? 'น้ำหนัก (กรัม / ชิ้น)' : 'น้ำหนัก (Weight)'}
                    </label>
                    {!weightGrams && (
                      <span className="text-[10px] text-amber-700 font-bold bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300">
                        ยังไม่ระบุ
                      </span>
                    )}
                  </div>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="เช่น 485.5 g"
                    value={weightGrams}
                    onChange={(e) => setWeightGrams(e.target.value)}
                    className={`w-full h-11 px-3.5 text-base sm:text-sm placeholder:text-sm rounded-xl focus:bg-white focus:ring-2 outline-none transition ${
                      !weightGrams
                        ? 'bg-amber-50/50 border-2 border-amber-300 focus:ring-amber-400'
                        : 'bg-slate-50 border border-slate-300 focus:ring-purple-500'
                    }`}
                  />
                </div>
              ) : (
                <div>
                  <div className="h-6 flex items-center justify-between mb-1">
                    <label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                      <Scale className="w-3.5 h-3.5 text-purple-600" />
                      จำนวนชิ้นที่แยกน้ำหนัก
                    </label>
                    <span className="text-[10px] font-bold text-purple-700 bg-purple-100 px-1.5 py-0.5 rounded">
                      รวม {bulkTotalWeight.toLocaleString()} g
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 h-11">
                    <button
                      type="button"
                      onClick={() => setQtyOnHand((q) => Math.max(2, q - 1))}
                      className="h-full px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 transition"
                    >
                      −
                    </button>
                    <input
                      type="number"
                      min="2"
                      value={bulkCount}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setQtyOnHand(isNaN(val) ? 2 : Math.max(2, val));
                      }}
                      className="w-full h-full px-3 text-center text-base sm:text-sm bg-white border border-purple-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-bold text-purple-900"
                    />
                    <button
                      type="button"
                      onClick={() => setQtyOnHand((q) => Math.max(2, q) + 1)}
                      className="h-full px-3 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 font-bold text-slate-700 transition"
                    >
                      +
                    </button>
                  </div>
                </div>
              )}

              {!isSplitByWeight && (
                <div>
                  <DimensionInputs
                    value={dimensions}
                    onChange={setDimensions}
                    stoneShape={stoneShape}
                  />
                </div>
              )}
            </div>

            {/* BULK weight uniformity selector & per-piece specs */}
            {itemType === 'BULK' && (
              <div className="p-4 bg-purple-50/70 border border-purple-200 rounded-2xl space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-purple-950 flex items-center gap-1.5">
                      <Scale className="w-4 h-4 text-purple-600" />
                      น้ำหนัก / ไซส์ / ราคา แต่ละชิ้นเท่ากันหรือไม่?
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">
                      ถ้าไม่เท่ากัน ระบบจะสร้างรหัส SKU แยกให้และกรอก น้ำหนัก ไซส์ ราคา แยกเป็นรายชิ้น ({bulkCount} ชิ้น)
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {bulkWeightMode === 'EQUAL' && (
                      <div className="flex items-center gap-1 bg-white border border-slate-300 rounded-xl px-2 h-9">
                        <span className="text-[11px] text-slate-500">จำนวน:</span>
                        <input
                          type="number"
                          min="2"
                          value={Math.max(2, qtyOnHand)}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            setQtyOnHand(isNaN(val) ? 2 : Math.max(2, val));
                          }}
                          className="w-12 text-center text-xs font-bold text-slate-900 outline-none"
                        />
                        <span className="text-[11px] text-slate-500">ชิ้น</span>
                      </div>
                    )}
                    <div className="grid grid-cols-2 gap-1 p-1 bg-white rounded-xl border border-purple-200">
                      <button
                        type="button"
                        onClick={() => setBulkWeightMode('EQUAL')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                          bulkWeightMode === 'EQUAL'
                            ? 'bg-purple-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        เท่ากันทุกชิ้น
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setBulkWeightMode('DIFFERENT');
                          if (qtyOnHand < 2) setQtyOnHand(2);
                          setBulkPieces((prev) => ({
                            ...prev,
                            0: {
                              weight: prev[0]?.weight ?? weightGrams,
                              dimensions: prev[0]?.dimensions ?? dimensions,
                              costPrice: prev[0]?.costPrice ?? costPrice,
                              sellingPrice: prev[0]?.sellingPrice ?? sellingPrice,
                              minPrice: prev[0]?.minPrice ?? minPrice,
                              ...(prev[0]?.sku !== undefined ? { sku: prev[0].sku } : {}),
                            },
                          }));
                        }}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                          bulkWeightMode === 'DIFFERENT'
                            ? 'bg-purple-600 text-white shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        ไม่เท่ากัน (แยกชิ้น)
                      </button>
                    </div>
                  </div>
                </div>

                {bulkWeightMode === 'DIFFERENT' && (
                  <BulkPieceRows
                    rows={bulkResolved.rows}
                    stoneShape={stoneShape}
                    isFreebie={isFreebie}
                    totalWeight={bulkTotalWeight}
                    totalCost={bulkResolved.totalCost}
                    totalSelling={bulkResolved.totalSelling}
                    hasInvalidOrDupSku={bulkHasInvalidOrDupSku}
                    onChangePiece={(idx, patch) =>
                      setBulkPieces((prev) => ({
                        ...prev,
                        [idx]: { ...(prev[idx] || {}), ...patch },
                      }))
                    }
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <div className="h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    เกรดและแหล่งที่มา (Grade & Origin)
                  </label>
                  <span className="text-[10px] text-slate-400 font-normal">
                    (เว้นว่างไว้ได้)
                  </span>
                </div>
                <input
                  type="text"
                  placeholder="เช่น 5A, Top Gem, บราซิล (ไม่บังคับ)"
                  value={gradeOrigin}
                  onChange={(e) => setGradeOrigin(e.target.value)}
                  className="w-full h-11 px-3.5 text-base sm:text-sm placeholder:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                />
              </div>

              <div>
                <div className="h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-purple-600" />
                    ตำแหน่งที่เก็บ (แยกตามรูปทรง Shape)
                  </label>
                  <span className="text-[10px] text-purple-700 font-bold bg-purple-100 px-1.5 py-0.5 rounded-md">
                    {storageLocation || stoneShape}
                  </span>
                </div>
                <div className="relative">
                  <input
                    type="text"
                    list="storage-locations-list"
                    placeholder="เช่น Sphere, Cabochon, Tower"
                    value={storageLocation}
                    onChange={(e) => setStorageLocation(e.target.value)}
                    className="w-full h-11 px-3.5 text-base sm:text-sm placeholder:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none font-semibold text-slate-900"
                  />
                  <datalist id="storage-locations-list">
                    {shapes.map((sh) => (
                      <option key={sh.id} value={sh.id}>
                        {sh.label}
                      </option>
                    ))}
                  </datalist>
                </div>
                {/* Quick shape buttons to change storage location instantly */}
                <div className="flex flex-wrap gap-1 mt-2">
                  {shapes.map((sh) => (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => setStorageLocation(sh.id)}
                      className={`text-[11px] px-2 py-0.5 rounded-lg border transition ${
                        storageLocation === sh.id
                          ? 'bg-purple-600 text-white border-purple-600 font-bold shadow-xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-purple-50 hover:text-purple-700 hover:border-purple-200'
                      }`}
                    >
                      {sh.id}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 3: PRICING & QUANTITY */}
          <div className="p-4 sm:p-5 bg-slate-50 border border-slate-200 rounded-3xl space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <DollarSign className="w-4 h-4 text-purple-600" />
              3. ราคาต้นทุน ราคาขาย และจำนวนสินค้า
            </span>

            {isSplitByWeight ? (
              <div className="p-4 bg-white border border-purple-200 rounded-2xl flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-purple-950">
                    แยกกรอก น้ำหนัก • ไซส์ • ราคา รายชิ้นไว้ในหัวข้อที่ 2 แล้ว
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    สร้างทั้งหมด {bulkCount} รหัส ({bulkSkus[0]} – {bulkSkus[bulkCount - 1]}) • นน.รวม{' '}
                    {bulkTotalWeight.toLocaleString()} g
                  </div>
                </div>
                <div className="flex items-center gap-3 font-bold">
                  <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800">
                    ทุนรวม ฿{bulkResolved.totalCost.toLocaleString()}
                  </span>
                  {!isFreebie && (
                    <span className="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-900">
                      ขายรวม ฿{bulkResolved.totalSelling.toLocaleString()}
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-3.5">
              <div>
                <div className="min-h-6 flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    ราคาทุน (฿)
                  </label>
                  {costPrice.trim() === '' ? (
                    <span className="text-[10px] text-amber-700 font-bold bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300 whitespace-nowrap shrink-0">
                      ยังไม่ระบุ
                    </span>
                  ) : parseFloat(costPrice) === 0 ? (
                    <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 whitespace-nowrap shrink-0">
                      ได้ฟรี (฿0)
                    </span>
                  ) : null}
                </div>
                <input
                  type="number"
                  step="any"
                  min="0"
                  placeholder="0 (ถ้าได้ฟรีใส่ 0)"
                  value={costPrice}
                  onChange={(e) => setCostPrice(e.target.value)}
                  className={`w-full h-11 px-3 sm:px-3.5 text-base sm:text-sm placeholder:text-xs rounded-xl focus:ring-2 outline-none font-bold transition ${
                    costPrice.trim() === ''
                      ? 'bg-amber-50/50 border-2 border-amber-300 text-slate-800 focus:ring-amber-400'
                      : 'bg-white border border-slate-300 text-slate-800 focus:ring-purple-500'
                  }`}
                />
              </div>

              <div>
                <div className="min-h-6 flex flex-wrap items-center justify-between gap-1 mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    {isFreebie ? 'ราคาขาย (ของแถม)' : 'ราคาขาย (฿)'}
                  </label>
                  {isFreebie ? (
                    <span className="text-[10px] text-emerald-800 font-bold bg-emerald-100 px-1.5 py-0.5 rounded border border-emerald-300 whitespace-nowrap shrink-0">
                      🎁 FREE GIFT
                    </span>
                  ) : !sellingPrice || parseFloat(sellingPrice) <= 0 ? (
                    <span className="text-[10px] text-amber-800 font-bold bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300 whitespace-nowrap shrink-0">
                      🟡 รอตั้งราคา
                    </span>
                  ) : (
                    <span className="text-[10px] text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 whitespace-nowrap shrink-0">
                      ✓ ระบุแล้ว
                    </span>
                  )}
                </div>
                <input
                  type="number"
                  step="any"
                  disabled={isFreebie}
                  placeholder={isFreebie ? '0' : '0.00 (ใส่ทีหลังได้)'}
                  value={isFreebie ? '0' : sellingPrice}
                  onChange={(e) => setSellingPrice(e.target.value)}
                  className={`w-full h-11 px-3 sm:px-3.5 text-base sm:text-sm placeholder:text-xs rounded-xl focus:ring-2 outline-none font-bold transition ${
                    isFreebie
                      ? 'bg-emerald-50/70 border border-emerald-300 text-emerald-800 cursor-not-allowed'
                      : !sellingPrice || parseFloat(sellingPrice) <= 0
                      ? 'bg-amber-50 border-2 border-amber-400 text-amber-900 focus:ring-amber-400 placeholder:text-amber-500'
                      : 'bg-white border border-purple-400 text-purple-800 focus:ring-purple-500'
                  }`}
                />
              </div>

              <div>
                <div className="min-h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    ราคาต่ำสุด (฿)
                  </label>
                </div>
                <input
                  type="number"
                  step="any"
                  disabled={isFreebie}
                  placeholder="0.00"
                  value={isFreebie ? '0' : minPrice}
                  onChange={(e) => setMinPrice(e.target.value)}
                  className={`w-full h-11 px-3 sm:px-3.5 text-base sm:text-sm placeholder:text-sm rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-semibold ${
                    isFreebie
                      ? 'bg-slate-100 border border-slate-200 text-slate-400 cursor-not-allowed'
                      : 'bg-white border border-slate-300 text-amber-800'
                  }`}
                />
              </div>

              <div>
                <div className="min-h-6 flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">
                    จำนวนชิ้น (Qty)
                  </label>
                </div>
                <input
                  type="number"
                  min={itemType === 'BULK' ? 2 : 1}
                  disabled={itemType === 'UNIQUE'}
                  value={itemType === 'UNIQUE' ? 1 : Math.max(2, qtyOnHand)}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setQtyOnHand(isNaN(val) ? 2 : Math.max(2, val));
                  }}
                  className="w-full h-11 px-3 sm:px-3.5 text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-purple-500 outline-none font-bold disabled:bg-slate-100 disabled:text-slate-400"
                />
              </div>
            </div>

            {/* Profit summary badge */}
            <div className="flex items-center justify-between text-xs font-medium bg-white p-3 rounded-2xl border border-slate-200">
              <span className="text-slate-500">
                {isFreebie ? 'สถานะราคาและการลงบัญชี:' : 'กำไรต่อชิ้นคาดการณ์:'}
              </span>
              <div className="flex items-center gap-2">
                {isFreebie ? (
                  <span className="font-bold text-emerald-700 flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 px-3 py-1 rounded-xl">
                    <Gift className="w-4 h-4 text-emerald-600" />
                    ของแถมสำหรับแจกลูกค้า (฿0) • พิมพ์บาร์โค้ดแสดง "FREE GIFT" แปะได้ทันที
                  </span>
                ) : numSelling > 0 ? (
                  <>
                    <span className={`font-bold ${profit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                      ฿{profit.toLocaleString()}
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                      {marginPct}% Margin
                    </span>
                  </>
                ) : (
                  <span className="text-amber-700 font-bold bg-amber-50 px-2.5 py-0.5 rounded-lg border border-amber-300 text-xs">
                    🟡 รอตั้งราคาขาย (ยังไม่คำนวณกำไร)
                  </span>
                )}
              </div>
            </div>
              </>
            )}
          </div>

          {/* SECTION 4: MEDIA UPLOAD (DIRECT FROM DEVICE / CAMERA) */}
          <div className="space-y-4">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600 block">
              4. รูปภาพและวิดีโอ (เลือกไฟล์จากเครื่องหรือถ่ายจากกล้องโดยตรง)
            </span>

            {/* 4.1 Thumbnail Upload */}
            <div
              className={`p-4 rounded-2xl transition ${
                thumbnailImages.length === 0
                  ? 'border-2 border-dashed border-amber-300 bg-amber-50/40'
                  : 'border border-slate-200 bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-700">รูปหน้าปกหลัก</span>
                {thumbnailImages.length === 0 ? (
                  <span className="text-[10px] text-amber-800 font-bold bg-amber-100 px-2 py-0.5 rounded-full border border-amber-300">
                    🟡 ยังไม่มีรูปภาพ (ถ่ายรูปหรือเลือกจากเครื่องทีหลังได้)
                  </span>
                ) : (
                  <span className="text-[10px] text-emerald-700 font-bold bg-emerald-100 px-2 py-0.5 rounded-full border border-emerald-300">
                    ✓ ถ่าย/เลือกแล้ว
                  </span>
                )}
              </div>
              <ImageUploader
                images={thumbnailImages}
                onChange={setThumbnailImages}
                maxFiles={1}
                folder="products"
                sku={sku}
                label="รูปหน้าปกสินค้า (ถ่ายด้วยกล้อง หรือเลือกจากเครื่อง)"
              />
            </div>

            {/* 4.2 Additional Gallery Images */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <ImageUploader
                images={galleryImages}
                onChange={setGalleryImages}
                maxFiles={6}
                folder="products"
                sku={sku}
                label="รูปเพิ่มเติม / หลายมุมมอง (ถ่ายเพิ่มหรือเลือกจากเครื่องได้สูงสุด 6 รูป)"
              />
            </div>

            {/* 4.3 Direct Video Upload from Device */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2">
              <VideoUploader
                videoUrl={videoUrl}
                onChange={setVideoUrl}
                sku={sku}
                label="คลิปวิดีโอส่องประกายผลึก (ถ่ายวิดีโอสดหรือเลือกไฟล์คลิปจากเครื่อง)"
              />
            </div>
          </div>

          {/* Notice when saving without selling price */}
          {(!sellingPrice || parseFloat(sellingPrice) <= 0) && (
            <div className="p-3.5 bg-amber-50/90 border border-amber-300 rounded-2xl flex items-center gap-2.5 text-xs text-amber-900 shadow-sm animate-in fade-in">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
              <div>
                <span className="font-bold">โหมดบันทึกเตรียมของ (บันทึกโดยไม่ใส่ราคาขาย):</span>{' '}
                สินค้าจะถูกบันทึกเข้าสต็อกเป็น <span className="bg-amber-100 text-amber-800 font-bold px-2 py-0.5 rounded border border-amber-300">🟡 รอตั้งราคา</span> คุณสามารถเข้ามาแก้ไขและระบุราคาขายจริงในภายหลังได้ตลอดเวลา
              </div>
            </div>
          )}

          {/* Submit Actions */}
          <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-4 border-t border-slate-100">
            <Link
              href="/products"
              className="px-5 py-3 sm:py-2.5 min-h-[46px] rounded-2xl border border-slate-300 text-slate-700 text-sm font-semibold hover:bg-slate-50 transition flex items-center justify-center"
            >
              ยกเลิก
            </Link>
            <button
              type="submit"
              disabled={isSubmitting || (!isSplitByWeight && isDuplicateSku) || bulkHasInvalidOrDupSku}
              className="px-7 py-3.5 sm:py-2.5 min-h-[48px] rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white text-sm font-bold shadow-md shadow-purple-600/25 hover:from-purple-700 hover:to-indigo-700 active:scale-95 transition disabled:opacity-50 disabled:pointer-events-none flex items-center justify-center gap-2"
            >
              {isSubmitting ? (
                <>
                  <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  <span>กำลังบันทึกและสร้าง Movement...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {isSplitByWeight
                      ? `บันทึกรับหิน ${bulkCount} ชิ้น (${bulkSkus[0]} – ${bulkSkus[bulkCount - 1]})`
                      : 'บันทึกรับหินเข้าสต็อก'}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
        )}
      </main>
    </div>
  );
}
