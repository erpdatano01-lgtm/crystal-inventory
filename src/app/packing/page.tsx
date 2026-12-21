'use client';

import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import Navbar from '@/components/Navbar';
import ShippingLabelModal from '@/components/ShippingLabelModal';
import {
  ExtraItemsCardPicker,
  PackagingCardsPicker,
} from '@/components/packing/PackingExtraCards';
import {
  fetchProducts,
  isPackagingItem,
  isStoneFreebie,
  isNonStoneFreebie,
  isStandItem,
} from '@/lib/inventoryService';
import {
  BrowserBarcodeDetectorInstance,
  DetectedBarcodeHit,
  PackingScannerWindow,
  TrackedBarcodeOverlay,
  VideoRotationDeg,
  ZXingReaderInstance,
  detectBarcodeFrame,
  renderBarcodeArOverlay,
} from '@/lib/barcodeArRenderer';
import {
  DEFAULT_PACKING_ROOM,
  StreamLinkStatus,
  WebRtcQualityStats,
  startLiveVideoReceiver,
  startLiveVideoSender,
} from '@/lib/measureWebRtc';
import { Product, Order, PackingLog, PackedItemLogEntry } from '@/types';
import {
  AlertCircle,
  Barcode,
  Box,
  Camera,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Copy,
  Download,
  FlipHorizontal,
  Gem,
  Gift,
  Layers,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Monitor,
  Package,
  Play,
  QrCode,
  Radio,
  RotateCcw,
  RotateCw,
  ScanLine,
  Search,
  Settings2,
  Share2,
  ShieldCheck,
  Sliders,
  Smartphone,
  StickyNote,
  Trash2,
  Truck,
  Video,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from 'lucide-react';

interface PackagingDeductItem {
  productId: string;
  newQty: number;
}

const LS_PACKING_RECORDS = 'crystal_packing_records_v1';
const LS_ORDERS = 'crystal_orders_v2';
const LS_CAMERA_DEVICE_ID = 'crystal_packing_camera_id';
const LS_CAMERA_SOURCE_MODE = 'crystal_packing_camera_source_v1';
const LS_RECORD_BITRATE = 'crystal_packing_bitrate_v1';

// 1.8 Mbps keeps crystals & barcodes sharp in saved clips; 650 kbps saves R2 quota (~4.8 MB/min)
const BITRATE_SHARP = 1_800_000;
const BITRATE_SAVER = 650_000;
const PACKING_AUDIO_BITRATE = 64_000;

type CameraSourceMode = 'iphone_wired' | 'mac_local' | 'wifi_remote';

function isIphoneCameraDevice(label: string): boolean {
  return /iphone|continuity|desk view|ipad/i.test(label || '');
}

type PackingStep = 'STEP_1_SCAN_ORDER' | 'STEP_2_SCAN_ITEMS' | 'STEP_3_SEAL_BOX';

function formatTime(secs: number): string {
  const safe = Math.max(0, Math.floor(secs || 0));
  const m = Math.floor(safe / 60)
    .toString()
    .padStart(2, '0');
  const s = (safe % 60).toString().padStart(2, '0');
  return `${m}:${s}`;
}

function extractCodePayload(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes('order_no=')) {
    try {
      const u = new URL(trimmed);
      const param = u.searchParams.get('order_no');
      if (param) return param.trim();
    } catch {
      const match = trimmed.match(/order_no=([^&]+)/i);
      if (match && match[1]) return decodeURIComponent(match[1]).trim();
    }
  }
  return trimmed;
}

export default function PackingPage() {
  const router = useRouter();
  // Core Data
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  // Workflow State
  const [packingStep, setPackingStep] = useState<PackingStep>('STEP_1_SCAN_ORDER');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [selectedSku, setSelectedSku] = useState<string>('');
  const [trackingNo, setTrackingNo] = useState<string>('');
  const [shippingCostInput, setShippingCostInput] = useState<string>('');
  const [customerIg, setCustomerIg] = useState<string>('');
  const [packingNotes, setPackingNotes] = useState<string>('');
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [orderSearchQuery, setOrderSearchQuery] = useState<string>('');

  // Line-index + quantity-aware verification checklist
  const [checkedLineCounts, setCheckedLineCounts] = useState<Record<number, number>>({});
  const [lineVerifiedTimestamps, setLineVerifiedTimestamps] = useState<Record<number, number>>({});

  // Manual / USB Barcode Input
  const [manualScanCode, setManualScanCode] = useState<string>('');
  const [scanFeedback, setScanFeedback] = useState<{
    tone: 'success' | 'warning' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [labelModalOrder, setLabelModalOrder] = useState<Order | null>(null);
  const [isSavingTracking, setIsSavingTracking] = useState<boolean>(false);

  // Camera & AR Detection State
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('environment');
  const [isMicEnabled, setIsMicEnabled] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<'16-9' | '9-16'>('16-9');
  const [videoRotation, setVideoRotation] = useState<VideoRotationDeg>(0);
  const [mirrorX, setMirrorX] = useState<boolean>(false);
  const [isFullscreenStage, setIsFullscreenStage] = useState<boolean>(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('auto');
  const [autoScanEnabled, setAutoScanEnabled] = useState<boolean>(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [lastDetectedCode, setLastDetectedCode] = useState<string | null>(null);
  const [activeScanEngine, setActiveScanEngine] = useState<'native' | 'zxing' | 'loading'>('loading');
  const [liveFps, setLiveFps] = useState<number>(0);
  const [videoResolution, setVideoResolution] = useState<string>('');

  // Live WebRTC Camera Sync (matches /measure 1-tap Receiver & Sender — zero QR required)
  const [remoteRoomId, setRemoteRoomId] = useState<string>(DEFAULT_PACKING_ROOM);
  const [receiverStatus, setReceiverStatus] = useState<StreamLinkStatus>('idle');
  const [receiverMsg, setReceiverMsg] = useState<string>('');
  const [senderStatus, setSenderStatus] = useState<StreamLinkStatus>('idle');
  const [senderMsg, setSenderMsg] = useState<string>('');
  const [isRemoteCameraActive, setIsRemoteCameraActive] = useState(false);
  const [receiverStats, setReceiverStats] = useState<WebRtcQualityStats | null>(null);
  const [isMobileDevice, setIsMobileDevice] = useState(false);
  const [cameraSourceMode, setCameraSourceMode] = useState<CameraSourceMode>('mac_local');
  const [recordBitrate, setRecordBitrate] = useState<number>(BITRATE_SHARP);
  const [showCameraSettings, setShowCameraSettings] = useState(false);

  // Recorder & Upload State
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'recorded'>('idle');
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const [recordedFileSizeMb, setRecordedFileSizeMb] = useState<number | null>(null);
  const [isSealing, setIsSealing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadedPublicUrl, setUploadedPublicUrl] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Packaging Supplies & Extra Items
  const [selectedPackagingQtys, setSelectedPackagingQtys] = useState<Record<string, number>>({});
  const [packagingDeducted, setPackagingDeducted] = useState<boolean>(false);
  const [isSavingExtraItems, setIsSavingExtraItems] = useState<boolean>(false);
  const [removingLineIdx, setRemovingLineIdx] = useState<number | null>(null);

  // History & Preview
  const [localPackingRecords, setLocalPackingRecords] = useState<PackingLog[]>([]);
  const [searchHistoryQuery, setSearchHistoryQuery] = useState<string>('');
  const [previewVideoModalUrl, setPreviewVideoModalUrl] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // DOM & Engine Refs
  const stageContainerRef = useRef<HTMLDivElement>(null);
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const arOverlayCanvasRef = useRef<HTMLCanvasElement>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cameraStartPromiseRef = useRef<Promise<MediaStream | null> | null>(null);
  const autoOpenedUrlOrderRef = useRef<boolean>(false);

  // AR Scanner Refs (zero re-mounts during recording ticks)
  const detectorRefs = useRef<{
    nativeDetector: BrowserBarcodeDetectorInstance | null;
    zxingReader: ZXingReaderInstance | null;
  }>({ nativeDetector: null, zxingReader: null });
  const trackedOverlayRef = useRef<TrackedBarcodeOverlay | null>(null);
  const detectInFlightRef = useRef<boolean>(false);
  const lastDetectAtRef = useRef<number>(0);
  const lastScannedCodeRef = useRef<string>('');
  const lastScanTimestampRef = useRef<number>(0);
  const prefersReducedMotionRef = useRef<boolean>(false);

  // Live WebRTC Receiver / Sender Cleanup Refs
  const stopReceiverRef = useRef<(() => void) | null>(null);
  const stopSenderRef = useRef<(() => void) | null>(null);

  // Live State Refs (prevents ALL stale closures in rAF / MediaRecorder.onstop)
  const recordingDurationRef = useRef<number>(0);
  const lineVerifiedTimestampsRef = useRef<Record<number, number>>({});
  const checkedLineCountsRef = useRef<Record<number, number>>({});
  const packingNotesRef = useRef<string>('');
  const shippingCostInputRef = useRef<string>('');
  const soundEnabledRef = useRef<boolean>(true);
  const autoScanEnabledRef = useRef<boolean>(true);
  const videoRotationRef = useRef<VideoRotationDeg>(0);
  const mirrorXRef = useRef<boolean>(false);
  const isFullscreenStageRef = useRef<boolean>(false);
  const packingStepRef = useRef<PackingStep>('STEP_1_SCAN_ORDER');
  const selectedOrderRef = useRef<Order | null>(null);
  const ordersRef = useRef<Order[]>([]);
  const productsRef = useRef<Product[]>([]);

  const activeTargetRef = useRef<{
    order: Order | null;
    sku: string | null;
    trackingNo: string | null;
    customerIg: string | null;
    productName: string | null;
  }>({
    order: null,
    sku: null,
    trackingNo: null,
    customerIg: null,
    productName: null,
  });

  // Sync live refs
  useEffect(() => {
    recordingDurationRef.current = recordingDuration;
  }, [recordingDuration]);

  useEffect(() => {
    lineVerifiedTimestampsRef.current = lineVerifiedTimestamps;
  }, [lineVerifiedTimestamps]);

  useEffect(() => {
    checkedLineCountsRef.current = checkedLineCounts;
  }, [checkedLineCounts]);

  useEffect(() => {
    packingNotesRef.current = packingNotes;
  }, [packingNotes]);

  useEffect(() => {
    shippingCostInputRef.current = shippingCostInput;
  }, [shippingCostInput]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    autoScanEnabledRef.current = autoScanEnabled;
  }, [autoScanEnabled]);

  useEffect(() => {
    videoRotationRef.current = videoRotation;
  }, [videoRotation]);

  useEffect(() => {
    mirrorXRef.current = mirrorX;
  }, [mirrorX]);

  useEffect(() => {
    isFullscreenStageRef.current = isFullscreenStage;
  }, [isFullscreenStage]);

  // Track stage container size so 90°/270° rotated video fits cleanly with zero overflow
  useEffect(() => {
    const el = stageContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      setStageSize({ w: el.clientWidth, h: el.clientHeight });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isFullscreenStage, aspectRatio]);

  // Silent auto-cleanup of expired packing clips (runs at most once per 24h)
  useEffect(() => {
    try {
      const key = 'crystal_packing_autoclean_ts';
      const last = Number(localStorage.getItem(key) || '0');
      const oneDayMs = 24 * 60 * 60 * 1000;
      if (Date.now() - last < oneDayMs) return;
      localStorage.setItem(key, String(Date.now()));
      fetch('/api/packing/cleanup', { method: 'POST' }).catch(() => {});
    } catch {
      // Ignore storage/network errors
    }
  }, []);

  // Close fullscreen stage with Escape key
  useEffect(() => {
    if (!isFullscreenStage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreenStage(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreenStage]);

  useEffect(() => {
    packingStepRef.current = packingStep;
  }, [packingStep]);

  useEffect(() => {
    selectedOrderRef.current = selectedOrder;
  }, [selectedOrder]);

  useEffect(() => {
    ordersRef.current = orders;
  }, [orders]);

  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  useEffect(() => {
    const matchedProduct = products.find((p) => p.sku === selectedSku);
    activeTargetRef.current = {
      order: selectedOrder,
      sku: selectedSku || (selectedOrder?.items[0]?.sku ?? null),
      trackingNo: trackingNo.trim() || selectedOrder?.tracking_no || null,
      customerIg:
        customerIg.trim() ||
        (selectedOrder?.channel === 'INSTAGRAM' ? selectedOrder.customer_name : null),
      productName: selectedOrder
        ? selectedOrder.items.map((i) => i.name).join(', ')
        : matchedProduct?.name || selectedSku || 'หิน Vivida Crystal',
    };
  }, [selectedOrder, selectedSku, trackingNo, customerIg, products]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(null), 3500);
  }, []);

  // Audio Cue Synthesizer
  const playAudioCue = useCallback(
    (type: 'order_open' | 'item_verified' | 'all_items_ready' | 'box_sealed' | 'error') => {
      if (!soundEnabledRef.current) return;
      try {
        const win = window as PackingScannerWindow;
        const AudioCtx = window.AudioContext || win.webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);

        if (type === 'order_open') {
          osc.frequency.setValueAtTime(880, ctx.currentTime);
          osc.frequency.setValueAtTime(1320, ctx.currentTime + 0.08);
          gain.gain.setValueAtTime(0.22, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
          osc.start();
          osc.stop(ctx.currentTime + 0.22);
        } else if (type === 'item_verified') {
          osc.frequency.setValueAtTime(1046.5, ctx.currentTime);
          gain.gain.setValueAtTime(0.2, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.16);
          osc.start();
          osc.stop(ctx.currentTime + 0.16);
        } else if (type === 'all_items_ready') {
          osc.frequency.setValueAtTime(523.25, ctx.currentTime);
          osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.09);
          osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.18);
          gain.gain.setValueAtTime(0.2, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.36);
          osc.start();
          osc.stop(ctx.currentTime + 0.36);
        } else if (type === 'box_sealed') {
          osc.frequency.setValueAtTime(783.99, ctx.currentTime);
          osc.frequency.setValueAtTime(1046.5, ctx.currentTime + 0.12);
          gain.gain.setValueAtTime(0.22, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.34);
          osc.start();
          osc.stop(ctx.currentTime + 0.34);
        } else {
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(220, ctx.currentTime);
          gain.gain.setValueAtTime(0.2, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
          osc.start();
          osc.stop(ctx.currentTime + 0.22);
        }
      } catch {
        // Ignore audio errors on restricted devices
      }
    },
    []
  );

  // Product thumbnail lookup map by id / sku
  const productBySkuOrId = useMemo(() => {
    const map = new Map<string, Product>();
    for (const p of products) {
      map.set(p.id, p);
      map.set(p.sku.toLowerCase(), p);
    }
    return map;
  }, [products]);

  // Derived Packing History (Cleanly merge cloud orders + local-only records)
  const packingRecords = useMemo(() => {
    const cloudList: PackingLog[] = orders
      .filter((o) => Boolean(o.packing_video_url))
      .map((o) => ({
        id: `cloud_${o.id}`,
        order_id: o.id,
        order_no: o.order_no,
        sku: o.items?.[0]?.sku || null,
        product_name: o.items?.map((i) => i.name).join(', ') || 'หิน Vivida Crystal',
        customer_name: o.customer_name,
        customer_ig: null,
        video_url: o.packing_video_url!,
        duration_seconds: 0,
        packed_at: o.packed_at || o.created_at,
        packed_items_log: o.packed_items_log || null,
        tracking_no: o.tracking_no || null,
        notes: o.notes || null,
      }));

    // Keep local records that aren't duplicated by cloud order_no (or retain duration from local if matching)
    const localDurationByOrder = new Map<string, number>();
    for (const loc of localPackingRecords) {
      if (loc.order_no && loc.duration_seconds > 0 && !localDurationByOrder.has(loc.order_no)) {
        localDurationByOrder.set(loc.order_no, loc.duration_seconds);
      }
    }

    const enrichedCloud = cloudList.map((c) => ({
      ...c,
      duration_seconds:
        (c.order_no ? localDurationByOrder.get(c.order_no) : 0) || c.duration_seconds,
    }));

    const seenKeys = new Set<string>();
    const merged: PackingLog[] = [];
    for (const rec of [...enrichedCloud, ...localPackingRecords]) {
      const key = rec.order_no ? `ord:${rec.order_no}` : `url:${rec.video_url}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      merged.push(rec);
    }

    merged.sort((a, b) => new Date(b.packed_at).getTime() - new Date(a.packed_at).getTime());
    return merged;
  }, [orders, localPackingRecords]);

  // Catalogs for visual mini-cards
  const packagingItems = useMemo(() => products.filter((p) => isPackagingItem(p)), [products]);
  const packagingBoxes = useMemo(
    () => packagingItems.filter((p) => p.stone_type === 'กล่องพัสดุ'),
    [packagingItems]
  );
  const packagingAccessories = useMemo(
    () => packagingItems.filter((p) => p.stone_type !== 'กล่องพัสดุ'),
    [packagingItems]
  );

  const extraCatalog = useMemo(() => {
    const inStock = (p: Product) =>
      p.status !== 'SOLD' && (Number(p.qty_on_hand) || 0) > 0;
    return {
      STONE_FREEBIE: products.filter((p) => isStoneFreebie(p) && inStock(p)),
      GIFT_NON_STONE: products.filter((p) => isNonStoneFreebie(p) && inStock(p)),
      STAND: products.filter((p) => isStandItem(p) && inStock(p)),
    };
  }, [products]);

  // Default 1 thank-you card when packaging items load
  useEffect(() => {
    const card = packagingItems.find(
      (p) => p.sku === 'PKG-CARD-001' && (p.qty_on_hand || 0) > 0
    );
    if (card) {
      setSelectedPackagingQtys((prev) =>
        Object.keys(prev).length === 0 ? { [card.id]: 1 } : prev
      );
    }
  }, [packagingItems]);

  // Initial Data Load & ZXing Fallback Injection
  useEffect(() => {
    if (typeof window !== 'undefined') {
      prefersReducedMotionRef.current = window.matchMedia(
        '(prefers-reduced-motion: reduce)'
      ).matches;

      const win = window as PackingScannerWindow;
      if (win.BarcodeDetector) {
        setActiveScanEngine('native');
      } else {
        setActiveScanEngine('zxing');
        if (!win.ZXing) {
          const script = document.createElement('script');
          script.src = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js';
          script.async = true;
          document.head.appendChild(script);
        }
      }

      const savedDev = localStorage.getItem(LS_CAMERA_DEVICE_ID);
      if (savedDev) setSelectedDeviceId(savedDev);

      const savedBitrate = Number(localStorage.getItem(LS_RECORD_BITRATE));
      if (savedBitrate === BITRATE_SHARP || savedBitrate === BITRATE_SAVER) {
        setRecordBitrate(savedBitrate);
      }

      const mobileDetected =
        window.matchMedia('(max-width: 767px)').matches ||
        /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);
      setIsMobileDevice(mobileDetected);

      const savedSource = localStorage.getItem(LS_CAMERA_SOURCE_MODE) as CameraSourceMode | null;
      if (!mobileDetected && savedSource && ['iphone_wired', 'mac_local', 'wifi_remote'].includes(savedSource)) {
        setCameraSourceMode(savedSource);
      }

      // Resolve per-shop WebRTC room ID so multiple shops never collide on PACKING-LIVE
      fetch('/api/shops/me', { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          const sid = data?.shop?.id || data?.shopId;
          const clean =
            typeof sid === 'string' && sid.trim()
              ? `PACK-${sid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toUpperCase()}`
              : DEFAULT_PACKING_ROOM;
          setRemoteRoomId(clean);
          if (!mobileDetected && savedSource === 'wifi_remote') {
            startLiveReceiverMode(clean);
          }
        })
        .catch(() => {
          if (!mobileDetected && savedSource === 'wifi_remote') {
            startLiveReceiverMode(DEFAULT_PACKING_ROOM);
          }
        });
    }

    async function loadData() {
      setLoading(true);
      try {
        const prods = await fetchProducts();
        setProducts(prods);

        let loadedOrders: Order[] = [];
        try {
          const res = await fetch('/api/orders', { cache: 'no-store' });
          if (res.ok) {
            const ords = await res.json();
            if (Array.isArray(ords)) {
              loadedOrders = ords;
            }
          }
        } catch {
          // fallback below
        }
        if (loadedOrders.length === 0 && typeof window !== 'undefined') {
          const localOrds = localStorage.getItem(LS_ORDERS);
          if (localOrds) {
            try {
              loadedOrders = JSON.parse(localOrds);
            } catch {
              loadedOrders = [];
            }
          }
        }
        setOrders(loadedOrders);

        if (typeof window !== 'undefined') {
          const rawLocal = localStorage.getItem(LS_PACKING_RECORDS);
          if (rawLocal) {
            try {
              const parsed: PackingLog[] = JSON.parse(rawLocal);
              // Keep only non-cloud local records to prevent duplication
              const localOnly = Array.isArray(parsed)
                ? parsed.filter((r) => !String(r.id || '').startsWith('cloud_'))
                : [];
              setLocalPackingRecords(localOnly);
            } catch {
              setLocalPackingRecords([]);
            }
          }
        }
      } finally {
        setLoading(false);
      }
    }

    loadData();

    const handleDeviceChange = () => {
      refreshVideoDevices();
    };
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.addEventListener) {
      navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
    }

    return () => {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.removeEventListener) {
        navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
      }
      stopCamera();
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (stopReceiverRef.current) {
        stopReceiverRef.current();
        stopReceiverRef.current = null;
      }
      if (stopSenderRef.current) {
        stopSenderRef.current();
        stopSenderRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Device Enumeration
  const refreshVideoDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const all = await navigator.mediaDevices.enumerateDevices();
      setVideoDevices(all.filter((d) => d.kind === 'videoinput'));
    } catch {
      // ignore
    }
  }, []);

  const stopRemoteCameraSession = useCallback(() => {
    if (stopReceiverRef.current) {
      stopReceiverRef.current();
      stopReceiverRef.current = null;
    }
    if (stopSenderRef.current) {
      stopSenderRef.current();
      stopSenderRef.current = null;
    }
    setReceiverStatus('idle');
    setReceiverMsg('');
    setSenderStatus('idle');
    setSenderMsg('');
    setIsRemoteCameraActive(false);
    setReceiverStats(null);
  }, []);

  const stopCamera = useCallback(() => {
    stopRemoteCameraSession();
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  }, [stopRemoteCameraSession]);

  const startCamera = useCallback(
    async (
      facing: 'user' | 'environment' = cameraFacing,
      overrideDeviceId?: string,
      overrideMic?: boolean,
      overrideAspect?: '16-9' | '9-16'
    ): Promise<MediaStream | null> => {
      // If a camera init is already running with default params, await it instead of racing
      if (
        cameraStartPromiseRef.current &&
        overrideDeviceId === undefined &&
        overrideMic === undefined &&
        overrideAspect === undefined
      ) {
        return cameraStartPromiseRef.current;
      }

      const promise = (async (): Promise<MediaStream | null> => {
        stopCamera();
        setCameraError(null);
        const targetDeviceId =
          overrideDeviceId !== undefined ? overrideDeviceId : selectedDeviceId;
        const useMic = overrideMic !== undefined ? overrideMic : isMicEnabled;
        const targetAspect = overrideAspect !== undefined ? overrideAspect : aspectRatio;
        const idealW = targetAspect === '16-9' ? 1920 : 1080;
        const idealH = targetAspect === '16-9' ? 1080 : 1920;

        try {
          if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            throw new Error(
              'เบราว์เซอร์นี้ไม่รองรับการเข้าถึงกล้องโดยตรง (แนะนำเปิดผ่าน HTTPS บน Chrome หรือ Safari)'
            );
          }

          const videoConstraints: MediaTrackConstraints =
            targetDeviceId && targetDeviceId !== 'auto'
              ? {
                  deviceId: { exact: targetDeviceId },
                  width: { ideal: idealW },
                  height: { ideal: idealH },
                  frameRate: { ideal: 60 },
                }
              : {
                  facingMode: { ideal: facing },
                  width: { ideal: idealW },
                  height: { ideal: idealH },
                  frameRate: { ideal: 60 },
                };

          let stream: MediaStream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              video: videoConstraints,
              audio: useMic,
            });
          } catch (exactErr: any) {
            // Fallback to auto device if saved deviceId was unplugged
            if (targetDeviceId !== 'auto' && exactErr?.name === 'OverconstrainedError') {
              setSelectedDeviceId('auto');
              stream = await navigator.mediaDevices.getUserMedia({
                video: {
                  facingMode: { ideal: facing },
                  width: { ideal: idealW },
                  height: { ideal: idealH },
                },
                audio: useMic,
              });
            } else {
              throw exactErr;
            }
          }

          mediaStreamRef.current = stream;
          const vTrack = stream.getVideoTracks()[0];
          if (vTrack && typeof vTrack.applyConstraints === 'function') {
            try {
              await vTrack.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
              });
            } catch {
              // ignore if browser/camera doesn't support continuous focus constraint
            }
          }
          if (videoPreviewRef.current) {
            videoPreviewRef.current.srcObject = stream;
            await videoPreviewRef.current.play().catch(() => {});
          }
          setIsCameraActive(true);
          refreshVideoDevices();
          return stream;
        } catch (err: any) {
          setCameraError(
            err?.name === 'NotAllowedError'
              ? useMic
                ? 'เบราว์เซอร์ปฏิเสธสิทธิ์กล้องหรือไมโครโฟน กรุณากดอนุญาตที่แถบ URL แล้วลองใหม่'
                : 'เบราว์เซอร์ปฏิเสธสิทธิ์เข้าถึงกล้อง กรุณากดอนุญาตที่แถบ URL แล้วลองใหม่'
              : `ไม่สามารถเปิดกล้องได้: ${err?.message || 'ไม่พบอุปกรณ์กล้อง'}`
          );
          setIsCameraActive(false);
          return null;
        } finally {
          cameraStartPromiseRef.current = null;
        }
      })();

      cameraStartPromiseRef.current = promise;
      return promise;
    },
    [aspectRatio, cameraFacing, isMicEnabled, refreshVideoDevices, selectedDeviceId, stopCamera]
  );

  // Auto-start camera once on mount
  useEffect(() => {
    refreshVideoDevices();
    startCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 1-Tap Live Video Receiver on Mac (identical pattern to /measure — zero QR needed)
  const startLiveReceiverMode = useCallback(
    (room = DEFAULT_PACKING_ROOM) => {
      stopCamera();
      setCameraError(null);
      setRemoteRoomId(room);
      setReceiverStatus('waiting');
      setReceiverMsg(
        'เปิดรอรับภาพสดแล้ว — เปิดหน้านี้บนมือถือแล้วกดปุ่ม "แชร์กล้องสดขึ้น Mac" ได้เลย'
      );

      stopReceiverRef.current = startLiveVideoReceiver(room, {
        onStatus: (st, msg) => {
          setReceiverStatus(st);
          if (msg) setReceiverMsg(msg);
          if (st === 'error' && msg) {
            setCameraError(msg);
          }
        },
        onStream: (incomingStream) => {
          mediaStreamRef.current = incomingStream;
          if (videoPreviewRef.current) {
            videoPreviewRef.current.srcObject = incomingStream;
            videoPreviewRef.current.play().catch(() => {});
          }
          setIsCameraActive(true);
          setIsRemoteCameraActive(true);
          showToast('รับภาพสดจากกล้องมือถือแล้ว พร้อมสแกนบาร์โค้ด AR และบันทึกคลิป');
        },
        onStats: (stats) => {
          setReceiverStats(stats);
        },
      });
    },
    [showToast, stopCamera]
  );

  // 1-Tap Live Video Broadcast from Mobile to Mac (identical pattern to /measure)
  const toggleLiveSenderMode = useCallback(async () => {
    if (senderStatus !== 'idle') {
      if (stopSenderRef.current) {
        stopSenderRef.current();
        stopSenderRef.current = null;
      }
      setSenderStatus('idle');
      setSenderMsg('');
      showToast('หยุดส่งวิดีโอสดขึ้น Mac แล้ว');
      return;
    }

    // Stop receiver if it was running on this device
    if (stopReceiverRef.current) {
      stopReceiverRef.current();
      stopReceiverRef.current = null;
      setReceiverStatus('idle');
      setReceiverMsg('');
      setIsRemoteCameraActive(false);
    }

    let stream = mediaStreamRef.current;
    if (!stream || stream.getVideoTracks().every((t) => t.readyState === 'ended')) {
      stream = await startCamera('environment');
      if (!stream) return;
    }

    setRemoteRoomId(DEFAULT_PACKING_ROOM);
    stopSenderRef.current = startLiveVideoSender(
      stream,
      DEFAULT_PACKING_ROOM,
      (st, msg) => {
        setSenderStatus(st);
        if (msg) setSenderMsg(msg);
      },
      { includeAudio: isMicEnabled }
    );
    showToast('เริ่มส่งภาพสดจากกล้องมือถือไปยัง Mac แล้ว');
  }, [isMicEnabled, senderStatus, showToast, startCamera]);

  // Auto-Index & Cloud R2 Upload (Zero stale closures!)
  const autoIndexAndSaveRecording = useCallback(
    async (blob: Blob, localUrl: string) => {
      setIsUploading(true);
      setUploadError(null);

      // Snapshot LIVE ref values right when recording stops
      const target = { ...activeTargetRef.current };
      const finalDuration = recordingDurationRef.current;
      const finalTimestamps = { ...lineVerifiedTimestampsRef.current };
      const finalNotes = packingNotesRef.current.trim() || null;
      const shipCostNum = Math.max(0, parseFloat(shippingCostInputRef.current) || 0);

      let finalUrl = localUrl;
      const rawMime = (blob.type || 'video/webm').toLowerCase();
      const baseContentType = rawMime.split(';')[0].trim() || 'video/webm';
      const ext = baseContentType.includes('mp4') ? 'mp4' : 'webm';

      const cleanTrack = target.trackingNo
        ? target.trackingNo.replace(/[^a-zA-Z0-9_-]/g, '')
        : '';
      const cleanOrder = target.order?.order_no
        ? target.order.order_no.replace(/[^a-zA-Z0-9_-]/g, '')
        : '';
      const cleanSku = target.sku ? target.sku.replace(/[^a-zA-Z0-9_-]/g, '') : '';

      const fileName = `PACK_${cleanTrack ? `${cleanTrack}_` : ''}${cleanOrder ? `${cleanOrder}_` : ''}${cleanSku ? `${cleanSku}_` : ''}${Date.now()}.${ext}`;
      let uploadedCloudUrl: string | null = null;
      let lastErrMsg: string | null = null;

      try {
        // 1. Direct Presigned R2 PUT upload (handles large videos cleanly)
        const preRes = await fetch('/api/upload-presigned', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fileName,
            folder: 'packing',
            sku: cleanSku || undefined,
            contentType: baseContentType,
            fileSize: blob.size,
          }),
        });

        if (preRes.ok) {
          const preData = await preRes.json();
          const uploadUrl: string | undefined = preData.uploadUrl;
          const resolvedPublicUrl: string | undefined =
            preData.publicFileUrl || preData.publicUrl;
          const signedContentType: string = preData.contentType || baseContentType;

          if (uploadUrl && resolvedPublicUrl) {
            const putRes = await fetch(uploadUrl, {
              method: 'PUT',
              headers: { 'Content-Type': signedContentType },
              body: blob,
            });
            if (putRes.ok) {
              uploadedCloudUrl = resolvedPublicUrl;
            } else {
              lastErrMsg = `R2 PUT ตอบกลับ HTTP ${putRes.status}`;
            }
          }
        } else {
          const errJson = await preRes.json().catch(() => ({}));
          lastErrMsg = errJson.error || `Presigned API HTTP ${preRes.status}`;
        }

        // 2. Fallback to /api/upload for clips < 9MB
        if (!uploadedCloudUrl && blob.size < 9 * 1024 * 1024) {
          const cleanBlob = new Blob([blob], { type: baseContentType });
          const formData = new FormData();
          formData.append('file', cleanBlob, fileName);
          formData.append('folder', 'packing');
          if (cleanSku) formData.append('sku', cleanSku);

          const res = await fetch('/api/upload', {
            method: 'POST',
            body: formData,
          });
          if (res.ok) {
            const data = await res.json();
            if (data.url && data.url.startsWith('http')) {
              uploadedCloudUrl = data.url;
            }
          } else {
            const errJson = await res.json().catch(() => ({}));
            lastErrMsg = errJson.error || lastErrMsg;
          }
        }

        if (uploadedCloudUrl) {
          finalUrl = uploadedCloudUrl;
          showToast('อัปโหลดคลิปแพ็กของขึ้น Cloudflare R2 สำเร็จ');
        } else {
          setUploadError(lastErrMsg || 'อัปโหลดขึ้นคลาวด์ไม่สำเร็จ กรุณาดาวน์โหลดเก็บไว้ในเครื่อง');
          showToast('อัปโหลดคลิปขึ้นคลาวด์ไม่สำเร็จ กรุณากดดาวน์โหลดเก็บไว้');
        }
      } catch (e: any) {
        const msg = e?.message || 'เครือข่ายขัดข้องขณะอัปโหลดคลิป';
        setUploadError(msg);
        showToast('อัปโหลดคลิปขึ้นคลาวด์ไม่สำเร็จ กรุณากดดาวน์โหลดเก็บไว้');
      } finally {
        setIsUploading(false);
        setIsSealing(false);
      }

      setUploadedPublicUrl(uploadedCloudUrl);

      const packedAtIso = new Date().toISOString();
      const itemsLog: PackedItemLogEntry[] = target.order
        ? target.order.items.map((it, idx) => ({
            sku: it.sku,
            name: it.name,
            verified_at_second: finalTimestamps[idx] ?? 0,
          }))
        : target.sku
        ? [{ sku: target.sku, name: target.productName || undefined, verified_at_second: 0 }]
        : [];

      const newRecord: PackingLog = {
        id: `pack_${Date.now()}`,
        order_id: target.order?.id || null,
        order_no: target.order?.order_no || null,
        sku: target.sku || null,
        product_name: target.productName || 'หิน Vivida Crystal',
        customer_name:
          target.order?.customer_name ||
          (target.customerIg ? `@${target.customerIg.replace('@', '')}` : 'ลูกค้า IG'),
        customer_ig: target.customerIg || null,
        video_url: finalUrl,
        duration_seconds: finalDuration,
        packed_at: packedAtIso,
        packed_items_log: itemsLog,
        tracking_no: target.trackingNo || null,
        notes: finalNotes,
      };

      setLocalPackingRecords((prev) => {
        const next = [newRecord, ...prev.filter((r) => r.id !== newRecord.id)];
        try {
          localStorage.setItem(LS_PACKING_RECORDS, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });

      // Sync Order in Supabase/API and update local orders state
      if (target.order) {
        try {
          const finalTracking = target.trackingNo || target.order.tracking_no || null;
          const patchPayload: Record<string, any> = {
            id: target.order.id,
            order_no: target.order.order_no,
            status: finalTracking ? 'SHIPPED' : target.order.status,
            packed_at: packedAtIso,
            packed_items_log: itemsLog,
            tracking_no: finalTracking,
          };
          if (uploadedCloudUrl) {
            patchPayload.packing_video_url = uploadedCloudUrl;
          }
          if (finalNotes) {
            patchPayload.notes = finalNotes;
          }
          if (shipCostNum > 0) {
            patchPayload.shipping_cost = shipCostNum;
          }

          const res = await fetch('/api/orders', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchPayload),
          });
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            const syncedOrder: Order = data?.order || {
              ...target.order,
              status: finalTracking ? 'SHIPPED' : target.order.status,
              packing_video_url: uploadedCloudUrl || target.order.packing_video_url,
              packed_at: packedAtIso,
              packed_items_log: itemsLog,
              tracking_no: finalTracking,
              notes: finalNotes ?? target.order.notes,
              shipping_cost: shipCostNum > 0 ? shipCostNum : target.order.shipping_cost,
            };
            setOrders((prev) =>
              prev.map((o) =>
                o.id === syncedOrder.id || o.order_no === syncedOrder.order_no ? syncedOrder : o
              )
            );
            setSelectedOrder((prev) =>
              prev && (prev.id === syncedOrder.id || prev.order_no === syncedOrder.order_no)
                ? syncedOrder
                : prev
            );
          }
        } catch {
          // Order sync failed silently; user still has local record & download
        }
      }
    },
    [showToast]
  );

  // MediaRecorder Controls
  const startRecording = useCallback(
    async (overrideTarget?: typeof activeTargetRef.current) => {
      if (overrideTarget) {
        activeTargetRef.current = overrideTarget;
      }

      let stream = mediaStreamRef.current;
      if (!stream || stream.getVideoTracks().every((t) => t.readyState === 'ended')) {
        stream = await startCamera();
        if (!stream) return;
      }

      if (recordedVideoUrl && recordedVideoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(recordedVideoUrl);
      }

      recordedChunksRef.current = [];
      recordingDurationRef.current = 0;
      setRecordingDuration(0);
      setRecordedVideoUrl(null);
      setUploadedPublicUrl(null);
      setUploadError(null);

      try {
        const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
          ? 'video/webm;codecs=vp9'
          : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : MediaRecorder.isTypeSupported('video/mp4')
          ? 'video/mp4'
          : '';

        const options: MediaRecorderOptions = {
          ...(mimeType ? { mimeType } : {}),
          videoBitsPerSecond: recordBitrate,
          ...(isMicEnabled ? { audioBitsPerSecond: PACKING_AUDIO_BITRATE } : {}),
        };
        const recordStream = isMicEnabled
          ? stream
          : new MediaStream(stream.getVideoTracks());
        const recorder = new MediaRecorder(recordStream, options);

        recorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            recordedChunksRef.current.push(event.data);
          }
        };

        recorder.onstop = () => {
          const type = recorder.mimeType || 'video/webm';
          const blob = new Blob(recordedChunksRef.current, { type });
          setRecordedFileSizeMb(Number((blob.size / (1024 * 1024)).toFixed(2)));
          const url = URL.createObjectURL(blob);
          setRecordedVideoUrl(url);
          setRecordingState('recorded');
          autoIndexAndSaveRecording(blob, url);
        };

        recorder.start(1000);
        mediaRecorderRef.current = recorder;
        setRecordingState('recording');

        if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = setInterval(() => {
          setRecordingDuration((prev) => {
            const next = prev + 1;
            recordingDurationRef.current = next;
            return next;
          });
        }, 1000);
      } catch (err: any) {
        setCameraError(`ไม่สามารถเริ่มบันทึกวิดีโอได้: ${err?.message || ''}`);
      }
    },
    [autoIndexAndSaveRecording, isMicEnabled, recordBitrate, recordedVideoUrl, startCamera]
  );

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      return true;
    }
    return false;
  }, []);

  // Open Order Box & Start Recording
  const openOrderBoxAndStartRecording = useCallback(
    (order: Order) => {
      setSelectedOrder(order);
      selectedOrderRef.current = order;
      setSelectedSku('');
      setTrackingNo(order.tracking_no || '');
      setShippingCostInput(order.shipping_cost ? String(order.shipping_cost) : '');
      setPackingNotes(order.notes || '');
      setTrackingError(null);
      setPackagingDeducted(false);
      if (order.channel === 'INSTAGRAM') {
        setCustomerIg(order.customer_name);
      } else {
        setCustomerIg('');
      }

      const initialCounts: Record<number, number> = {};
      order.items.forEach((_, idx) => {
        initialCounts[idx] = 0;
      });
      setCheckedLineCounts(initialCounts);
      checkedLineCountsRef.current = initialCounts;
      setLineVerifiedTimestamps({});
      lineVerifiedTimestampsRef.current = {};

      const nextStep: PackingStep =
        order.items.length === 0 ? 'STEP_3_SEAL_BOX' : 'STEP_2_SCAN_ITEMS';
      setPackingStep(nextStep);
      packingStepRef.current = nextStep;
      playAudioCue('order_open');

      const target = {
        order,
        sku: order.items[0]?.sku || null,
        trackingNo: order.tracking_no || null,
        customerIg: order.channel === 'INSTAGRAM' ? order.customer_name : null,
        productName: order.items.map((i) => i.name).join(', '),
      };
      activeTargetRef.current = target;
      startRecording(target);

      const msg = `เปิดบิล ${order.order_no} (${order.customer_name}) เริ่มอัดวิดีโอแล้ว`;
      setScanFeedback({ tone: 'success', text: msg });
      showToast(msg);
    },
    [playAudioCue, showToast, startRecording]
  );

  // Quick Pack for Single Stone
  const openQuickPackForStone = useCallback(
    (stone: Product) => {
      setSelectedSku(stone.sku);
      setSelectedOrder(null);
      selectedOrderRef.current = null;
      setCheckedLineCounts({ 0: 1 });
      checkedLineCountsRef.current = { 0: 1 };
      setLineVerifiedTimestamps({ 0: 0 });
      lineVerifiedTimestampsRef.current = { 0: 0 };
      setPackingStep('STEP_3_SEAL_BOX');
      packingStepRef.current = 'STEP_3_SEAL_BOX';
      playAudioCue('order_open');

      const target = {
        order: null,
        sku: stone.sku,
        trackingNo: trackingNo.trim() || null,
        customerIg: customerIg.trim() || null,
        productName: stone.name,
      };
      activeTargetRef.current = target;
      startRecording(target);

      const msg = `ตรวจพบหิน ${stone.sku} (${stone.name}) เริ่มอัดวิดีโอแล้ว`;
      setScanFeedback({ tone: 'success', text: msg });
      showToast(msg);
    },
    [customerIg, playAudioCue, showToast, startRecording, trackingNo]
  );

  // Auto-open order from URL query (?order_no=INV-...)
  useEffect(() => {
    if (
      typeof window === 'undefined' ||
      orders.length === 0 ||
      selectedOrder ||
      autoOpenedUrlOrderRef.current
    ) {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    const urlOrderNo = params.get('order_no');
    if (urlOrderNo) {
      const matched = orders.find(
        (o) => o.order_no.toLowerCase() === urlOrderNo.trim().toLowerCase()
      );
      if (matched) {
        autoOpenedUrlOrderRef.current = true;
        openOrderBoxAndStartRecording(matched);
      }
    }
  }, [orders, selectedOrder, openOrderBoxAndStartRecording]);

  // Helper to check if all lines of an order are fully verified
  const areAllLinesVerified = (order: Order, counts: Record<number, number>): boolean => {
    if (order.items.length === 0) return true;
    return order.items.every((item, idx) => (counts[idx] || 0) >= Math.max(1, item.qty || 1));
  };

  // Unified Barcode Handler (Called by both Real-Time AR Camera & USB/Manual Input)
  const handleDecodedBarcode = useCallback(
    (rawCode: string, hit?: DetectedBarcodeHit) => {
      const cleanCode = extractCodePayload(rawCode);
      if (!cleanCode) return;

      const step = packingStepRef.current;
      const curOrder = selectedOrderRef.current;
      const allOrders = ordersRef.current;
      const allProducts = productsRef.current;
      const now = performance.now();

      const updateArOverlay = (
        label: string,
        tone: 'success' | 'warning' | 'error' | 'info'
      ) => {
        if (hit) {
          trackedOverlayRef.current = {
            code: cleanCode,
            label,
            tone,
            corners: hit.corners,
            frameWidth: hit.frameWidth,
            frameHeight: hit.frameHeight,
            detectedAt: now,
          };
        }
      };

      // STEP 1: Match Order or Single Stone (Never fabricate fake order!)
      if (step === 'STEP_1_SCAN_ORDER') {
        const lower = cleanCode.toLowerCase();
        const matchedOrder = allOrders.find(
          (o) =>
            o.status !== 'CANCELLED' &&
            (o.order_no.toLowerCase() === lower ||
              (o.tracking_no && o.tracking_no.toLowerCase() === lower) ||
              o.items.some((i) => i.sku.toLowerCase() === lower))
        );
        const matchedProduct = allProducts.find((p) => p.sku.toLowerCase() === lower);

        if (matchedOrder) {
          updateArOverlay(`✓ ${matchedOrder.order_no} · ${matchedOrder.customer_name}`, 'success');
          openOrderBoxAndStartRecording(matchedOrder);
        } else if (matchedProduct) {
          updateArOverlay(`✓ ${matchedProduct.sku} · ${matchedProduct.name}`, 'success');
          openQuickPackForStone(matchedProduct);
        } else {
          playAudioCue('error');
          updateArOverlay(`✕ ไม่พบบิลหรือสินค้า: ${cleanCode}`, 'error');
          const msg = `ไม่พบบิลหรือรหัส "${cleanCode}" ในระบบ กรุณาเลือกบิลจากรายการด้านล่าง`;
          setScanFeedback({ tone: 'error', text: msg });
          showToast(msg);
        }
        return;
      }

      // STEP 2: Verify Stone / Freebie / Stand lines (supports duplicate SKUs & qty > 1)
      if (step === 'STEP_2_SCAN_ITEMS') {
        if (!curOrder) return;
        const lower = cleanCode.toLowerCase();
        const currentCounts = checkedLineCountsRef.current;

        // Find first matching line that still needs more quantity scanned
        const pendingIdx = curOrder.items.findIndex(
          (item, idx) =>
            item.sku.toLowerCase() === lower &&
            (currentCounts[idx] || 0) < Math.max(1, item.qty || 1)
        );

        if (pendingIdx !== -1) {
          const targetItem = curOrder.items[pendingIdx];
          const neededQty = Math.max(1, targetItem.qty || 1);
          const nextQty = (currentCounts[pendingIdx] || 0) + 1;
          const nextCounts = { ...currentCounts, [pendingIdx]: nextQty };

          checkedLineCountsRef.current = nextCounts;
          setCheckedLineCounts(nextCounts);

          const curSec = recordingDurationRef.current;
          const nextTs = { ...lineVerifiedTimestampsRef.current, [pendingIdx]: curSec };
          lineVerifiedTimestampsRef.current = nextTs;
          setLineVerifiedTimestamps(nextTs);

          playAudioCue('item_verified');
          const qtyTag = neededQty > 1 ? ` (${nextQty}/${neededQty})` : '';
          updateArOverlay(`✓ ${targetItem.sku}${qtyTag} · ${targetItem.name}`, 'success');
          const msg = `ตรวจพบ ${targetItem.name} (${targetItem.sku})${qtyTag} ตอน ${formatTime(curSec)}`;
          setScanFeedback({ tone: 'success', text: msg });
          showToast(msg);

          if (areAllLinesVerified(curOrder, nextCounts)) {
            setTimeout(() => {
              setPackingStep('STEP_3_SEAL_BOX');
              packingStepRef.current = 'STEP_3_SEAL_BOX';
              playAudioCue('all_items_ready');
              const doneMsg = 'สินค้าและของแถมครบทุกชิ้นแล้ว พร้อมปิดกล่องพัสดุ';
              setScanFeedback({ tone: 'success', text: doneMsg });
              showToast(doneMsg);
            }, 350);
          }
          return;
        }

        // Check if SKU exists in order but already completely scanned
        const existingItem = curOrder.items.find((item) => item.sku.toLowerCase() === lower);
        if (existingItem) {
          updateArOverlay(`สแกนครบแล้ว · ${existingItem.sku}`, 'warning');
          const msg = `รายการ ${existingItem.sku} สแกนครบจำนวนแล้ว`;
          setScanFeedback({ tone: 'warning', text: msg });
          showToast(msg);
          return;
        }

        // Wrong item
        playAudioCue('error');
        updateArOverlay(`✕ ${cleanCode} ไม่อยู่ในบิลนี้`, 'error');
        const msg = `รหัส "${cleanCode}" ไม่ตรงกับรายการสินค้าในบิล ${curOrder.order_no}`;
        setScanFeedback({ tone: 'error', text: msg });
        showToast(msg);
        return;
      }

      // STEP 3: Scan Carrier Tracking Barcode
      if (step === 'STEP_3_SEAL_BOX' && curOrder) {
        const lower = cleanCode.toLowerCase();
        const isInternal =
          lower === curOrder.order_no.toLowerCase() ||
          curOrder.items.some((i) => i.sku.toLowerCase() === lower) ||
          /^(GIFT|STN|PKG|INV|PROP)-/i.test(cleanCode);

        if (!isInternal) {
          setTrackingNo(cleanCode);
          setTrackingError(null);
          playAudioCue('item_verified');
          updateArOverlay(`เลขพัสดุ: ${cleanCode}`, 'info');
          const msg = `รับเลขพัสดุขนส่ง ${cleanCode} เรียบร้อย`;
          setScanFeedback({ tone: 'info', text: msg });
          showToast(msg);
        } else {
          updateArOverlay(`ครบทุกชิ้นแล้ว · ${cleanCode}`, 'warning');
        }
      }
    },
    [openOrderBoxAndStartRecording, openQuickPackForStone, playAudioCue, showToast]
  );

  // Real-Time AR Camera Detection & Canvas Overlay Loop (rAF — like /measure)
  useEffect(() => {
    if (!isCameraActive || recordingState === 'recorded') {
      trackedOverlayRef.current = null;
      return;
    }

    if (!workCanvasRef.current && typeof document !== 'undefined') {
      workCanvasRef.current = document.createElement('canvas');
    }

    let cancelled = false;
    let rafId = 0;
    let rvfcId = 0;
    let rvfcFrames = 0;
    let rvfcLastAt = performance.now();
    let fpsFrames = 0;
    let fpsLastAt = performance.now();
    let prevVideoFrames = -1;
    let hasRvfc = false;

    const vWithRvfc = videoPreviewRef.current as
      | (HTMLVideoElement & {
          requestVideoFrameCallback?: (cb: (now: number) => void) => number;
          cancelVideoFrameCallback?: (id: number) => void;
        })
      | null;

    if (vWithRvfc && typeof vWithRvfc.requestVideoFrameCallback === 'function') {
      hasRvfc = true;
      const onVideoFrame = (now: number) => {
        if (cancelled) return;
        rvfcFrames++;
        if (now - rvfcLastAt >= 1000) {
          setLiveFps(Math.round((rvfcFrames * 1000) / (now - rvfcLastAt)));
          rvfcFrames = 0;
          rvfcLastAt = now;
        }
        rvfcId = vWithRvfc.requestVideoFrameCallback!(onVideoFrame);
      };
      rvfcId = vWithRvfc.requestVideoFrameCallback(onVideoFrame);
    }

    const getGuidance = (): string => {
      if (!autoScanEnabledRef.current) return 'พักการตรวจจับบาร์โค้ดชั่วคราว (ยังอัดคลิปได้ปกติ)';
      const st = packingStepRef.current;
      if (st === 'STEP_1_SCAN_ORDER') return 'ส่องบาร์โค้ด หรือ QR ใบปะหน้าพัสดุเพื่อเริ่มแพ็ก';
      if (st === 'STEP_2_SCAN_ITEMS') return 'ส่องบาร์โค้ดหินหรือของแถมทีละชิ้นหน้ากล้อง';
      return 'สินค้าครบทุกชิ้นแล้ว · พันบับเบิ้ลและปิดกล่องหน้ากล้อง';
    };

    const tick = (nowMs: number) => {
      if (cancelled) return;

      const video = videoPreviewRef.current;
      const overlay = arOverlayCanvasRef.current;
      const work = workCanvasRef.current;

      if (video && overlay && video.readyState >= 2 && video.videoWidth > 0) {
        // Measure resolution + fallback FPS if requestVideoFrameCallback is unavailable
        const resLabel = `${video.videoWidth}×${video.videoHeight}`;
        setVideoResolution((prev) => (prev === resLabel ? prev : resLabel));

        if (!hasRvfc) {
          const quality =
            typeof video.getVideoPlaybackQuality === 'function'
              ? video.getVideoPlaybackQuality()
              : null;
          if (quality && typeof quality.totalVideoFrames === 'number') {
            if (prevVideoFrames < 0) prevVideoFrames = quality.totalVideoFrames;
            if (nowMs - fpsLastAt >= 1000) {
              const delta = Math.max(0, quality.totalVideoFrames - prevVideoFrames);
              setLiveFps(Math.round((delta * 1000) / (nowMs - fpsLastAt)));
              prevVideoFrames = quality.totalVideoFrames;
              fpsLastAt = nowMs;
            }
          } else {
            fpsFrames++;
            if (nowMs - fpsLastAt >= 1000) {
              setLiveFps(Math.round((fpsFrames * 1000) / (nowMs - fpsLastAt)));
              fpsFrames = 0;
              fpsLastAt = nowMs;
            }
          }
        }

        // 1. Render crisp Retina AR canvas overlay every frame (rotation & mirror aware)
        const rot = videoRotationRef.current;
        const isSideways = rot === 90 || rot === 270;
        renderBarcodeArOverlay({
          video,
          canvas: overlay,
          tracked: trackedOverlayRef.current,
          guidanceText: getGuidance(),
          autoScanEnabled: autoScanEnabledRef.current,
          prefersReducedMotion: prefersReducedMotionRef.current,
          nowMs,
          fit: isFullscreenStageRef.current || isSideways ? 'contain' : 'cover',
          rotationDeg: rot,
          mirrorX: mirrorXRef.current,
        });

        // 2. Throttled non-overlapping async barcode detection (~130ms)
        if (
          autoScanEnabledRef.current &&
          work &&
          !detectInFlightRef.current &&
          nowMs - lastDetectAtRef.current >= 130
        ) {
          detectInFlightRef.current = true;
          lastDetectAtRef.current = nowMs;

          detectBarcodeFrame(video, work, detectorRefs.current)
            .then((hit) => {
              if (cancelled || !hit) return;
              setActiveScanEngine(hit.engine);

              const clean = extractCodePayload(hit.rawValue);
              const wallNow = Date.now();

              // Keep AR box tracking smoothly while the same code remains in front of camera
              if (
                trackedOverlayRef.current &&
                trackedOverlayRef.current.code === clean
              ) {
                trackedOverlayRef.current = {
                  ...trackedOverlayRef.current,
                  corners: hit.corners,
                  frameWidth: hit.frameWidth,
                  frameHeight: hit.frameHeight,
                  detectedAt: performance.now(),
                };
              }

              // Debounce action trigger for identical code within 1.6s
              if (
                clean === lastScannedCodeRef.current &&
                wallNow - lastScanTimestampRef.current < 1600
              ) {
                return;
              }

              lastScannedCodeRef.current = clean;
              lastScanTimestampRef.current = wallNow;
              setLastDetectedCode(clean);
              handleDecodedBarcode(hit.rawValue, hit);
            })
            .catch(() => {
              // ignore frame errors
            })
            .finally(() => {
              detectInFlightRef.current = false;
            });
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (hasRvfc && vWithRvfc && typeof vWithRvfc.cancelVideoFrameCallback === 'function') {
        vWithRvfc.cancelVideoFrameCallback(rvfcId);
      }
    };
  }, [isCameraActive, recordingState, handleDecodedBarcode]);

  // Manual / USB Laser Scanner Submit
  const handleManualScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualScanCode.trim()) return;
    handleDecodedBarcode(manualScanCode.trim());
    setManualScanCode('');
  };

  // Manual Toggle / Increment Checklist Item
  const handleManualToggleLine = (idx: number) => {
    if (!selectedOrder) return;
    const item = selectedOrder.items[idx];
    if (!item) return;
    const neededQty = Math.max(1, item.qty || 1);
    const curQty = checkedLineCounts[idx] || 0;
    const nextQty = curQty >= neededQty ? 0 : curQty + 1;

    const nextCounts = { ...checkedLineCounts, [idx]: nextQty };
    setCheckedLineCounts(nextCounts);
    checkedLineCountsRef.current = nextCounts;

    if (nextQty > curQty) {
      const nextTs = { ...lineVerifiedTimestamps, [idx]: recordingDuration };
      setLineVerifiedTimestamps(nextTs);
      lineVerifiedTimestampsRef.current = nextTs;
      playAudioCue('item_verified');
    }

    if (areAllLinesVerified(selectedOrder, nextCounts)) {
      setPackingStep('STEP_3_SEAL_BOX');
      packingStepRef.current = 'STEP_3_SEAL_BOX';
      playAudioCue('all_items_ready');
      showToast('สินค้าครบทุกชิ้นแล้ว พร้อมปิดกล่องพัสดุ');
    } else if (recordingState !== 'recorded') {
      setPackingStep('STEP_2_SCAN_ITEMS');
      packingStepRef.current = 'STEP_2_SCAN_ITEMS';
    }
  };

  // Add Extra Freebies / Stands from Visual Mini-Cards
  const handleConfirmAddExtraItems = async (
    pickedItems: Array<{ product: Product; qty: number }>
  ) => {
    if (!selectedOrder || pickedItems.length === 0) return;
    setIsSavingExtraItems(true);
    try {
      const appendItems = pickedItems.map(({ product, qty }) => ({
        product_id: product.id,
        sku: product.sku,
        name: product.name,
        stone_type: product.stone_type,
        qty,
        unit_price: 0,
        cost_price: Number(product.cost_price) || 0,
        is_freebie: true,
        r2_thumbnail_url: product.r2_thumbnail_url || null,
      }));

      const res = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedOrder.id,
          order_no: selectedOrder.order_no,
          appendItems,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'ไม่สามารถเพิ่มรายการลงบิลได้');
      }

      const data = await res.json();
      const updatedOrder: Order | undefined = data?.order;

      if (updatedOrder) {
        const startIdx = (selectedOrder.items || []).length;
        setSelectedOrder(updatedOrder);
        selectedOrderRef.current = updatedOrder;
        setOrders((prev) =>
          prev.map((o) =>
            o.id === updatedOrder.id || o.order_no === updatedOrder.order_no
              ? updatedOrder
              : o
          )
        );

        // Auto-mark newly added gifts/stands as packed at current timestamp
        const nextCounts = { ...checkedLineCountsRef.current };
        const nextTs = { ...lineVerifiedTimestampsRef.current };
        for (let i = startIdx; i < updatedOrder.items.length; i++) {
          nextCounts[i] = Math.max(1, updatedOrder.items[i].qty || 1);
          nextTs[i] = recordingDurationRef.current;
        }
        setCheckedLineCounts(nextCounts);
        checkedLineCountsRef.current = nextCounts;
        setLineVerifiedTimestamps(nextTs);
        lineVerifiedTimestampsRef.current = nextTs;
      }

      // Immediately update local stock counts
      setProducts((prev) =>
        prev.map((p) => {
          const hit = pickedItems.find((x) => x.product.id === p.id);
          if (!hit) return p;
          const nextQty = Math.max(0, (Number(p.qty_on_hand) || 0) - hit.qty);
          return {
            ...p,
            qty_on_hand: nextQty,
            status: nextQty === 0 ? 'SOLD' : 'AVAILABLE',
          };
        })
      );

      const totalCount = pickedItems.reduce((s, x) => s + x.qty, 0);
      const totalCost = pickedItems.reduce(
        (s, x) => s + (Number(x.product.cost_price) || 0) * x.qty,
        0
      );
      showToast(`เพิ่มลงกล่อง ${totalCount} ชิ้นแล้ว (ต้นทุนเพิ่ม +฿${totalCost.toFixed(2)})`);
    } catch (err: any) {
      setScanFeedback({
        tone: 'error',
        text: `เพิ่มของแถม/ขาตั้งไม่สำเร็จ: ${err?.message || ''}`,
      });
    } finally {
      setIsSavingExtraItems(false);
    }
  };

  // Remove an item from the active order & restore its stock cleanly
  const handleRemoveOrderItem = async (removeIdx: number) => {
    if (!selectedOrder || removingLineIdx !== null) return;
    const targetItem = selectedOrder.items[removeIdx];
    if (!targetItem) return;

    if (selectedOrder.items.length <= 1) {
      setScanFeedback({
        tone: 'warning',
        text: 'บิลนี้เหลือสินค้าเพียงรายการเดียว หากต้องการยกเลิกทั้งบิลกรุณาจัดการที่หน้าเปิดบิล',
      });
      return;
    }

    if (!confirm(`ยืนยันลบ "${targetItem.name} (${targetItem.sku})" ออกจากกล่องนี้และคืนสต็อก?`)) {
      return;
    }

    setRemovingLineIdx(removeIdx);
    try {
      const nextItems = selectedOrder.items.filter((_, idx) => idx !== removeIdx);
      const res = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedOrder.id,
          order_no: selectedOrder.order_no,
          replaceItems: nextItems,
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'ไม่สามารถลบรายการออกจากบิลได้');
      }

      const data = await res.json();
      const updatedOrder: Order =
        data?.order || {
          ...selectedOrder,
          items: nextItems,
        };

      setSelectedOrder(updatedOrder);
      selectedOrderRef.current = updatedOrder;
      setOrders((prev) =>
        prev.map((o) =>
          o.id === updatedOrder.id || o.order_no === updatedOrder.order_no ? updatedOrder : o
        )
      );

      // Restore local stock count immediately
      const restoreQty = Math.max(1, Number(targetItem.qty) || 1);
      setProducts((prev) =>
        prev.map((p) => {
          if (p.id !== targetItem.product_id && p.sku !== targetItem.sku) return p;
          const nextQty = (Number(p.qty_on_hand) || 0) + restoreQty;
          return {
            ...p,
            qty_on_hand: nextQty,
            status: nextQty > 0 ? 'AVAILABLE' : 'SOLD',
          };
        })
      );

      // Re-index checked counts & timestamps after removing `removeIdx`
      const nextCounts: Record<number, number> = {};
      const nextTs: Record<number, number> = {};
      Object.entries(checkedLineCountsRef.current).forEach(([k, val]) => {
        const i = Number(k);
        if (i < removeIdx) nextCounts[i] = val;
        else if (i > removeIdx) nextCounts[i - 1] = val;
      });
      Object.entries(lineVerifiedTimestampsRef.current).forEach(([k, val]) => {
        const i = Number(k);
        if (i < removeIdx) nextTs[i] = val;
        else if (i > removeIdx) nextTs[i - 1] = val;
      });
      setCheckedLineCounts(nextCounts);
      checkedLineCountsRef.current = nextCounts;
      setLineVerifiedTimestamps(nextTs);
      lineVerifiedTimestampsRef.current = nextTs;

      if (areAllLinesVerified(updatedOrder, nextCounts)) {
        setPackingStep('STEP_3_SEAL_BOX');
        packingStepRef.current = 'STEP_3_SEAL_BOX';
      }

      showToast(`ลบ ${targetItem.name} ออกจากบิลและคืนสต็อก +${restoreQty} แล้ว`);
    } catch (err: any) {
      setScanFeedback({
        tone: 'error',
        text: `ลบรายการไม่สำเร็จ: ${err?.message || ''}`,
      });
    } finally {
      setRemovingLineIdx(null);
    }
  };

  // Packaging Supplies Selection & Deduction
  const adjustPackagingQty = (productId: string, delta: number) => {
    setSelectedPackagingQtys((prev) => {
      const nextVal = Math.max(0, (prev[productId] || 0) + delta);
      const next = { ...prev };
      if (nextVal === 0) delete next[productId];
      else next[productId] = nextVal;
      return next;
    });
  };

  const toggleBoxSelection = (boxId: string) => {
    setSelectedPackagingQtys((prev) => {
      const next = { ...prev };
      const wasSelected = (next[boxId] || 0) > 0;
      for (const b of packagingBoxes) {
        delete next[b.id];
      }
      if (!wasSelected) {
        next[boxId] = 1;
      }
      return next;
    });
  };

  const selectedPackagingSummary = useMemo(() => {
    let count = 0;
    let totalCost = 0;
    const list: Array<{ productId: string; sku: string; name: string; qty: number }> = [];
    for (const [pid, qty] of Object.entries(selectedPackagingQtys)) {
      if (qty > 0) {
        const prod = packagingItems.find((p) => p.id === pid);
        if (prod) {
          count += qty;
          totalCost += (Number(prod.cost_price) || 0) * qty;
          list.push({ productId: prod.id, sku: prod.sku, name: prod.name, qty });
        }
      }
    }
    return { count, totalCost, list };
  }, [selectedPackagingQtys, packagingItems]);

  const deductSelectedPackaging = async (): Promise<boolean> => {
    if (packagingDeducted || selectedPackagingSummary.list.length === 0) return true;
    try {
      const res = await fetch('/api/packaging/deduct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNo: selectedOrder?.order_no || selectedSku || '',
          items: selectedPackagingSummary.list,
        }),
      });
      if (!res.ok) {
        showToast('ตัดสต็อกแพ็คเกจจิ้งไม่สำเร็จ กรุณาลองกดใหม่อีกครั้ง');
        return false;
      }
      const data = (await res.json()) as {
        deducted?: PackagingDeductItem[];
        totalPackagingCost?: number;
      };
      setPackagingDeducted(true);
      const deducted = data.deducted;
      if (Array.isArray(deducted) && deducted.length > 0) {
        setProducts((prev) =>
          prev.map((p) => {
            const hit = deducted.find((d) => d.productId === p.id);
            return hit
              ? {
                  ...p,
                  qty_on_hand: hit.newQty,
                  status: hit.newQty === 0 ? 'SOLD' : 'AVAILABLE',
                }
              : p;
          })
        );
      }
      return true;
    } catch {
      showToast('เครือข่ายขัดข้อง ไม่สามารถตัดสต็อกแพ็คเกจจิ้งได้');
      return false;
    }
  };

  // Finish Box & Seal
  const handleConfirmSealBox = async () => {
    if (isSealing || recordingState === 'recorded') return;
    setIsSealing(true);
    playAudioCue('box_sealed');
    await deductSelectedPackaging();
    const stopped = stopRecording();
    if (!stopped) {
      setIsSealing(false);
    }
  };

  // Save Tracking No & Actual Shipping Cost (Inline Validation — No alert())
  const handleSaveTrackingToOrder = async () => {
    if (!selectedOrder) return;
    const cleanTrack = trackingNo.trim() || null;
    if (cleanTrack) {
      const upper = cleanTrack.toUpperCase();
      const isInternalSku =
        products.some((p) => p.sku.toUpperCase() === upper) ||
        /^(GIFT|STN|PKG|INV|PROP)-/i.test(upper);
      if (isInternalSku) {
        setTrackingError(
          `"${cleanTrack}" เป็นรหัสสินค้าหรือเลขบิลภายในร้าน กรุณากรอกเลขพัสดุจากบริษัทขนส่ง`
        );
        return;
      }
    }
    setTrackingError(null);
    setIsSavingTracking(true);
    try {
      const shipCostNum = Math.max(0, parseFloat(shippingCostInput) || 0);
      const res = await fetch('/api/orders', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: selectedOrder.id,
          order_no: selectedOrder.order_no,
          tracking_no: cleanTrack,
          shipping_cost: shipCostNum,
          notes: packingNotes.trim() || selectedOrder.notes || null,
          status: cleanTrack ? 'SHIPPED' : selectedOrder.status,
        }),
      });
      if (!res.ok) {
        setTrackingError('ไม่สามารถบันทึกเลขพัสดุได้ กรุณาลองใหม่อีกครั้ง');
        return;
      }
      const data = await res.json().catch(() => ({}));
      const updatedOrd: Order | undefined = data?.order;
      setSelectedOrder((prev) =>
        updatedOrd ||
        (prev
          ? {
              ...prev,
              tracking_no: cleanTrack,
              shipping_cost: shipCostNum,
              status: cleanTrack ? 'SHIPPED' : prev.status,
            }
          : null)
      );
      setOrders((prev) =>
        prev.map((o) =>
          o.id === selectedOrder.id || o.order_no === selectedOrder.order_no
            ? updatedOrd || {
                ...o,
                tracking_no: cleanTrack,
                shipping_cost: shipCostNum,
                status: cleanTrack ? 'SHIPPED' : o.status,
              }
            : o
        )
      );
      showToast(
        cleanTrack
          ? `บันทึกเลขพัสดุ ${cleanTrack}${shipCostNum > 0 ? ` (ค่าส่ง ฿${shipCostNum})` : ''} เรียบร้อย`
          : 'บันทึกค่าส่งและหมายเหตุเรียบร้อย'
      );
    } catch {
      setTrackingError('เกิดข้อผิดพลาดในการเชื่อมต่อ ไม่สามารถบันทึกเลขพัสดุได้');
    } finally {
      setIsSavingTracking(false);
    }
  };

  // Reset for Next Parcel
  const handleReadyForNextParcel = () => {
    if (isUploading) return;
    if (recordedVideoUrl && recordedVideoUrl.startsWith('blob:')) {
      URL.revokeObjectURL(recordedVideoUrl);
    }
    setPackingStep('STEP_1_SCAN_ORDER');
    packingStepRef.current = 'STEP_1_SCAN_ORDER';
    setSelectedOrder(null);
    selectedOrderRef.current = null;
    setSelectedSku('');
    setTrackingNo('');
    setShippingCostInput('');
    setCustomerIg('');
    setPackingNotes('');
    setTrackingError(null);
    setScanFeedback(null);
    setCheckedLineCounts({});
    checkedLineCountsRef.current = {};
    setLineVerifiedTimestamps({});
    lineVerifiedTimestampsRef.current = {};
    setRecordedVideoUrl(null);
    setRecordedFileSizeMb(null);
    setUploadedPublicUrl(null);
    setUploadError(null);
    setRecordingState('idle');
    setRecordingDuration(0);
    recordingDurationRef.current = 0;
    recordedChunksRef.current = [];
    setPackagingDeducted(false);
    setLastDetectedCode(null);
    lastScannedCodeRef.current = '';
    lastScanTimestampRef.current = 0;
    trackedOverlayRef.current = null;

    const card = packagingItems.find(
      (p) => p.sku === 'PKG-CARD-001' && (p.qty_on_hand || 0) > 0
    );
    setSelectedPackagingQtys(card ? { [card.id]: 1 } : {});
    showToast('พร้อมแพ็กกล่องถัดไป นำใบปะหน้าพัสดุมาส่องกล้องได้เลย');
  };

  // Delete Packing Record (Also frees real storage on Cloudflare R2 + clears order link)
  const handleDeletePackingRecord = async (rec: PackingLog) => {
    if (!confirm(`ยืนยันลบคลิปแพ็คของ ${rec.order_no || rec.sku || 'รายการนี้'} (รวมถึงไฟล์บนคลาวด์)?`)) {
      return;
    }

    // 1. Delete actual video object from Cloudflare R2 to reclaim free storage quota
    if (rec.video_url && rec.video_url.startsWith('http')) {
      try {
        await fetch('/api/packing/video', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoUrl: rec.video_url }),
        });
      } catch {
        // continue cleaning order link & local list
      }
    }

    // 2. Clear packing_video_url on the Supabase order record
    if (rec.id.startsWith('cloud_') && (rec.order_id || rec.order_no)) {
      try {
        await fetch('/api/orders', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: rec.order_id,
            order_no: rec.order_no,
            packing_video_url: null,
          }),
        });
        setOrders((prev) =>
          prev.map((o) =>
            o.id === rec.order_id || o.order_no === rec.order_no
              ? { ...o, packing_video_url: null }
              : o
          )
        );
      } catch {
        // ignore
      }
    }

    setLocalPackingRecords((prev) => {
      const next = prev.filter(
        (r) => r.id !== rec.id && (!rec.order_no || r.order_no !== rec.order_no)
      );
      try {
        localStorage.setItem(LS_PACKING_RECORDS, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    showToast('ลบคลิปและคืนพื้นที่คลาวด์ R2 เรียบร้อยแล้ว');
  };

  // Download Recorded Video
  const handleDownloadVideo = () => {
    if (!recordedVideoUrl) return;
    const a = document.createElement('a');
    a.href = recordedVideoUrl;
    const cleanTrack = trackingNo ? trackingNo.replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const cleanOrder = selectedOrder?.order_no
      ? selectedOrder.order_no.replace(/[^a-zA-Z0-9_-]/g, '')
      : '';
    a.download = `PACK_${cleanTrack ? `${cleanTrack}_` : ''}${cleanOrder ? `${cleanOrder}_` : ''}${Date.now()}.webm`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('ดาวน์โหลดคลิปวิดีโอลงเครื่องแล้ว');
  };

  // Copy Customer IG Message (Never leak dead blob: URLs!)
  const handleCopyIgMessage = (rec?: PackingLog) => {
    const custName =
      rec?.customer_name ||
      selectedOrder?.customer_name ||
      (customerIg ? `@${customerIg.replace('@', '')}` : 'คุณลูกค้า');
    const stoneNames =
      rec?.product_name ||
      (selectedOrder
        ? selectedOrder.items.map((i) => `${i.name} (${i.sku})`).join(', ')
        : selectedSku || 'น้องหิน');
    const candidateUrl = rec?.video_url || uploadedPublicUrl || '';
    const safeVideoLink =
      candidateUrl && candidateUrl.startsWith('http')
        ? candidateUrl
        : '(แนบคลิปส่งในแชท)';
    const trackCode = rec?.tracking_no || trackingNo.trim();
    const trackStr = trackCode ? `เลขพัสดุ Tracking: ${trackCode}\n` : '';

    const text = `สวัสดีค่ะคุณ ${custName}
ทางร้าน Vivida Crystal แพ็กน้อง ${stoneNames} ให้เรียบร้อยแล้วนะคะ
ห่อบับเบิ้ลกันกระแทกอย่างหนาแน่นและตรวจเช็คความสมบูรณ์ก่อนลงกล่องเรียบร้อยค่ะ

คลิปวิดีโอตอนแพ็ก: ${safeVideoLink}
${trackStr}
ขอบคุณที่อุดหนุนและรับน้องไปดูแลนะคะ ขอให้น้องนำพาพลังงานดีๆ และความสุขมาให้ค่ะ`;

    navigator.clipboard.writeText(text);
    showToast('คัดลอกข้อความส่งลูกค้า IG เรียบร้อยแล้ว');
  };

  // Toggle Camera Facing / Device
  const toggleCameraFacing = () => {
    const next = cameraFacing === 'user' ? 'environment' : 'user';
    setCameraFacing(next);
    setSelectedDeviceId('auto');
    if (isCameraActive) startCamera(next, 'auto');
  };

  const handleSelectDevice = (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    if (typeof window !== 'undefined') {
      localStorage.setItem(LS_CAMERA_DEVICE_ID, deviceId);
    }
    startCamera(cameraFacing, deviceId);
  };

  const detectedIphoneDevice = useMemo(() => {
    return videoDevices.find((d) => isIphoneCameraDevice(d.label)) || null;
  }, [videoDevices]);

  const switchCameraSourceMode = useCallback(
    async (mode: CameraSourceMode) => {
      if (recordingState === 'recording') {
        showToast('กรุณาหยุดบันทึกคลิปก่อนสลับแหล่งกล้อง');
        return;
      }
      setCameraSourceMode(mode);
      if (typeof window !== 'undefined') {
        localStorage.setItem(LS_CAMERA_SOURCE_MODE, mode);
      }

      if (mode === 'wifi_remote') {
        startLiveReceiverMode(remoteRoomId);
        return;
      }

      stopRemoteCameraSession();

      if (mode === 'iphone_wired') {
        let devices = videoDevices;
        if (devices.length === 0 && navigator.mediaDevices?.enumerateDevices) {
          try {
            const all = await navigator.mediaDevices.enumerateDevices();
            devices = all.filter((d) => d.kind === 'videoinput');
            setVideoDevices(devices);
          } catch {
            // ignore
          }
        }
        const iphoneCam = devices.find((d) => isIphoneCameraDevice(d.label));
        if (iphoneCam) {
          setSelectedDeviceId(iphoneCam.deviceId);
          if (typeof window !== 'undefined') {
            localStorage.setItem(LS_CAMERA_DEVICE_ID, iphoneCam.deviceId);
          }
          await startCamera('environment', iphoneCam.deviceId);
          showToast(`เชื่อมต่อ ${iphoneCam.label || 'กล้อง iPhone'} แล้ว (1080p)`);
        } else {
          setSelectedDeviceId('auto');
          await startCamera('environment', 'auto');
          showToast(
            'ยังไม่พบชื่อกล้อง iPhone — หากใช้สาย/Continuity Camera ให้กดอนุญาตกล้องก่อนแล้วเลือกจากรายการตั้งค่า'
          );
        }
        return;
      }

      // mac_local
      const nonIphone = videoDevices.find((d) => !isIphoneCameraDevice(d.label));
      const targetId = nonIphone?.deviceId || 'auto';
      setSelectedDeviceId(targetId);
      if (typeof window !== 'undefined') {
        localStorage.setItem(LS_CAMERA_DEVICE_ID, targetId);
      }
      await startCamera('user', targetId);
    },
    [
      recordingState,
      remoteRoomId,
      showToast,
      startCamera,
      startLiveReceiverMode,
      stopRemoteCameraSession,
      videoDevices,
    ]
  );

  const handleChangeBitrate = (nextBitrate: number) => {
    setRecordBitrate(nextBitrate);
    if (typeof window !== 'undefined') {
      localStorage.setItem(LS_RECORD_BITRATE, String(nextBitrate));
    }
    showToast(
      nextBitrate === BITRATE_SHARP
        ? 'ตั้งค่าอัดคลิป: คมชัด 1.8 Mbps'
        : 'ตั้งค่าอัดคลิป: ประหยัดพื้นที่ 650 kbps'
    );
  };

  // Prevent accidental tab close while uploading video to Cloudflare R2
  useEffect(() => {
    if (!isUploading) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isUploading]);

  // Progress Computation (Quantity-Aware)
  const totalPiecesCount = useMemo(() => {
    if (!selectedOrder) return selectedSku ? 1 : 0;
    return selectedOrder.items.reduce((sum, it) => sum + Math.max(1, it.qty || 1), 0);
  }, [selectedOrder, selectedSku]);

  const verifiedPiecesCount = useMemo(() => {
    if (!selectedOrder) return selectedSku ? 1 : 0;
    return selectedOrder.items.reduce((sum, it, idx) => {
      const needed = Math.max(1, it.qty || 1);
      return sum + Math.min(needed, checkedLineCounts[idx] || 0);
    }, 0);
  }, [selectedOrder, selectedSku, checkedLineCounts]);

  const isAllItemsVerified =
    totalPiecesCount > 0 && verifiedPiecesCount >= totalPiecesCount;

  // Step 1 Quick Order Picker (Unpacked active orders sorted first)
  const packableOrders = useMemo(() => {
    const active = orders.filter(
      (o) => o.status !== 'OPEN_BOX' && o.status !== 'CANCELLED'
    );
    const q = orderSearchQuery.trim().toLowerCase();
    const filtered = q
      ? active.filter(
          (o) =>
            o.order_no.toLowerCase().includes(q) ||
            o.customer_name.toLowerCase().includes(q) ||
            (o.tracking_no || '').toLowerCase().includes(q) ||
            o.items.some((i) => i.sku.toLowerCase().includes(q) || i.name.toLowerCase().includes(q))
        )
      : active;

    return [...filtered].sort((a, b) => {
      const aPacked = Boolean(a.packing_video_url || a.status === 'SHIPPED') ? 1 : 0;
      const bPacked = Boolean(b.packing_video_url || b.status === 'SHIPPED') ? 1 : 0;
      if (aPacked !== bPacked) return aPacked - bPacked;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [orders, orderSearchQuery]);

  // Filtered History
  const filteredPackingRecords = useMemo(() => {
    if (!searchHistoryQuery.trim()) return packingRecords;
    const q = searchHistoryQuery.toLowerCase();
    return packingRecords.filter(
      (r) =>
        (r.tracking_no && r.tracking_no.toLowerCase().includes(q)) ||
        (r.order_no && r.order_no.toLowerCase().includes(q)) ||
        (r.sku && r.sku.toLowerCase().includes(q)) ||
        (r.customer_name && r.customer_name.toLowerCase().includes(q)) ||
        (r.product_name && r.product_name.toLowerCase().includes(q))
    );
  }, [packingRecords, searchHistoryQuery]);

  // Header live status pill
  const headerStatus = useMemo(() => {
    if (recordingState === 'recording') {
      return {
        dot: 'bg-rose-500 animate-pulse',
        text: `กำลังบันทึก ${formatTime(recordingDuration)}`,
        tone: 'border-rose-200 bg-rose-50 text-rose-800',
      };
    }
    if (isUploading) {
      return {
        dot: 'bg-amber-500 animate-pulse',
        text: 'กำลังอัปโหลดคลิปขึ้น R2...',
        tone: 'border-amber-200 bg-amber-50 text-amber-800',
      };
    }
    if (cameraError) {
      return {
        dot: 'bg-rose-500',
        text: 'กล้องมีปัญหา',
        tone: 'border-rose-200 bg-rose-50 text-rose-700',
      };
    }
    if (senderStatus === 'connected' || senderStatus === 'waiting' || senderStatus === 'connecting') {
      return {
        dot: senderStatus === 'connected' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500 animate-pulse',
        text: senderStatus === 'connected' ? 'กำลังส่งภาพสดขึ้น Mac' : 'รอ Mac รับสัญญาณ...',
        tone:
          senderStatus === 'connected'
            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
            : 'border-amber-200 bg-amber-50 text-amber-800',
      };
    }
    if (receiverStatus === 'waiting' || receiverStatus === 'connecting') {
      return {
        dot: 'bg-amber-500 animate-pulse',
        text: 'รอสัญญาณกล้องมือถือ...',
        tone: 'border-amber-200 bg-amber-50 text-amber-800',
      };
    }
    if (isRemoteCameraActive) {
      return {
        dot: 'bg-emerald-500',
        text: 'รับภาพสดจากมือถือแล้ว',
        tone: 'border-emerald-200 bg-emerald-50 text-emerald-800',
      };
    }
    if (isCameraActive) {
      return {
        dot: 'bg-emerald-500',
        text: autoScanEnabled ? 'AR สแกนพร้อมทำงาน' : 'กล้องเปิด (พักสแกน)',
        tone: 'border-zinc-200 bg-white text-zinc-700',
      };
    }
    return {
      dot: 'bg-zinc-400',
      text: 'ยังไม่เปิดกล้อง',
      tone: 'border-zinc-200 bg-white text-zinc-500',
    };
  }, [
    autoScanEnabled,
    cameraError,
    isCameraActive,
    isRemoteCameraActive,
    isUploading,
    receiverStatus,
    recordingDuration,
    recordingState,
    senderStatus,
  ]);

  return (
    <div className="min-h-screen bg-[#fafafa] flex flex-col md:pl-64 pb-24 md:pb-16 text-zinc-800 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-0">
      <Navbar />

      <main className="flex-1 max-w-7xl w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-6">
        {/* Header Bar */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-5 border-b border-zinc-200">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              บันทึกแพ็คของ &amp; สแกนบาร์โค้ด AR
            </h1>
            <p className="text-xs sm:text-sm text-zinc-500 mt-1">
              ตรวจจับบาร์โค้ดแบบเรียลไทม์บนหน้ากล้อง เช็กสินค้าลงกล่อง พร้อมบันทึกวิดีโอขึ้นคลาวด์แนบบิล
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Link
              href="/orders"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-700 text-xs font-medium transition"
            >
              <span>กลับหน้าเปิดบิล</span>
            </Link>
            <button
              type="button"
              onClick={() => setAutoScanEnabled((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition ${
                autoScanEnabled
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-600 border-zinc-200 hover:border-zinc-400'
              }`}
              title="เปิดหรือพักการตรวจจับบาร์โค้ดด้วยกล้อง"
            >
              <ScanLine className="w-3.5 h-3.5" />
              <span>{autoScanEnabled ? 'AR สแกนอัตโนมัติ' : 'พักสแกน AR'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              aria-label={soundEnabled ? 'ปิดเสียงสัญญาณ Beep' : 'เปิดเสียงสัญญาณ Beep'}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium transition ${
                soundEnabled
                  ? 'bg-white text-zinc-800 border-zinc-200 hover:border-zinc-400'
                  : 'bg-zinc-100 text-zinc-400 border-zinc-200'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundEnabled ? 'เสียงเปิด' : 'เสียงปิด'}</span>
            </button>

            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-medium tabular-nums ${headerStatus.tone}`}
            >
              <span className={`w-2 h-2 rounded-full ${headerStatus.dot}`} />
              <span>{headerStatus.text}</span>
            </span>
          </div>
        </header>

        {/* Device-Aware Mobile Banner: 1-Tap Switch to Dedicated Mobile Camera Sender */}
        {isMobileDevice && (
          <section
            aria-label="โหมดใช้งานบนมือถือ"
            className="rounded-2xl border border-zinc-900 bg-zinc-900 text-white p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-white/10 flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5 text-emerald-400" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-white">
                  เปิดจากมือถือ: เลือกส่งภาพขึ้น Mac หรือแพ็กบนเครื่องนี้
                </h2>
                <p className="text-xs text-zinc-300 mt-0.5 leading-relaxed">
                  หากใช้มือถือเป็นกล้องส่องกล่อง กดปุ่มขวาเพื่อส่งภาพ 1080p เข้าหน้าจอ Mac ทันที หรือเลื่อนลงเพื่อแพ็กจบในเครื่องนี้
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                stopCamera();
                router.push(
                  `/packing/camera?room=${encodeURIComponent(remoteRoomId)}&autostart=1`
                );
              }}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-xs flex items-center justify-center gap-2 shrink-0 transition"
            >
              <Video className="w-4 h-4" />
              <span>ส่งภาพสดขึ้น Mac</span>
            </button>
          </section>
        )}

        {/* 3-Step Workflow Rail */}
        <section
          aria-label="ขั้นตอนการแพ็คของ"
          className="grid grid-cols-1 sm:grid-cols-3 gap-3"
        >
          <div
            className={`px-4 py-3 rounded-2xl border transition flex items-center gap-3 ${
              packingStep === 'STEP_1_SCAN_ORDER'
                ? 'bg-zinc-900 text-white border-zinc-900'
                : selectedOrder || selectedSku
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-white text-zinc-500 border-zinc-200'
            }`}
          >
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center font-semibold text-xs shrink-0 tabular-nums ${
                packingStep === 'STEP_1_SCAN_ORDER'
                  ? 'bg-white text-zinc-900'
                  : selectedOrder || selectedSku
                  ? 'bg-emerald-600 text-white'
                  : 'bg-zinc-100 text-zinc-500'
              }`}
            >
              {selectedOrder || selectedSku ? <Check className="w-4 h-4 stroke-[2.5]" /> : '1'}
            </div>
            <div className="min-w-0">
              <span className="text-[11px] font-medium block opacity-75">สแกนใบปะหน้า</span>
              <span className="text-xs sm:text-sm font-semibold truncate block">
                {selectedOrder
                  ? `บิล ${selectedOrder.order_no}`
                  : selectedSku
                  ? `แพ็กด่วน ${selectedSku}`
                  : 'ส่อง QR / บาร์โค้ด หรือเลือกบิล'}
              </span>
            </div>
          </div>

          <div
            className={`px-4 py-3 rounded-2xl border transition flex items-center gap-3 ${
              packingStep === 'STEP_2_SCAN_ITEMS'
                ? 'bg-zinc-900 text-white border-zinc-900'
                : isAllItemsVerified && (selectedOrder || selectedSku)
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : 'bg-white text-zinc-500 border-zinc-200'
            }`}
          >
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center font-semibold text-xs shrink-0 tabular-nums ${
                packingStep === 'STEP_2_SCAN_ITEMS'
                  ? 'bg-white text-zinc-900'
                  : isAllItemsVerified && (selectedOrder || selectedSku)
                  ? 'bg-emerald-600 text-white'
                  : 'bg-zinc-100 text-zinc-500'
              }`}
            >
              {isAllItemsVerified && (selectedOrder || selectedSku) ? (
                <Check className="w-4 h-4 stroke-[2.5]" />
              ) : (
                '2'
              )}
            </div>
            <div className="min-w-0">
              <span className="text-[11px] font-medium block opacity-75">ตรวจสินค้าลงกล่อง</span>
              <span className="text-xs sm:text-sm font-semibold truncate block tabular-nums">
                ตรวจแล้ว {verifiedPiecesCount} / {totalPiecesCount} ชิ้น
              </span>
            </div>
          </div>

          <div
            className={`px-4 py-3 rounded-2xl border transition flex items-center gap-3 ${
              recordingState === 'recorded'
                ? 'bg-emerald-50 text-emerald-900 border-emerald-200'
                : packingStep === 'STEP_3_SEAL_BOX'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'bg-white text-zinc-500 border-zinc-200'
            }`}
          >
            <div
              className={`w-7 h-7 rounded-lg flex items-center justify-center font-semibold text-xs shrink-0 tabular-nums ${
                recordingState === 'recorded'
                  ? 'bg-emerald-600 text-white'
                  : packingStep === 'STEP_3_SEAL_BOX'
                  ? 'bg-white text-emerald-700'
                  : 'bg-zinc-100 text-zinc-500'
              }`}
            >
              {recordingState === 'recorded' ? <Check className="w-4 h-4 stroke-[2.5]" /> : '3'}
            </div>
            <div className="min-w-0">
              <span className="text-[11px] font-medium block opacity-75">ปิดกล่อง &amp; อัปโหลด</span>
              <span className="text-xs sm:text-sm font-semibold truncate block">
                {recordingState === 'recorded'
                  ? isUploading
                    ? 'กำลังอัปโหลดขึ้นคลาวด์...'
                    : 'บันทึกคลิปเสร็จสิ้น'
                  : 'ยืนยันปิดกล่องและตัดแพ็คเกจจิ้ง'}
              </span>
            </div>
          </div>
        </section>

        {/* Main Studio Split Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: PRECISION AR CAMERA STAGE (7/8 cols) */}
          <section className="lg:col-span-7 xl:col-span-8 bg-white rounded-2xl border border-zinc-200 p-4 sm:p-5 space-y-4">
            {/* Camera Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-100">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                    recordingState === 'recording'
                      ? 'bg-rose-500 animate-pulse'
                      : isCameraActive
                      ? 'bg-emerald-500'
                      : 'bg-zinc-300'
                  }`}
                />
                <h2 className="font-semibold text-sm text-zinc-900 truncate">
                  {recordingState === 'recorded'
                    ? 'ตัวอย่างคลิปที่บันทึกเสร็จแล้ว'
                    : isCameraActive
                    ? 'กล้องตรวจจับบาร์โค้ด AR'
                    : 'สตูดิโอกล้องแพ็คของ'}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {!isMobileDevice ? (
                  <div
                    role="group"
                    aria-label="เลือกแหล่งกล้อง"
                    className="inline-flex items-center p-0.5 rounded-xl border border-zinc-200 bg-zinc-100"
                  >
                    <button
                      type="button"
                      onClick={() => switchCameraSourceMode('iphone_wired')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                        cameraSourceMode === 'iphone_wired' && !isRemoteCameraActive
                          ? 'bg-white text-zinc-900 shadow-sm'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                      title="ใช้กล้อง iPhone ผ่านสาย USB หรือ Continuity Camera (ชัดสุด 1080p)"
                    >
                      <Smartphone className="w-3.5 h-3.5" />
                      <span>iPhone (สาย)</span>
                      {detectedIphoneDevice && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-emerald-500"
                          title={`พบ ${detectedIphoneDevice.label}`}
                        />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => switchCameraSourceMode('mac_local')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                        cameraSourceMode === 'mac_local' && !isRemoteCameraActive
                          ? 'bg-white text-zinc-900 shadow-sm'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                      title="ใช้กล้องในเครื่อง Mac หรือเว็บแคมหลัก"
                    >
                      <Monitor className="w-3.5 h-3.5" />
                      <span>กล้อง Mac</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => switchCameraSourceMode('wifi_remote')}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
                        cameraSourceMode === 'wifi_remote' || isRemoteCameraActive
                          ? 'bg-emerald-600 text-white shadow-sm'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                      title="รอรับภาพสดจากมือถือผ่าน Wi-Fi อัตโนมัติ"
                    >
                      <Wifi className="w-3.5 h-3.5" />
                      <span>
                        {isRemoteCameraActive
                          ? 'Wi-Fi เชื่อมแล้ว'
                          : receiverStatus === 'waiting' || receiverStatus === 'connecting'
                          ? 'รอสัญญาณ...'
                          : 'Wi-Fi มือถือ'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={toggleCameraFacing}
                    className="px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:border-zinc-400 flex items-center gap-1.5 transition"
                    title="สลับกล้องหน้า/หลัง"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>{cameraFacing === 'environment' ? 'กล้องหลัง' : 'กล้องหน้า'}</span>
                  </button>
                )}

                {/* Fullscreen Toggle */}
                <button
                  type="button"
                  onClick={() => setIsFullscreenStage(true)}
                  className="px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-800 hover:border-zinc-900 flex items-center gap-1.5 transition"
                  title="ขยายเต็มจอเพื่อให้มองเห็นบาร์โค้ดและหินชัดขึ้น"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>เต็มจอ</span>
                </button>

                {/* Collapsible Camera Settings Toggle */}
                <button
                  type="button"
                  onClick={() => setShowCameraSettings((v) => !v)}
                  aria-expanded={showCameraSettings}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 transition ${
                    showCameraSettings
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                  }`}
                  title="ตั้งค่ากล้อง ความคมชัดคลิป การหมุนภาพ และไมโครโฟน"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">ตั้งค่า</span>
                </button>
              </div>
            </div>

            {/* Collapsible Camera & Recording Settings Drawer */}
            {showCameraSettings && (
              <div className="p-3 rounded-xl border border-zinc-200 bg-zinc-50 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {videoDevices.length > 0 && !isRemoteCameraActive && (
                    <select
                      value={selectedDeviceId}
                      onChange={(e) => handleSelectDevice(e.target.value)}
                      aria-label="เลือกอุปกรณ์กล้อง"
                      className="max-w-[200px] px-2.5 py-1.5 rounded-lg border border-zinc-200 text-xs font-medium text-zinc-800 bg-white focus:outline-none focus:border-zinc-900"
                    >
                      <option value="auto">กล้องอัตโนมัติ</option>
                      {videoDevices.map((d, i) => (
                        <option key={d.deviceId || i} value={d.deviceId}>
                          {d.label || `กล้องตัวที่ ${i + 1}`}
                        </option>
                      ))}
                    </select>
                  )}

                  {!isRemoteCameraActive && isMobileDevice === false && (
                    <button
                      type="button"
                      onClick={toggleCameraFacing}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:border-zinc-400 flex items-center gap-1.5 transition"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>{cameraFacing === 'environment' ? 'กล้องหลัง' : 'กล้องหน้า'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      const nextAspect = aspectRatio === '16-9' ? '9-16' : '16-9';
                      setAspectRatio(nextAspect);
                      if (!isRemoteCameraActive && isCameraActive && recordingState !== 'recording') {
                        startCamera(cameraFacing, selectedDeviceId, isMicEnabled, nextAspect);
                      }
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:border-zinc-400 flex items-center gap-1.5 transition"
                  >
                    <Sliders className="w-3.5 h-3.5" />
                    <span>{aspectRatio === '16-9' ? 'แนวนอน 16:9' : 'แนวตั้ง 9:16'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setVideoRotation((prev) => (((prev + 90) % 360) as VideoRotationDeg))
                    }
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 transition ${
                      videoRotation !== 0
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                    }`}
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span className="tabular-nums">
                      {videoRotation === 0 ? 'หมุน 90°' : `หมุน ${videoRotation}°`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMirrorX((v) => !v)}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 transition ${
                      mirrorX
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                    }`}
                  >
                    <FlipHorizontal className="w-3.5 h-3.5" />
                    <span>สลับซ้าย-ขวา</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const nextMic = !isMicEnabled;
                      setIsMicEnabled(nextMic);
                      if (mediaStreamRef.current) {
                        mediaStreamRef.current.getAudioTracks().forEach((t) => {
                          t.enabled = nextMic;
                        });
                      }
                      if (!isRemoteCameraActive && isCameraActive && recordingState !== 'recording') {
                        startCamera(cameraFacing, selectedDeviceId, nextMic);
                      }
                    }}
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition ${
                      isMicEnabled
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400'
                    }`}
                  >
                    {isMicEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                    <span>{isMicEnabled ? 'ไมค์เปิด' : 'ไมค์ปิด'}</span>
                  </button>
                </div>

                {/* Recording Bitrate Selector */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-zinc-500">ความชัดคลิปอัด:</span>
                  <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => handleChangeBitrate(BITRATE_SHARP)}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                        recordBitrate === BITRATE_SHARP
                          ? 'bg-zinc-900 text-white'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                    >
                      คมชัด 1.8 Mbps
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangeBitrate(BITRATE_SAVER)}
                      className={`px-2 py-1 rounded-md text-[11px] font-medium transition ${
                        recordBitrate === BITRATE_SAVER
                          ? 'bg-zinc-900 text-white'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                    >
                      ประหยัด 650 kbps
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Live AR Viewfinder Container (Seamless Embedded <-> Split Fullscreen Theater) */}
            <div
              className={
                isFullscreenStage
                  ? 'fixed inset-0 z-50 bg-zinc-950 flex flex-col lg:flex-row overflow-hidden'
                  : `relative bg-zinc-950 rounded-2xl overflow-hidden flex items-center justify-center transition-all ${
                      aspectRatio === '16-9' ? 'aspect-video w-full' : 'aspect-[9/16] max-w-sm mx-auto'
                    }`
              }
            >
              {/* Camera Stage Pane (Never obscured by checklist) */}
              <div
                ref={stageContainerRef}
                className={
                  isFullscreenStage
                    ? 'relative flex-1 min-w-0 min-h-0 bg-black flex items-center justify-center overflow-hidden'
                    : 'relative w-full h-full flex items-center justify-center overflow-hidden'
                }
              >
                {recordingState === 'recorded' && recordedVideoUrl ? (
                  <video
                    src={recordedVideoUrl}
                    controls
                    autoPlay
                    playsInline
                    className="w-full h-full object-contain bg-black"
                  />
                ) : (
                  <>
                    {(() => {
                      const isSideways = videoRotation === 90 || videoRotation === 270;
                      const transformParts: string[] = [];
                      if (mirrorX) transformParts.push('scaleX(-1)');
                      if (videoRotation !== 0) transformParts.push(`rotate(${videoRotation}deg)`);
                      const videoTransform =
                        transformParts.length > 0 ? transformParts.join(' ') : undefined;
                      const sidewaysStyle: React.CSSProperties =
                        isSideways && stageSize.w > 0 && stageSize.h > 0
                          ? {
                              width: `${stageSize.h}px`,
                              height: `${stageSize.w}px`,
                              maxWidth: 'none',
                              maxHeight: 'none',
                              transform: videoTransform,
                            }
                          : { transform: videoTransform };

                      return (
                        <video
                          ref={videoPreviewRef}
                          autoPlay
                          playsInline
                          muted
                          style={sidewaysStyle}
                          className={`${
                            isSideways
                              ? 'object-contain shrink-0'
                              : isFullscreenStage
                              ? 'w-full h-full object-contain'
                              : 'w-full h-full object-cover'
                          } ${!isCameraActive ? 'hidden' : ''}`}
                        />
                      );
                    })()}

                    {/* Precision AR Canvas Overlay (Matches /measure RealtimeCameraScanner) */}
                    {isCameraActive && (
                      <canvas
                        ref={arOverlayCanvasRef}
                        className="absolute inset-0 w-full h-full pointer-events-none"
                      />
                    )}
                  </>
                )}

                {/* Camera Waiting / Error / Off State */}
                {!isCameraActive && recordingState !== 'recorded' && (
                  <div className="text-center p-6 space-y-4 max-w-md">
                    <div className="w-14 h-14 rounded-2xl bg-zinc-900 border border-zinc-800 mx-auto flex items-center justify-center text-zinc-300">
                      {receiverStatus === 'waiting' || receiverStatus === 'connecting' ? (
                        <Radio className="w-7 h-7 text-emerald-400 animate-pulse" />
                      ) : cameraError ? (
                        <AlertCircle className="w-7 h-7 text-rose-400" />
                      ) : (
                        <Camera className="w-7 h-7" />
                      )}
                    </div>
                    <div className="space-y-1.5">
                      <p className="text-sm font-semibold text-white">
                        {receiverStatus === 'waiting' || receiverStatus === 'connecting'
                          ? 'กำลังรอรับภาพสดจากกล้องมือถือ'
                          : cameraError
                          ? 'ไม่สามารถเปิดกล้องได้'
                          : 'กล้องยังไม่ได้เปิดใช้งาน'}
                      </p>
                      <p className="text-xs text-zinc-400 leading-relaxed">
                        {receiverStatus === 'waiting' || receiverStatus === 'connecting'
                          ? receiverMsg ||
                            'เปิดหน้าแพ็คของบนมือถือแล้วกด "ส่งวีดีโอสดขึ้น Mac" ภาพจะเชื่อมต่อทันที'
                          : cameraError ||
                            'เปิดกล้องในเครื่อง หรือกดรอรับภาพสดจากมือถือเพื่อตรวจจับบาร์โค้ด AR'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {receiverStatus === 'waiting' || receiverStatus === 'connecting' ? (
                        <button
                          type="button"
                          onClick={() => switchCameraSourceMode('mac_local')}
                          className="px-4 py-2 rounded-xl bg-zinc-800 text-zinc-100 border border-zinc-700 font-semibold text-xs hover:bg-zinc-700 transition flex items-center gap-1.5"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>สลับกลับกล้องเครื่องนี้</span>
                        </button>
                      ) : isMobileDevice ? (
                        <>
                          <button
                            type="button"
                            onClick={() => startCamera()}
                            className="px-4 py-2 rounded-xl bg-white text-zinc-900 font-semibold text-xs hover:bg-zinc-100 transition flex items-center gap-1.5"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>{cameraError ? 'ลองเปิดกล้องใหม่' : 'เปิดกล้องมือถือเครื่องนี้'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              stopCamera();
                              router.push(
                                `/packing/camera?room=${encodeURIComponent(remoteRoomId)}&autostart=1`
                              );
                            }}
                            className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold text-xs hover:bg-emerald-700 transition flex items-center gap-1.5"
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>ส่งภาพสดขึ้น Mac</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              switchCameraSourceMode(
                                detectedIphoneDevice ? 'iphone_wired' : 'mac_local'
                              )
                            }
                            className="px-4 py-2 rounded-xl bg-white text-zinc-900 font-semibold text-xs hover:bg-zinc-100 transition flex items-center gap-1.5"
                          >
                            <Camera className="w-3.5 h-3.5" />
                            <span>
                              {cameraError
                                ? 'ลองเปิดกล้องใหม่'
                                : detectedIphoneDevice
                                ? 'เปิดกล้อง iPhone (สาย)'
                                : 'เปิดกล้องสตูดิโอ'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => switchCameraSourceMode('wifi_remote')}
                            className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold text-xs hover:bg-emerald-700 transition flex items-center gap-1.5"
                          >
                            <Wifi className="w-3.5 h-3.5" />
                            <span>รับภาพไร้สาย (Wi-Fi)</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                {/* Minimal Telemetry HUD Overlays + Fullscreen Floating Controls */}
                {(isCameraActive || isFullscreenStage) && (
                  <div className="absolute inset-0 pointer-events-none p-3.5 flex flex-col justify-between select-none">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        {isCameraActive && recordingState !== 'recorded' && (
                          <div className="bg-zinc-950/75 backdrop-blur-sm px-2.5 py-1 rounded-lg border border-white/10 flex items-center gap-2 text-white tabular-nums">
                            <ScanLine className="w-3.5 h-3.5 text-emerald-400" />
                            <span className="text-[11px] font-medium tracking-tight">
                              AR · {activeScanEngine === 'native' ? 'Native' : 'ZXing'}
                            </span>
                            <span className="text-[11px] font-mono font-semibold text-emerald-400">
                              {liveFps} FPS
                            </span>
                            {videoResolution && (
                              <span className="text-[10px] font-mono text-zinc-300">
                                {videoResolution}
                              </span>
                            )}
                            {receiverStats && receiverStats.bitrateKbps > 0 && (
                              <span className="text-[10px] font-mono text-sky-300">
                                {(receiverStats.bitrateKbps / 1000).toFixed(1)} Mbps
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 pointer-events-auto">
                        {recordingState === 'recording' && (
                          <div className="bg-rose-600/95 px-2.5 py-1 rounded-lg text-white font-mono font-semibold text-xs flex items-center gap-1.5 tabular-nums">
                            <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                            <span>REC {formatTime(recordingDuration)}</span>
                          </div>
                        )}

                        {isFullscreenStage && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                setVideoRotation(
                                  (prev) => (((prev + 90) % 360) as VideoRotationDeg)
                                )
                              }
                              className="px-2.5 py-1.5 rounded-lg bg-zinc-900/85 hover:bg-zinc-800 text-white border border-white/15 text-xs font-medium flex items-center gap-1 transition"
                            >
                              <RotateCw className="w-3.5 h-3.5" />
                              <span>หมุน {videoRotation}°</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setMirrorX((v) => !v)}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1 transition ${
                                mirrorX
                                  ? 'bg-white text-zinc-900 border-white'
                                  : 'bg-zinc-900/85 hover:bg-zinc-800 text-white border-white/15'
                              }`}
                            >
                              <FlipHorizontal className="w-3.5 h-3.5" />
                              <span>สลับข้าง</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setIsFullscreenStage(false)}
                              className="px-3 py-1.5 rounded-lg bg-white text-zinc-900 hover:bg-zinc-100 text-xs font-semibold flex items-center gap-1.5 transition"
                            >
                              <Minimize2 className="w-3.5 h-3.5" />
                              <span>ย่อหน้าจอ</span>
                            </button>
                          </>
                        )}

                        {!isFullscreenStage && recordingState !== 'recorded' && (
                          <button
                            type="button"
                            onClick={() => setIsFullscreenStage(true)}
                            aria-label="ขยายกล้องเต็มจอ"
                            className="p-1.5 rounded-lg bg-zinc-950/75 hover:bg-zinc-900 text-white border border-white/15 transition"
                            title="ขยายเต็มจอ"
                          >
                            <Maximize2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {isCameraActive && recordingState !== 'recorded' && (
                      <div className="flex items-center justify-between gap-2">
                        <div className="bg-zinc-950/75 backdrop-blur-sm px-2.5 py-1 rounded-lg border border-white/10 text-zinc-200 text-[11px] font-mono truncate max-w-[70%]">
                          {lastDetectedCode
                            ? `ล่าสุด: ${lastDetectedCode}`
                            : autoScanEnabled
                            ? 'กำลังตรวจจับบาร์โค้ดในเฟรม...'
                            : 'พักการตรวจจับ AR'}
                        </div>

                        <div className="bg-zinc-950/75 backdrop-blur-sm px-2.5 py-1 rounded-lg border border-white/10 text-[10px] font-mono font-semibold text-emerald-400 shrink-0">
                          {autoScanEnabled ? 'AUTO AR' : 'PAUSED'}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Fullscreen Non-Blocking Side/Bottom Dock: รายการสินค้าในกล่องนี้ */}
              {isFullscreenStage && (
                <aside className="w-full lg:w-88 xl:w-96 shrink-0 bg-zinc-900 border-t lg:border-t-0 lg:border-l border-zinc-800 text-white flex flex-col max-h-[38vh] lg:max-h-full">
                  <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold text-white flex items-center gap-1.5">
                        <Package className="w-3.5 h-3.5 text-emerald-400" />
                        <span>รายการสินค้าในกล่องนี้</span>
                      </h3>
                      <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                        {selectedOrder
                          ? `${selectedOrder.order_no} · ${selectedOrder.customer_name}`
                          : selectedSku
                          ? `แพ็กด่วน ${selectedSku}`
                          : 'รอสแกนใบปะหน้า หรือเลือกบิล'}
                      </p>
                    </div>
                    {(selectedOrder || selectedSku) && (
                      <span
                        className={`text-[11px] font-semibold px-2 py-0.5 rounded-full tabular-nums shrink-0 ${
                          isAllItemsVerified
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                            : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        }`}
                      >
                        {verifiedPiecesCount}/{totalPiecesCount} ชิ้น
                      </span>
                    )}
                  </div>

                  {/* Quick USB / Manual Scan Bar inside Fullscreen */}
                  <form
                    onSubmit={handleManualScanSubmit}
                    className="px-3.5 py-2.5 border-b border-zinc-800/80 flex items-center gap-1.5 shrink-0"
                  >
                    <input
                      type="text"
                      value={manualScanCode}
                      onChange={(e) => setManualScanCode(e.target.value)}
                      placeholder={
                        packingStep === 'STEP_1_SCAN_ORDER'
                          ? 'ยิงบาร์โค้ดบิล INV-...'
                          : 'ยิงบาร์โค้ดหิน / ของแถม...'
                      }
                      className="flex-1 min-w-0 px-2.5 py-1.5 text-xs font-mono bg-zinc-950 border border-zinc-700 rounded-lg text-white placeholder:text-zinc-500 focus:outline-none focus:border-emerald-400"
                    />
                    <button
                      type="submit"
                      className="px-2.5 py-1.5 rounded-lg bg-white text-zinc-900 font-semibold text-xs shrink-0 hover:bg-zinc-200 transition"
                    >
                      ตกลง
                    </button>
                  </form>

                  {/* Scrollable Checklist or Order Picker */}
                  <div className="flex-1 overflow-y-auto p-3 space-y-2">
                    {selectedOrder ? (
                      selectedOrder.items.map((item, idx) => {
                        const neededQty = Math.max(1, item.qty || 1);
                        const checkedQty = checkedLineCounts[idx] || 0;
                        const isComplete = checkedQty >= neededQty;
                        const verifiedAtSec = lineVerifiedTimestamps[idx];
                        const matchedProd =
                          productBySkuOrId.get(item.product_id) ||
                          productBySkuOrId.get(item.sku.toLowerCase());
                        const thumbUrl = item.r2_thumbnail_url || matchedProd?.r2_thumbnail_url;

                        return (
                          <div
                            key={`fs_${item.product_id || item.sku}_${idx}`}
                            role="button"
                            tabIndex={0}
                            onClick={() => handleManualToggleLine(idx)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleManualToggleLine(idx);
                              }
                            }}
                            className={`w-full p-2 rounded-xl border text-left transition flex items-center justify-between gap-2 cursor-pointer ${
                              isComplete
                                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-100'
                                : checkedQty > 0
                                ? 'bg-amber-500/15 border-amber-500/50 text-amber-100'
                                : 'bg-zinc-950/60 border-zinc-800 hover:border-zinc-600 text-zinc-200'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <div className="w-9 h-9 rounded-lg bg-zinc-800 border border-zinc-700 overflow-hidden shrink-0 flex items-center justify-center relative">
                                {thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt={item.name}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Gem className="w-4 h-4 text-zinc-500" />
                                )}
                                {isComplete && (
                                  <span className="absolute inset-0 bg-emerald-600/75 flex items-center justify-center">
                                    <Check className="w-4 h-4 text-white stroke-[3]" />
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0">
                                <p className="text-xs font-medium truncate">{item.name}</p>
                                <div className="flex items-center gap-2 text-[10px] font-mono text-zinc-400">
                                  <span className="truncate">{item.sku}</span>
                                  {checkedQty > 0 && verifiedAtSec !== undefined && (
                                    <span className="text-emerald-400 tabular-nums">
                                      {formatTime(verifiedAtSec)}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span
                                className={`text-[11px] font-semibold tabular-nums ${
                                  isComplete ? 'text-emerald-400' : 'text-amber-300'
                                }`}
                              >
                                {neededQty > 1
                                  ? `${checkedQty}/${neededQty}`
                                  : isComplete
                                  ? 'ครบ'
                                  : 'รอ'}
                              </span>
                              <button
                                type="button"
                                disabled={removingLineIdx !== null}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleRemoveOrderItem(idx);
                                }}
                                aria-label={`ลบ ${item.name}`}
                                title="ลบรายการนี้ออกจากกล่อง"
                                className="p-1.5 rounded-lg text-zinc-500 hover:text-rose-400 hover:bg-rose-500/15 transition disabled:opacity-40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    ) : (
                      packableOrders.slice(0, 12).map((ord) => {
                        const totalQty = ord.items.reduce((s, i) => s + Math.max(1, i.qty || 1), 0);
                        return (
                          <button
                            key={`fs_ord_${ord.id}`}
                            type="button"
                            onClick={() => openOrderBoxAndStartRecording(ord)}
                            className="w-full p-2.5 rounded-xl bg-zinc-950/70 border border-zinc-800 hover:border-emerald-400 text-left transition flex items-center justify-between gap-2"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-mono font-semibold text-white truncate">
                                {ord.order_no}
                              </p>
                              <p className="text-[11px] text-zinc-400 truncate">
                                {ord.customer_name}
                              </p>
                            </div>
                            <span className="text-[11px] font-medium text-emerald-400 tabular-nums shrink-0">
                              {totalQty} ชิ้น
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {/* Fullscreen Seal Box Action Footer */}
                  {selectedOrder && (
                    <div className="p-3 border-t border-zinc-800 shrink-0">
                      {packingStep === 'STEP_3_SEAL_BOX' && recordingState === 'recording' ? (
                        <button
                          type="button"
                          disabled={isSealing}
                          onClick={() => {
                            handleConfirmSealBox();
                            setIsFullscreenStage(false);
                          }}
                          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                        >
                          <CheckCheck className="w-4 h-4" />
                          <span>ยืนยันปิดกล่อง &amp; อัปโหลดคลิป</span>
                        </button>
                      ) : (
                        <div className="text-[11px] text-zinc-400 text-center tabular-nums">
                          เหลืออีก {Math.max(0, totalPiecesCount - verifiedPiecesCount)} ชิ้นเพื่อปลดล็อคปิดกล่อง
                        </div>
                      )}
                    </div>
                  )}
                </aside>
              )}
            </div>

            {/* Live Mobile Broadcast Banner */}
            {senderStatus !== 'idle' && (
              <div
                role="status"
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
                  senderStatus === 'connected'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50 border-amber-200 text-amber-900'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Radio
                    className={`w-4 h-4 shrink-0 ${
                      senderStatus === 'connected' ? 'text-emerald-600' : 'text-amber-600 animate-pulse'
                    }`}
                  />
                  <span className="truncate">
                    {senderMsg || `กำลังส่งภาพสดเข้าห้อง ${remoteRoomId}`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={toggleLiveSenderMode}
                  className="px-2.5 py-1 rounded-lg bg-white border border-zinc-200 text-zinc-700 hover:text-zinc-900 text-[11px] font-semibold shrink-0"
                >
                  หยุดส่ง
                </button>
              </div>
            )}

            {/* Inline Scan / Upload Feedback Strip */}
            {(scanFeedback || uploadError || isUploading) && (
              <div
                role="status"
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
                  isUploading
                    ? 'bg-amber-50 border-amber-200 text-amber-900'
                    : uploadError || scanFeedback?.tone === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : scanFeedback?.tone === 'warning'
                    ? 'bg-amber-50 border-amber-200 text-amber-800'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  {isUploading ? (
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  ) : uploadError || scanFeedback?.tone === 'error' ? (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  )}
                  <span className="truncate">
                    {isUploading
                      ? 'กำลังอัปโหลดคลิปแพ็กของขึ้น Cloudflare R2 กรุณารอสักครู่...'
                      : uploadError || scanFeedback?.text}
                  </span>
                </div>
                {!isUploading && (
                  <button
                    type="button"
                    onClick={() => {
                      setScanFeedback(null);
                      setUploadError(null);
                    }}
                    aria-label="ปิดข้อความแจ้งเตือน"
                    className="p-0.5 rounded hover:bg-black/5 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Studio Action Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-zinc-100">
              <div className="flex items-center gap-2 flex-wrap">
                {recordingState === 'recorded' && (
                  <>
                    <button
                      type="button"
                      disabled={isUploading}
                      onClick={handleReadyForNextParcel}
                      className="px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-semibold text-xs sm:text-sm transition flex items-center gap-2 disabled:opacity-50"
                    >
                      {isUploading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Box className="w-4 h-4" />
                      )}
                      <span>{isUploading ? 'กำลังอัปโหลด...' : 'พร้อมแพ็กกล่องถัดไป'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleDownloadVideo}
                      className="px-3 py-2.5 rounded-xl bg-white border border-zinc-200 text-zinc-700 hover:border-zinc-400 text-xs font-medium transition flex items-center gap-1.5 tabular-nums"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>
                        ดาวน์โหลดคลิป{recordedFileSizeMb !== null ? ` (${recordedFileSizeMb} MB)` : ''}
                      </span>
                    </button>
                  </>
                )}

                {recordingState === 'recording' && packingStep !== 'STEP_3_SEAL_BOX' && (
                  <div className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700 bg-zinc-100 px-3 py-2 rounded-xl">
                    <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                    <span>สแกนสินค้าให้ครบทุกชิ้นเพื่อปลดล็อคปุ่มปิดกล่อง</span>
                  </div>
                )}

                {recordingState === 'idle' && (
                  <span className="text-xs text-zinc-500">
                    ส่องบาร์โค้ดใบปะหน้าหรือเลือกบิลทางขวาเพื่อเริ่มบันทึกอัตโนมัติ
                  </span>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleCopyIgMessage()}
                disabled={!selectedOrder && !selectedSku && !recordedVideoUrl}
                className="px-3.5 py-2.5 rounded-xl bg-white border border-zinc-200 hover:border-zinc-900 text-zinc-800 font-medium text-xs transition flex items-center gap-1.5 ml-auto disabled:opacity-40"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>คัดลอกข้อความส่ง IG</span>
              </button>
            </div>
          </section>

          {/* RIGHT: ACTIVE PARCEL WORKBENCH (5/4 cols) */}
          <aside className="lg:col-span-5 xl:col-span-4 space-y-4">
            <div className="bg-white rounded-2xl border border-zinc-200 p-4 sm:p-5 space-y-4">
              {/* Workbench Header */}
              <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
                <div className="min-w-0">
                  <h3 className="font-semibold text-sm text-zinc-900 flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-zinc-600" />
                    <span>รายการสินค้าในกล่องนี้</span>
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5 truncate">
                    {selectedOrder
                      ? `ออเดอร์ ${selectedOrder.order_no}`
                      : selectedSku
                      ? `แพ็กด่วน ${selectedSku}`
                      : 'รอสแกนหรือเลือกบิล'}
                  </p>
                </div>

                {(selectedOrder || selectedSku) && (
                  <span
                    className={`text-xs font-semibold px-2.5 py-1 rounded-full border tabular-nums shrink-0 ${
                      isAllItemsVerified
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                        : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}
                  >
                    {verifiedPiecesCount} / {totalPiecesCount} ชิ้น
                  </span>
                )}
              </div>

              {/* USB Barcode Gun / Manual Code Input */}
              <form onSubmit={handleManualScanSubmit} className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Barcode className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={manualScanCode}
                    onChange={(e) => setManualScanCode(e.target.value)}
                    placeholder={
                      packingStep === 'STEP_1_SCAN_ORDER'
                        ? 'ยิงบาร์โค้ด หรือพิมพ์รหัสบิล INV-...'
                        : packingStep === 'STEP_2_SCAN_ITEMS'
                        ? 'ยิงบาร์โค้ดหิน / ของแถม เพื่อเช็ก'
                        : 'ยิงบาร์โค้ดเลขพัสดุขนส่ง...'
                    }
                    className="w-full pl-9 pr-3 py-2 text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-medium text-xs shrink-0 transition"
                >
                  ตกลง
                </button>
              </form>

              {/* STEP 1: Searchable Order Picker List */}
              {!selectedOrder && !selectedSku && packingStep === 'STEP_1_SCAN_ORDER' && (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={orderSearchQuery}
                      onChange={(e) => setOrderSearchQuery(e.target.value)}
                      placeholder="ค้นหาบิล ชื่อลูกค้า หรือ SKU เพื่อเลือกแพ็ก..."
                      className="w-full pl-8 pr-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                    />
                  </div>

                  {loading ? (
                    <div className="py-8 text-center text-xs text-zinc-400 flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>กำลังโหลดรายการบิล...</span>
                    </div>
                  ) : packableOrders.length === 0 ? (
                    <div className="py-8 text-center text-xs text-zinc-400 bg-zinc-50 rounded-xl border border-dashed border-zinc-200">
                      ไม่พบบิลที่พร้อมแพ็ค
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[420px] overflow-y-auto pr-0.5">
                      {packableOrders.slice(0, 25).map((ord) => {
                        const isPacked = Boolean(ord.packing_video_url || ord.status === 'SHIPPED');
                        const totalQty = ord.items.reduce((s, i) => s + Math.max(1, i.qty || 1), 0);
                        const thumbs = ord.items
                          .map((i) => i.r2_thumbnail_url || productBySkuOrId.get(i.sku.toLowerCase())?.r2_thumbnail_url)
                          .filter(Boolean) as string[];
                        return (
                          <button
                            key={ord.id}
                            type="button"
                            onClick={() => openOrderBoxAndStartRecording(ord)}
                            className="w-full p-3 rounded-xl border border-zinc-200 bg-white hover:border-zinc-900 text-left transition flex items-center justify-between gap-3 group"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-10 h-10 rounded-lg bg-zinc-100 border border-zinc-200 overflow-hidden shrink-0 flex items-center justify-center">
                                {thumbs[0] ? (
                                  <img
                                    src={thumbs[0]}
                                    alt={ord.order_no}
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <Package className="w-4 h-4 text-zinc-400" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-mono font-semibold text-zinc-900 truncate">
                                    {ord.order_no}
                                  </span>
                                  {isPacked && (
                                    <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                      แพ็กแล้ว
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-zinc-600 truncate mt-0.5">
                                  {ord.customer_name}
                                </p>
                              </div>
                            </div>

                            <div className="text-right shrink-0">
                              <span className="text-[11px] font-semibold text-zinc-700 tabular-nums block">
                                {totalQty} ชิ้น
                              </span>
                              <span className="text-[10px] text-zinc-400 group-hover:text-zinc-900 transition">
                                เริ่มแพ็ก
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2 & 3: Active Order Checklist + Visual Mini-Cards */}
              {selectedOrder && (
                <div className="space-y-4">
                  {/* Customer Strip */}
                  <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-zinc-900">
                        {selectedOrder.order_no}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLabelModalOrder(selectedOrder)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-zinc-200 hover:border-zinc-400 text-zinc-700 font-medium text-[11px] transition"
                        >
                          <QrCode className="w-3 h-3" />
                          <span>ใบปะหน้า</span>
                        </button>
                        <span className="text-[10px] font-medium text-zinc-600 bg-zinc-200/70 px-1.5 py-0.5 rounded">
                          {selectedOrder.channel}
                        </span>
                      </div>
                    </div>
                    <p className="text-zinc-800 font-medium">{selectedOrder.customer_name}</p>
                    {selectedOrder.customer_phone && (
                      <p className="text-zinc-500 text-[11px] tabular-nums">
                        โทร {selectedOrder.customer_phone}
                      </p>
                    )}
                  </div>

                  {/* Guided Items Checklist (With Product Photos & Multi-Qty Support) */}
                  <div className="space-y-2">
                    <span className="text-[11px] font-medium text-zinc-500 block">
                      ส่องบาร์โค้ดทีละชิ้น หรือแตะที่รายการเพื่อยืนยันด้วยตนเอง
                    </span>

                    {selectedOrder.items.map((item, idx) => {
                      const neededQty = Math.max(1, item.qty || 1);
                      const checkedQty = checkedLineCounts[idx] || 0;
                      const isComplete = checkedQty >= neededQty;
                      const verifiedAtSec = lineVerifiedTimestamps[idx];
                      const matchedProd =
                        productBySkuOrId.get(item.product_id) ||
                        productBySkuOrId.get(item.sku.toLowerCase());
                      const thumbUrl = item.r2_thumbnail_url || matchedProd?.r2_thumbnail_url;
                      const isGift = Boolean(item.is_freebie || item.sku?.startsWith('GIFT'));
                      const isStand = Boolean(item.sku?.startsWith('STN-'));

                      return (
                        <div
                          key={`${item.product_id || item.sku}_${idx}`}
                          role="button"
                          tabIndex={0}
                          onClick={() => handleManualToggleLine(idx)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleManualToggleLine(idx);
                            }
                          }}
                          className={`w-full p-2.5 rounded-xl border transition flex items-center justify-between gap-2 text-left cursor-pointer ${
                            isComplete
                              ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
                              : checkedQty > 0
                              ? 'bg-amber-50/50 border-amber-300 text-zinc-900'
                              : 'bg-white border-zinc-200 hover:border-zinc-400 text-zinc-800'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-10 h-10 rounded-lg bg-zinc-100 border border-zinc-200 overflow-hidden shrink-0 flex items-center justify-center relative">
                              {thumbUrl ? (
                                <img
                                  src={thumbUrl}
                                  alt={item.name}
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                              ) : isStand ? (
                                <Layers className="w-4 h-4 text-zinc-400" />
                              ) : isGift ? (
                                <Gift className="w-4 h-4 text-zinc-400" />
                              ) : (
                                <Gem className="w-4 h-4 text-zinc-400" />
                              )}
                              {isComplete && (
                                <span className="absolute inset-0 bg-emerald-600/75 flex items-center justify-center">
                                  <Check className="w-4 h-4 text-white stroke-[3]" />
                                </span>
                              )}
                            </div>

                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-semibold text-xs truncate">{item.name}</span>
                                {isGift && (
                                  <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-800">
                                    ของแถม
                                  </span>
                                )}
                                {isStand && (
                                  <span className="text-[10px] font-medium px-1.5 py-0.2 rounded bg-zinc-200 text-zinc-800">
                                    ขาตั้ง
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[10px] font-mono text-zinc-500">
                                  {item.sku}
                                </span>
                                {checkedQty > 0 && verifiedAtSec !== undefined && (
                                  <span className="text-[10px] font-mono font-medium text-emerald-700 tabular-nums">
                                    {formatTime(verifiedAtSec)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 text-right tabular-nums">
                            {neededQty > 1 ? (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                  isComplete
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-zinc-100 text-zinc-700'
                                }`}
                              >
                                {checkedQty}/{neededQty}
                              </span>
                            ) : isComplete ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>ครบ</span>
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-amber-700">
                                รอสแกน
                              </span>
                            )}

                            <button
                              type="button"
                              disabled={removingLineIdx !== null}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRemoveOrderItem(idx);
                              }}
                              aria-label={`ลบ ${item.name}`}
                              title="ลบรายการนี้ออกจากกล่องและคืนสต็อก"
                              className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition disabled:opacity-40"
                            >
                              {removingLineIdx === idx ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Extra Freebies & Stands Visual Mini-Cards */}
                  <ExtraItemsCardPicker
                    orderNo={selectedOrder.order_no}
                    orderTotalCost={selectedOrder.total_cost || 0}
                    catalog={extraCatalog}
                    allProducts={products}
                    isSaving={isSavingExtraItems}
                    onConfirmAdd={handleConfirmAddExtraItems}
                  />

                  {/* Packaging Supplies Visual Mini-Cards */}
                  {packagingItems.length > 0 && (
                    <PackagingCardsPicker
                      boxes={packagingBoxes}
                      accessories={packagingAccessories}
                      selectedQtys={selectedPackagingQtys}
                      selectedCount={selectedPackagingSummary.count}
                      selectedTotalCost={selectedPackagingSummary.totalCost}
                      deducted={packagingDeducted}
                      onToggleBox={toggleBoxSelection}
                      onAdjustAccessory={adjustPackagingQty}
                    />
                  )}

                  {/* Tracking Number, Shipping Cost & Packing Notes */}
                  <div className="p-3.5 rounded-2xl bg-zinc-50/70 border border-zinc-200 space-y-2.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-zinc-900 flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-zinc-500" />
                        <span>เลขพัสดุ &amp; ค่าส่งจริง</span>
                      </span>
                      <span className="text-[11px] text-zinc-400">กรอกตอนนี้หรือทีหลังได้</span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={trackingNo}
                        onChange={(e) => {
                          setTrackingNo(e.target.value);
                          if (trackingError) setTrackingError(null);
                        }}
                        aria-invalid={Boolean(trackingError)}
                        aria-describedby={trackingError ? 'tracking-input-error' : undefined}
                        placeholder="เลขพัสดุขนส่ง..."
                        className={`flex-1 min-w-0 px-3 py-1.5 text-xs font-mono bg-white border rounded-xl focus:outline-none ${
                          trackingError
                            ? 'border-rose-400 focus:border-rose-600'
                            : 'border-zinc-200 focus:border-zinc-900'
                        }`}
                      />
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={shippingCostInput}
                        onChange={(e) => setShippingCostInput(e.target.value)}
                        placeholder="ค่าส่ง ฿"
                        className="w-20 px-2.5 py-1.5 text-xs font-medium bg-white border border-zinc-200 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={handleSaveTrackingToOrder}
                        disabled={isSavingTracking}
                        className="px-3 py-1.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-medium text-xs shrink-0 transition disabled:opacity-50"
                      >
                        {isSavingTracking ? '...' : 'บันทึก'}
                      </button>
                    </div>

                    {trackingError && (
                      <p
                        id="tracking-input-error"
                        role="alert"
                        className="text-[11px] text-rose-600 font-medium"
                      >
                        {trackingError}
                      </p>
                    )}

                    <div className="relative">
                      <StickyNote className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        value={packingNotes}
                        onChange={(e) => setPackingNotes(e.target.value)}
                        placeholder="หมายเหตุการแพ็ก (เช่น ห่อสองชั้น / ใส่การ์ดพิเศษ)..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-zinc-200 rounded-xl focus:outline-none focus:border-zinc-900"
                      />
                    </div>
                  </div>

                  {/* STEP 3 ACTION PANEL */}
                  {recordingState === 'recorded' ? (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3">
                      <div className="flex items-center gap-2 text-emerald-900 font-semibold text-xs">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>
                          {isUploading
                            ? 'ปิดกล่องแล้ว กำลังอัปโหลดคลิปขึ้นคลาวด์...'
                            : uploadedPublicUrl
                            ? 'บันทึกคลิปและซิงก์เข้าบิลเรียบร้อยแล้ว'
                            : 'อัดคลิปเสร็จแล้ว (เก็บไว้ในเครื่องชั่วคราว)'}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isUploading}
                        onClick={handleReadyForNextParcel}
                        className="w-full py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-semibold text-xs transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        {isUploading ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Box className="w-4 h-4" />
                        )}
                        <span>{isUploading ? 'รออัปโหลดให้เสร็จ...' : 'พร้อมแพ็กกล่องถัดไป'}</span>
                      </button>
                    </div>
                  ) : packingStep === 'STEP_3_SEAL_BOX' ? (
                    <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-300 space-y-3">
                      <div className="flex items-center gap-2 text-emerald-950 font-semibold text-xs">
                        <CheckCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>สินค้าครบทุกชิ้นแล้ว พร้อมปิดกล่องพัสดุ</span>
                      </div>
                      <p className="text-[11px] text-emerald-800 leading-relaxed">
                        พันบับเบิ้ลและปิดเทปกล่องหน้ากล้องให้เรียบร้อย จากนั้นกดยืนยันเพื่อหยุดอัด อัปโหลดคลิปขึ้น R2 และตัดสต็อกแพ็คเกจจิ้ง
                      </p>
                      <button
                        type="button"
                        disabled={isSealing}
                        onClick={handleConfirmSealBox}
                        className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm transition flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        {isSealing ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <CheckCheck className="w-4 h-4" />
                        )}
                        <span>{isSealing ? 'กำลังปิดกล่อง...' : 'ยืนยันปิดกล่อง & อัปโหลดคลิป'}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 text-xs text-zinc-500 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-zinc-400 shrink-0" />
                      <span className="tabular-nums">
                        เหลืออีก {Math.max(0, totalPiecesCount - verifiedPiecesCount)} ชิ้น เพื่อปลดล็อคปุ่มปิดกล่อง
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Quick Pack Single Stone Seal Panel */}
              {!selectedOrder && selectedSku && (
                <div className="space-y-3">
                  {packagingItems.length > 0 && (
                    <PackagingCardsPicker
                      boxes={packagingBoxes}
                      accessories={packagingAccessories}
                      selectedQtys={selectedPackagingQtys}
                      selectedCount={selectedPackagingSummary.count}
                      selectedTotalCost={selectedPackagingSummary.totalCost}
                      deducted={packagingDeducted}
                      onToggleBox={toggleBoxSelection}
                      onAdjustAccessory={adjustPackagingQty}
                    />
                  )}
                  {recordingState === 'recording' ? (
                    <button
                      type="button"
                      disabled={isSealing}
                      onClick={handleConfirmSealBox}
                      className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm transition flex items-center justify-center gap-1.5"
                    >
                      <CheckCheck className="w-4 h-4" />
                      <span>ยืนยันปิดกล่อง &amp; หยุดบันทึก</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isUploading}
                      onClick={handleReadyForNextParcel}
                      className="w-full py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white font-semibold text-xs transition"
                    >
                      พร้อมแพ็กกล่องถัดไป
                    </button>
                  )}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Packing Video Archive */}
        <section className="bg-white rounded-2xl border border-zinc-200 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-zinc-100">
            <div>
              <h2 className="font-semibold text-base text-zinc-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-zinc-500" />
                <span>คลังประวัติวิดีโอแพ็คของ</span>
                <span className="text-xs font-medium text-zinc-500 tabular-nums">
                  ({packingRecords.length})
                </span>
              </h2>
              <p className="text-xs text-zinc-500 mt-0.5">
                ค้นหาหลักฐานการแพ็กด้วยเลข Tracking, รหัสบิล, SKU หรือชื่อลูกค้า
              </p>
            </div>

            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="ค้นหาเลข Tracking, รหัสบิล หรือชื่อลูกค้า..."
                value={searchHistoryQuery}
                onChange={(e) => setSearchHistoryQuery(e.target.value)}
                className="w-full pl-10 pr-8 py-2 text-xs sm:text-sm bg-zinc-50 border border-zinc-200 rounded-xl outline-none focus:bg-white focus:border-zinc-900"
              />
              {searchHistoryQuery && (
                <button
                  type="button"
                  onClick={() => setSearchHistoryQuery('')}
                  aria-label="ล้างคำค้นหาประวัติ"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {filteredPackingRecords.length === 0 ? (
            <div className="text-center py-12 text-zinc-400 space-y-2">
              <Package className="w-9 h-9 mx-auto text-zinc-300 stroke-[1.5]" />
              <p className="text-sm font-medium text-zinc-600">
                {searchHistoryQuery
                  ? `ไม่พบคลิปที่ตรงกับ "${searchHistoryQuery}"`
                  : 'ยังไม่มีคลิปบันทึกการแพ็กในระบบ'}
              </p>
              <p className="text-xs text-zinc-400">
                เมื่อแพ็กของและปิดกล่องเสร็จ รายการคลิปจะแสดงที่นี่ทันที
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredPackingRecords.map((rec) => {
                const trackUpper = (rec.tracking_no || '').toUpperCase();
                const isValidTracking =
                  Boolean(rec.tracking_no) && !/^(GIFT|STN|PKG|INV|PROP)-/.test(trackUpper);
                const isCloud = rec.video_url.startsWith('http');
                return (
                  <div
                    key={rec.id}
                    className="p-4 rounded-2xl bg-white border border-zinc-200 hover:border-zinc-400 transition space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-zinc-900 bg-zinc-100 px-2.5 py-1 rounded-lg">
                          {rec.order_no || rec.sku || 'PACK'}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {rec.duration_seconds > 0 && (
                            <span className="text-[10px] font-mono text-zinc-500 bg-zinc-100 px-1.5 py-0.5 rounded tabular-nums">
                              {formatTime(rec.duration_seconds)}
                            </span>
                          )}
                          <span
                            className={`inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded ${
                              isCloud
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-amber-50 text-amber-700'
                            }`}
                            title={
                              isCloud
                                ? 'เก็บอยู่บน Cloudflare R2'
                                : 'ไฟล์ชั่วคราวในเบราว์เซอร์ ยังไม่ขึ้นคลาวด์'
                            }
                          >
                            {isCloud ? (
                              <Cloud className="w-3 h-3" />
                            ) : (
                              <CloudOff className="w-3 h-3" />
                            )}
                            <span>{isCloud ? 'R2' : 'Local'}</span>
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 font-mono min-w-0">
                          <Truck className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                          {isValidTracking ? (
                            <span className="font-medium text-emerald-700 truncate">
                              {rec.tracking_no}
                            </span>
                          ) : (
                            <span className="text-zinc-400">ยังไม่ระบุเลขพัสดุ</span>
                          )}
                        </div>
                        <span className="text-zinc-400 shrink-0 tabular-nums">
                          {new Date(rec.packed_at).toLocaleString('th-TH', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div className="text-xs space-y-0.5 pt-1">
                        <p className="font-medium text-zinc-900 truncate">{rec.product_name}</p>
                        <p className="text-zinc-500 truncate">
                          ผู้รับ: <span className="text-zinc-700">{rec.customer_name}</span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-3 border-t border-zinc-100">
                      <button
                        type="button"
                        onClick={() => setPreviewVideoModalUrl(rec.video_url)}
                        className="flex-1 py-2 rounded-xl bg-zinc-900 text-white font-medium text-xs hover:bg-zinc-800 transition flex items-center justify-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>ดูคลิป</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleCopyIgMessage(rec)}
                        className="p-2 rounded-xl bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:border-zinc-400 transition"
                        title="คัดลอกข้อความส่งลูกค้า IG"
                        aria-label="คัดลอกข้อความส่งลูกค้า IG"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>

                      {isCloud && (
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(rec.video_url);
                            showToast('คัดลอกลิงก์วิดีโอแล้ว');
                          }}
                          className="p-2 rounded-xl bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:border-zinc-400 transition"
                          title="คัดลอกลิงก์วิดีโอ"
                          aria-label="คัดลอกลิงก์วิดีโอ"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDeletePackingRecord(rec)}
                        className="p-2 rounded-xl bg-white border border-zinc-200 text-zinc-400 hover:text-rose-600 hover:border-rose-300 hover:bg-rose-50 transition"
                        title="ลบรายการ"
                        aria-label="ลบรายการบันทึกคลิป"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>

      {/* Video Preview Modal */}
      {previewVideoModalUrl && (
        <div
          onClick={() => setPreviewVideoModalUrl(null)}
          className="fixed inset-0 z-50 bg-zinc-950/80 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-zinc-900 rounded-2xl overflow-hidden border border-zinc-800 space-y-3 p-4"
          >
            <div className="flex items-center justify-between text-white pb-2 border-b border-zinc-800">
              <span className="font-semibold text-sm flex items-center gap-2">
                <Video className="w-4 h-4 text-emerald-400" />
                <span>คลิปวิดีโอหลักฐานการแพ็กสินค้า</span>
              </span>
              <button
                type="button"
                onClick={() => setPreviewVideoModalUrl(null)}
                aria-label="ปิดตัวอย่างวิดีโอ"
                className="p-1 rounded-lg text-zinc-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="aspect-video bg-black rounded-xl overflow-hidden">
              <video
                src={previewVideoModalUrl}
                controls
                autoPlay
                className="w-full h-full object-contain"
              />
            </div>

            {previewVideoModalUrl.startsWith('http') && (
              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(previewVideoModalUrl);
                    showToast('คัดลอกลิงก์วิดีโอแล้ว');
                  }}
                  className="px-4 py-2 rounded-xl bg-white text-zinc-900 font-semibold text-xs hover:bg-zinc-100 transition flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>คัดลอกลิงก์</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Shipping Label Print Modal */}
      <ShippingLabelModal
        order={labelModalOrder}
        onClose={() => setLabelModalOrder(null)}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-20 md:bottom-8 right-6 z-50 bg-zinc-900 text-white px-4 py-3 rounded-xl flex items-center gap-2 text-xs sm:text-sm font-medium border border-zinc-800 shadow-lg"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
