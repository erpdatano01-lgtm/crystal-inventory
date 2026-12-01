'use client';

import React, { useState, useEffect, useRef, useMemo } from 'react';
import Navbar from '@/components/Navbar';
import ShippingLabelModal from '@/components/ShippingLabelModal';
import {
  fetchProducts,
  isPackagingItem,
  isStoneFreebie,
  isNonStoneFreebie,
  isStandItem,
  formatUnitCost,
} from '@/lib/inventoryService';
import { encodeCode128B } from '@/lib/barcodeGenerator';
import { Product, Order, PackingLog, PackedItemLogEntry } from '@/types';

interface BrowserBarcodeDetector {
  detect(source: HTMLVideoElement): Promise<Array<{ rawValue?: string }>>;
}

interface ZXingDecoder {
  BrowserMultiFormatReader: new () => {
    decodeFromCanvas(canvas: HTMLCanvasElement): { getText(): string } | null;
  };
}

interface PackingWindow extends Window {
  webkitAudioContext?: typeof AudioContext;
  BarcodeDetector?: new (options: { formats: string[] }) => BrowserBarcodeDetector;
  ZXing?: ZXingDecoder;
}

interface PackagingDeductItem {
  productId: string;
  newQty: number;
}
import {
  Video,
  Camera,
  Play,
  Square,
  Pause,
  RotateCcw,
  UploadCloud,
  CheckCircle2,
  Sparkles,
  ShoppingBag,
  Package,
  Layers,
  Copy,
  Download,
  Trash2,
  ExternalLink,
  Clock,
  ShieldCheck,
  AlertCircle,
  Truck,
  Eye,
  Check,
  RefreshCw,
  Sliders,
  Share2,
  X,
  Volume2,
  VolumeX,
  Barcode,
  Zap,
  Printer,
  Search,
  CheckCheck,
  Scan,
  Box,
  ArrowRight,
  Sparkle,
  Construction,
  QrCode,
  Smartphone,
  Gift,
  Gem,
  Plus,
  Minus,
} from 'lucide-react';

const LS_PACKING_RECORDS = 'crystal_packing_records_v1';
const LS_ORDERS = 'crystal_orders_v2';
const LS_CAMERA_DEVICE_ID = 'crystal_packing_camera_id';
const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

// Step flow definition
type PackingStep = 'STEP_1_SCAN_ORDER' | 'STEP_2_SCAN_ITEMS' | 'STEP_3_SEAL_BOX';

export default function PackingPage() {
  // Products & Orders state
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);

  // Workflow State Machine
  const [packingStep, setPackingStep] = useState<PackingStep>('STEP_1_SCAN_ORDER');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [selectedSku, setSelectedSku] = useState<string>('');
  const [trackingNo, setTrackingNo] = useState<string>('');
  const [shippingCostInput, setShippingCostInput] = useState<string>('');
  const [customerIg, setCustomerIg] = useState<string>('');
  const [packingNotes, setPackingNotes] = useState<string>('');

  // Item verification checklist (maps SKU / item id to checked boolean & video timestamp second)
  const [checkedItemSkus, setCheckedItemSkus] = useState<Record<string, boolean>>({});
  const [itemVerifiedTimestamps, setItemVerifiedTimestamps] = useState<Record<string, number>>({});

  // Manual / USB Laser Scanner input
  const [manualScanCode, setManualScanCode] = useState<string>('');
  const [labelModalOrder, setLabelModalOrder] = useState<Order | null>(null);
  const [isSavingTracking, setIsSavingTracking] = useState<boolean>(false);

  // Camera & Detection state
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'user' | 'environment'>('environment');
  const [isMicEnabled, setIsMicEnabled] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<'16-9' | '9-16'>('16-9');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('auto');

  // Remote WebRTC Mobile Camera state
  const [showRemoteQrModal, setShowRemoteQrModal] = useState(false);
  const [remoteRoomId, setRemoteRoomId] = useState<string>('');
  const [remoteCameraStatus, setRemoteCameraStatus] = useState<'idle' | 'waiting' | 'connected'>('idle');
  const [isRemoteCameraActive, setIsRemoteCameraActive] = useState(false);

  // Real-time Barcode Detection HUD
  const [lastDetectedCode, setLastDetectedCode] = useState<string | null>(null);
  const [detectionLaserActive, setDetectionLaserActive] = useState<boolean>(true);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [showCommandSheetModal, setShowCommandSheetModal] = useState<boolean>(false);

  // Recorder state
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused' | 'recorded'>('idle');
  const [recordingDuration, setRecordingDuration] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedVideoUrl, setRecordedVideoUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadedPublicUrl, setUploadedPublicUrl] = useState<string | null>(null);

  // Toast & Modals
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [previewVideoModalUrl, setPreviewVideoModalUrl] = useState<string | null>(null);

  // Packaging supplies selection & deduction per parcel
  const [selectedPackagingQtys, setSelectedPackagingQtys] = useState<Record<string, number>>({});
  const [packagingDeducted, setPackagingDeducted] = useState<boolean>(false);

  // Add Freebies & Stands into box (card picker modal + cost accounting)
  const [showExtraBoxPickerModal, setShowExtraBoxPickerModal] = useState<boolean>(false);
  const [extraPickerTab, setExtraPickerTab] = useState<
    'STONE_FREEBIE' | 'GIFT_NON_STONE' | 'STAND'
  >('STONE_FREEBIE');
  const [extraPickerSearch, setExtraPickerSearch] = useState<string>('');
  const [extraPickerQtys, setExtraPickerQtys] = useState<Record<string, number>>({});
  const [isSavingExtraItems, setIsSavingExtraItems] = useState<boolean>(false);

  // Past Packing Records & Search
  const [packingRecords, setPackingRecords] = useState<PackingLog[]>([]);
  const [searchHistoryQuery, setSearchHistoryQuery] = useState<string>('');

  // Refs
  const videoPreviewRef = useRef<HTMLVideoElement>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const scanIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const lastScanTimestampRef = useRef<number>(0);
  const lastScannedCodeRef = useRef<string>('');
  const zxingReaderRef = useRef<any>(null);
  const remotePcRef = useRef<RTCPeerConnection | null>(null);
  const remotePollRef = useRef<NodeJS.Timeout | null>(null);
  const appliedCamCandidatesRef = useRef<Set<string>>(new Set());
  const remoteOfferSetRef = useRef<boolean>(false);

  // Active Target Ref for async recording termination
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

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // -------------------------------------------------------------
  // Web Audio API Synthesizer (Instant Audio Feedback)
  // -------------------------------------------------------------
  const playAudioCue = (type: 'order_open' | 'item_verified' | 'all_items_ready' | 'box_sealed' | 'error') => {
    if (!soundEnabled) return;
    try {
      const win = window as PackingWindow;
      const AudioCtx = window.AudioContext || win.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();

      if (type === 'order_open') {
        // High ascending double-beep (880Hz -> 1320Hz)
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.setValueAtTime(1320, ctx.currentTime + 0.08);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.22);
        osc.start();
        osc.stop(ctx.currentTime + 0.22);
      } else if (type === 'item_verified') {
        // Crisp single verification beep (1046Hz - C6)
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.setValueAtTime(1046.5, ctx.currentTime);
        gain.gain.setValueAtTime(0.22, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.16);
        osc.start();
        osc.stop(ctx.currentTime + 0.16);
      } else if (type === 'all_items_ready') {
        // Joyful 3-tone arpeggio (C5 -> E5 -> G5)
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.setValueAtTime(523.25, ctx.currentTime);
        osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.09);
        osc.frequency.setValueAtTime(783.99, ctx.currentTime + 0.18);
        gain.gain.setValueAtTime(0.22, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.38);
        osc.start();
        osc.stop(ctx.currentTime + 0.38);
      } else if (type === 'box_sealed') {
        // Grand Final Chime (784Hz -> 1046Hz)
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.frequency.setValueAtTime(783.99, ctx.currentTime);
        osc.frequency.setValueAtTime(1046.5, ctx.currentTime + 0.12);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
        osc.start();
        osc.stop(ctx.currentTime + 0.35);
      } else {
        // Error Buzz (220Hz)
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(220, ctx.currentTime);
        gain.gain.setValueAtTime(0.25, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.25);
        osc.start();
        osc.stop(ctx.currentTime + 0.25);
      }
    } catch (e) {
      console.warn('AudioContext error:', e);
    }
  };

  // 1. Initial Load: Products, Orders, Local Records & ZXing CDN polyfill
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      try {
        const prods = await fetchProducts();
        setProducts(prods);

        let loadedOrders: Order[] = [];
        try {
          const res = await fetch('/api/orders');
          if (res.ok) {
            const ords = await res.json();
            if (Array.isArray(ords)) {
              loadedOrders = ords;
              setOrders(ords);
            }
          } else {
            const localOrds = localStorage.getItem(LS_ORDERS);
            if (localOrds) {
              loadedOrders = JSON.parse(localOrds);
              setOrders(loadedOrders);
            }
          }
        } catch {
          const localOrds = localStorage.getItem(LS_ORDERS);
          if (localOrds) {
            loadedOrders = JSON.parse(localOrds);
            setOrders(loadedOrders);
          }
        }

        // Merge Cloud order packing videos + localStorage records (deduplicated)
        let localList: PackingLog[] = [];
        const localRecs = localStorage.getItem(LS_PACKING_RECORDS);
        if (localRecs) {
          try {
            localList = JSON.parse(localRecs);
          } catch {
            localList = [];
          }
        }

        const cloudList: PackingLog[] = loadedOrders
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

        const seenKeys = new Set<string>();
        const mergedRecords: PackingLog[] = [];
        for (const rec of [...cloudList, ...localList]) {
          const key = rec.order_no || rec.video_url;
          if (key && seenKeys.has(key)) continue;
          if (key) seenKeys.add(key);
          mergedRecords.push(rec);
        }
        mergedRecords.sort(
          (a, b) => new Date(b.packed_at).getTime() - new Date(a.packed_at).getTime()
        );
        setPackingRecords(mergedRecords);
      } finally {
        setLoading(false);
      }
    }
    loadData();

    // Dynamically inject ZXing scanner script as fallback for browsers without native BarcodeDetector
    if (typeof window !== 'undefined' && !('BarcodeDetector' in window) && !(window as any).ZXing) {
      const script = document.createElement('script');
      script.src = 'https://unpkg.com/@zxing/library@0.21.3/umd/index.min.js';
      script.async = true;
      document.head.appendChild(script);
    }

    // Camera starts only when user enters the interactive beta studio
    return () => {
      stopCamera();
    };
  }, []);

  // Auto-start default camera on studio mount
  useEffect(() => {
    startCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync activeTargetRef
  useEffect(() => {
    const matchedProduct = products.find((p) => p.sku === selectedSku);
    activeTargetRef.current = {
      order: selectedOrder,
      sku: selectedSku || (selectedOrder?.items[0]?.sku ?? null),
      trackingNo: trackingNo || selectedOrder?.tracking_no || null,
      customerIg: customerIg || (selectedOrder?.channel === 'INSTAGRAM' ? selectedOrder.customer_name : null),
      productName: selectedOrder
        ? selectedOrder.items.map((i) => i.name).join(', ')
        : matchedProduct?.name || selectedSku || 'หิน Vivida Crystal',
    };
  }, [selectedOrder, selectedSku, trackingNo, customerIg, products]);

  // Enumerate available cameras (local webcam, USB, Iriun, Camo, Continuity Camera)
  const refreshVideoDevices = async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const all = await navigator.mediaDevices.enumerateDevices();
      const vids = all.filter((d) => d.kind === 'videoinput');
      setVideoDevices(vids);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedDev = localStorage.getItem(LS_CAMERA_DEVICE_ID);
      if (savedDev) setSelectedDeviceId(savedDev);
      refreshVideoDevices();
    }
    return () => {
      if (remotePollRef.current) clearInterval(remotePollRef.current);
      if (remotePcRef.current) remotePcRef.current.close();
    };
  }, []);

  const stopRemoteCameraSession = () => {
    if (remotePollRef.current) {
      clearInterval(remotePollRef.current);
      remotePollRef.current = null;
    }
    if (remotePcRef.current) {
      remotePcRef.current.close();
      remotePcRef.current = null;
    }
    remoteOfferSetRef.current = false;
    appliedCamCandidatesRef.current.clear();
    setRemoteCameraStatus('idle');
    setIsRemoteCameraActive(false);
  };

  const startRemoteCameraSession = async () => {
    stopCamera();
    stopRemoteCameraSession();
    setCameraError(null);

    const newRoom = `PK${Math.floor(1000 + Math.random() * 9000)}`;
    setRemoteRoomId(newRoom);
    setRemoteCameraStatus('waiting');
    setShowRemoteQrModal(true);

    try {
      await fetch('/api/packing/signal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: newRoom, action: 'create' }),
      });

      const pc = new RTCPeerConnection(RTC_CONFIG);
      remotePcRef.current = pc;

      pc.ontrack = (ev) => {
        const incomingStream = ev.streams[0] || new MediaStream([ev.track]);
        mediaStreamRef.current = incomingStream;
        if (videoPreviewRef.current) {
          videoPreviewRef.current.srcObject = incomingStream;
          videoPreviewRef.current.play().catch(() => {});
        }
        setIsCameraActive(true);
        setIsRemoteCameraActive(true);
        setRemoteCameraStatus('connected');
        setShowRemoteQrModal(false);
        showToast('📱 เชื่อมต่อกล้องมือถือสำเร็จ! พร้อมสแกนและอัดคลิปได้เลย');
      };

      pc.onicecandidate = async (ev) => {
        if (ev.candidate) {
          try {
            await fetch('/api/packing/signal', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                roomId: newRoom,
                action: 'candidate',
                role: 'host',
                candidate: ev.candidate.toJSON(),
              }),
            });
          } catch {
            // ignore
          }
        }
      };

      remotePollRef.current = setInterval(async () => {
        try {
          const res = await fetch(
            `/api/packing/signal?room=${encodeURIComponent(newRoom)}&t=${Date.now()}`,
            { cache: 'no-store' }
          );
          if (!res.ok) return;
          const room = await res.json();

          if (room.offer && !remoteOfferSetRef.current && pc.signalingState !== 'closed') {
            remoteOfferSetRef.current = true;
            await pc.setRemoteDescription(new RTCSessionDescription(room.offer));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);

            // Wait briefly for ICE candidates to bake into localDescription (Vanilla ICE)
            await new Promise<void>((resolve) => {
              if (pc.iceGatheringState === 'complete') {
                resolve();
                return;
              }
              const timer = setTimeout(resolve, 1800);
              const onState = () => {
                if (pc.iceGatheringState === 'complete') {
                  clearTimeout(timer);
                  pc.removeEventListener('icegatheringstatechange', onState);
                  resolve();
                }
              };
              pc.addEventListener('icegatheringstatechange', onState);
            });

            const finalAnswer = pc.localDescription || answer;
            await fetch('/api/packing/signal', {
              method: 'POST',
              cache: 'no-store',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                roomId: newRoom,
                action: 'answer',
                answer: { type: finalAnswer.type, sdp: finalAnswer.sdp },
              }),
            });
          }

          if (remoteOfferSetRef.current && Array.isArray(room.cameraCandidates)) {
            for (const cand of room.cameraCandidates) {
              const key = JSON.stringify(cand);
              if (!appliedCamCandidatesRef.current.has(key)) {
                appliedCamCandidatesRef.current.add(key);
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(cand));
                } catch {
                  // ignore
                }
              }
            }
          }
        } catch {
          // keep polling
        }
      }, 800);
    } catch (err: any) {
      setCameraError(`ไม่สามารถสร้างห้องรับภาพมือถือได้: ${err?.message || ''}`);
      setRemoteCameraStatus('idle');
    }
  };

  // 2. Camera Controls
  const startCamera = async (
    facing: 'user' | 'environment' = cameraFacing,
    overrideDeviceId?: string,
    overrideMic?: boolean
  ): Promise<MediaStream | null> => {
    stopCamera();
    stopRemoteCameraSession();
    setCameraError(null);
    const targetDeviceId = overrideDeviceId !== undefined ? overrideDeviceId : selectedDeviceId;
    const useMic = overrideMic !== undefined ? overrideMic : isMicEnabled;

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('อุปกรณ์หรือเบราว์เซอร์นี้ไม่รองรับการเข้าถึงกล้องโดยตรง');
      }

      const videoConstraints: MediaTrackConstraints =
        targetDeviceId && targetDeviceId !== 'auto'
          ? {
              deviceId: { exact: targetDeviceId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: facing,
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };

      const stream = await navigator.mediaDevices.getUserMedia({
        video: videoConstraints,
        audio: useMic,
      });

      mediaStreamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
        videoPreviewRef.current.play().catch(() => {});
      }
      setIsCameraActive(true);
      refreshVideoDevices();
      return stream;
    } catch (err: any) {
      console.error('Camera access error:', err);
      setCameraError(
        err.name === 'NotAllowedError'
          ? useMic
            ? 'เบราว์เซอร์ถูกปฏิเสธการเข้าถึงกล้อง/ไมค์ กรุณากดอนุญาตในแถบ URL'
            : 'เบราว์เซอร์ถูกปฏิเสธการเข้าถึงกล้อง กรุณากดอนุญาตการใช้กล้องในแถบ URL'
          : `ไม่สามารถเปิดกล้องได้: ${err.message || 'เกิดข้อผิดพลาด'}`
      );
      setIsCameraActive(false);
      return null;
    }
  };

  const stopCamera = () => {
    stopRemoteCameraSession();
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  };

  const toggleCameraFacing = () => {
    const next = cameraFacing === 'user' ? 'environment' : 'user';
    setCameraFacing(next);
    setSelectedDeviceId('auto');
    if (isCameraActive) {
      startCamera(next, 'auto');
    }
  };

  const handleSelectDevice = (deviceId: string) => {
    setSelectedDeviceId(deviceId);
    if (typeof window !== 'undefined') {
      localStorage.setItem(LS_CAMERA_DEVICE_ID, deviceId);
    }
    startCamera(cameraFacing, deviceId);
  };

  // 3. MediaRecorder controls
  const startRecording = async (overrideTarget?: typeof activeTargetRef.current) => {
    if (overrideTarget) {
      activeTargetRef.current = overrideTarget;
    }

    let stream = mediaStreamRef.current;
    if (!isCameraActive || !stream) {
      stream = await startCamera();
      if (!stream) return;
    }

    recordedChunksRef.current = [];
    setRecordingDuration(0);
    setRecordedBlob(null);
    setRecordedVideoUrl(null);
    setUploadedPublicUrl(null);

    try {
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm')
        ? 'video/webm'
        : MediaRecorder.isTypeSupported('video/mp4')
        ? 'video/mp4'
        : '';

      const options = mimeType ? { mimeType } : undefined;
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
        setRecordedBlob(blob);
        const url = URL.createObjectURL(blob);
        setRecordedVideoUrl(url);
        setRecordingState('recorded');

        // Automatically Index & Save Record!
        autoIndexAndSaveRecording(blob, url, activeTargetRef.current);
      };

      recorder.start(1000);
      mediaRecorderRef.current = recorder;
      setRecordingState('recording');

      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = setInterval(() => {
        setRecordingDuration((prev) => prev + 1);
      }, 1000);
    } catch (err: any) {
      console.error('MediaRecorder start error:', err);
      alert(`ไม่สามารถเริ่มบันทึกวิดีโอได้: ${err.message}`);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
    }
  };

  // 4. In-Camera Barcode Detection Engine
  const detectBarcodeFromVideoFrame = async (video: HTMLVideoElement): Promise<string | null> => {
    // Strategy A: Native Browser BarcodeDetector (Supported in modern Chrome, Edge, and iOS/macOS Safari)
    const win = typeof window !== 'undefined' ? (window as PackingWindow) : undefined;
    if (win?.BarcodeDetector) {
      try {
        const detector = new win.BarcodeDetector({
          formats: ['code_128', 'code_39', 'ean_13', 'ean_8', 'qr_code'],
        });
        const barcodes = await detector.detect(video);
        if (barcodes && barcodes.length > 0 && barcodes[0].rawValue) {
          return barcodes[0].rawValue.trim();
        }
      } catch {
        // Fallback to ZXing
      }
    }

    // Strategy B: ZXing Javascript Decoder fallback
    if (win?.ZXing) {
      try {
        const ZXing = win.ZXing;
        if (!zxingReaderRef.current) {
          zxingReaderRef.current = new ZXing.BrowserMultiFormatReader();
        }
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(video.videoWidth || 640, 640);
        canvas.height = Math.min(video.videoHeight || 480, 480);
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const res = zxingReaderRef.current.decodeFromCanvas(canvas);
          if (res && res.getText()) {
            return res.getText().trim();
          }
        }
      } catch {
        // No barcode in current frame
      }
    }

    return null;
  };

  // -------------------------------------------------------------
  // Camera Video Continuous Scanning Loop (Runs at ~4 FPS)
  // -------------------------------------------------------------
  useEffect(() => {
    if (!isCameraActive || recordingState === 'recorded') {
      if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
      return;
    }

    scanIntervalRef.current = setInterval(async () => {
      if (!videoPreviewRef.current || videoPreviewRef.current.readyState < 2) return;

      try {
        const detected = await detectBarcodeFromVideoFrame(videoPreviewRef.current);
        if (detected) {
          const now = Date.now();
          // Debounce: prevent duplicate scan within 1.5 seconds for same code
          if (detected === lastScannedCodeRef.current && now - lastScanTimestampRef.current < 1500) {
            return;
          }

          lastScannedCodeRef.current = detected;
          lastScanTimestampRef.current = now;
          setLastDetectedCode(detected);

          // Handle the barcode in the current workflow step!
          handleCameraDecodedBarcode(detected);
        }
      } catch (e) {
        // Frame scan error
      }
    }, 280);

    return () => {
      if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
    };
  }, [isCameraActive, recordingState, packingStep, selectedOrder, checkedItemSkus, orders, products, recordingDuration]);

  // Auto-open order if ?order_no=INV-... is passed in URL query parameter
  useEffect(() => {
    if (typeof window === 'undefined' || orders.length === 0 || selectedOrder) return;
    const params = new URLSearchParams(window.location.search);
    const urlOrderNo = params.get('order_no');
    if (urlOrderNo) {
      const matched = orders.find(
        (o) => o.order_no.toLowerCase() === urlOrderNo.trim().toLowerCase()
      );
      if (matched) {
        openOrderBoxAndStartRecording(matched);
      }
    }
  }, [orders]);

  // Extract order_no if the scanned QR code is a full URL (e.g. https://.../packing?order_no=INV-...)
  const extractCodePayload = (raw: string): string => {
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
  };

  // -------------------------------------------------------------
  // WORKFLOW LOGIC: Camera & Laser Scanner Decoded Barcode Dispatcher
  // -------------------------------------------------------------
  const handleCameraDecodedBarcode = (code: string) => {
    const cleanCode = extractCodePayload(code);
    if (!cleanCode) return;

    // STEP 1: Scan Order Barcode / QR on Shipping Label to Open Box & Start Recording
    if (packingStep === 'STEP_1_SCAN_ORDER') {
      // Find matching Order by Order No or Tracking No
      const matchedOrder = orders.find(
        (o) =>
          o.order_no.toLowerCase() === cleanCode.toLowerCase() ||
          (o.tracking_no && o.tracking_no.toLowerCase() === cleanCode.toLowerCase()) ||
          o.items.some((i) => i.sku.toLowerCase() === cleanCode.toLowerCase())
      );

      const matchedProduct = products.find((p) => p.sku.toLowerCase() === cleanCode.toLowerCase());

      if (matchedOrder) {
        openOrderBoxAndStartRecording(matchedOrder);
      } else if (matchedProduct) {
        // Single stone quick pack mode
        openQuickPackForStone(matchedProduct);
      } else {
        // Treat as a shipping label tracking number!
        const autoOrder: Order = {
          id: `ord_${Date.now()}`,
          order_no: `ORD-${cleanCode.slice(-6)}`,
          order_date: new Date().toISOString(),
          customer_name: 'ลูกค้าพัสดุ ' + cleanCode,
          channel: 'INSTAGRAM',
          items: products.slice(0, 1).map((p) => ({
            product_id: p.id,
            sku: p.sku,
            name: p.name,
            stone_type: p.stone_type,
            unit_price: p.selling_price,
            cost_price: p.cost_price,
            qty: 1,
            weight_grams: p.weight_grams,
            r2_thumbnail_url: p.r2_thumbnail_url,
          })),
          subtotal: 0,
          discount: 0,
          shipping_fee: 0,
          total_amount: 0,
          total_cost: 0,
          profit: 0,
          payment_method: 'PROMPTPAY',
          tracking_no: cleanCode,
          status: 'PAID',
          created_at: new Date().toISOString(),
        };
        openOrderBoxAndStartRecording(autoOrder);
      }
      return;
    }

    // STEP 2: Scan Stone Items & Freebies (GIFT-...) in Box One by One
    if (packingStep === 'STEP_2_SCAN_ITEMS') {
      if (!selectedOrder) return;

      // Find if this code matches any item in the order
      const targetItem = selectedOrder.items.find(
        (item) => item.sku.toLowerCase() === cleanCode.toLowerCase()
      );

      if (targetItem) {
        // Mark this SKU as verified in box
        if (checkedItemSkus[targetItem.sku]) {
          showToast(`ℹ️ รายการ ${targetItem.sku} สแกนตรวจจับไปแล้ว`);
          return;
        }

        const nextChecked = { ...checkedItemSkus, [targetItem.sku]: true };
        setCheckedItemSkus(nextChecked);
        setItemVerifiedTimestamps((prev) => ({
          ...prev,
          [targetItem.sku]: recordingDuration,
        }));
        playAudioCue('item_verified');
        const isGift = Boolean(targetItem.sku.startsWith('GIFT'));
        showToast(
          `✅ ตรวจพบ${isGift ? 'ของแถม' : 'หิน'}: ${targetItem.name} (${targetItem.sku}) ตอนวินาทีที่ ${formatTime(recordingDuration)}`
        );

        // Check if ALL items in the order are now verified
        const allItemsCount = selectedOrder.items.length;
        const checkedCount = Object.values(nextChecked).filter(Boolean).length;

        if (checkedCount >= allItemsCount) {
          // UNLOCK STEP 3: SEAL & FINISH!
          setTimeout(() => {
            setPackingStep('STEP_3_SEAL_BOX');
            playAudioCue('all_items_ready');
            showToast('🎉 บรรจุสินค้าและของแถมครบทุกชิ้นแล้ว! ปลดล็อคขั้นตอนปิดกล่องพัสดุ');
          }, 400);
        }
      } else {
        playAudioCue('error');
        showToast(`⚠️ รหัส "${cleanCode}" ไม่ตรงกับรายการสินค้าในบิล ${selectedOrder.order_no}!`);
      }
      return;
    }

    // STEP 3: If in STEP_3_SEAL_BOX and user scans a carrier tracking barcode, populate trackingNo!
    if (packingStep === 'STEP_3_SEAL_BOX') {
      if (
        selectedOrder &&
        cleanCode.toLowerCase() !== selectedOrder.order_no.toLowerCase() &&
        !selectedOrder.items.some((i) => i.sku.toLowerCase() === cleanCode.toLowerCase())
      ) {
        setTrackingNo(cleanCode);
        playAudioCue('item_verified');
        showToast(`🚚 สแกนเลขพัสดุขนส่ง: ${cleanCode} เรียบร้อย!`);
      }
    }
  };

  const handleManualScanSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualScanCode.trim()) return;
    handleCameraDecodedBarcode(manualScanCode.trim());
    setManualScanCode('');
  };

  // Open Order Box & Start Recording
  const openOrderBoxAndStartRecording = (order: Order) => {
    setSelectedOrder(order);
    setTrackingNo(order.tracking_no || '');
    setShippingCostInput(order.shipping_cost ? String(order.shipping_cost) : '');
    if (order.channel === 'INSTAGRAM') setCustomerIg(order.customer_name);

    // Reset item check state & timestamps for this order
    const initialChecks: Record<string, boolean> = {};
    order.items.forEach((it) => {
      initialChecks[it.sku] = false;
    });
    setCheckedItemSkus(initialChecks);
    setItemVerifiedTimestamps({});

    // Switch step to Item Packing
    setPackingStep('STEP_2_SCAN_ITEMS');
    playAudioCue('order_open');

    // Automatically START Recording!
    startRecording({
      order,
      sku: order.items[0]?.sku || null,
      trackingNo: order.tracking_no || null,
      customerIg: order.channel === 'INSTAGRAM' ? order.customer_name : null,
      productName: order.items.map((i) => i.name).join(', '),
    });

    showToast(`📦 เปิดบิล ${order.order_no} (${order.customer_name})! เริ่มอัดวิดีโอ ➔ สแกนหินลงกล่องทีละชิ้นได้เลย`);
  };

  // Quick Pack for Single Stone
  const openQuickPackForStone = (stone: Product) => {
    setSelectedSku(stone.sku);
    setSelectedOrder(null);
    setCheckedItemSkus({ [stone.sku]: true });
    setItemVerifiedTimestamps({ [stone.sku]: 0 });
    setPackingStep('STEP_3_SEAL_BOX');
    playAudioCue('order_open');

    startRecording({
      order: null,
      sku: stone.sku,
      trackingNo: trackingNo || null,
      customerIg: customerIg || null,
      productName: stone.name,
    });

    showToast(`💎 กล้องตรวจพบหิน ${stone.sku}! เริ่มอัดวิดีโอเรียบร้อย`);
  };

  // Manual Toggle Item Check (in case camera focus was blurry on label)
  const handleManualToggleItem = (sku: string) => {
    const willBeChecked = !checkedItemSkus[sku];
    const nextChecked = { ...checkedItemSkus, [sku]: willBeChecked };
    setCheckedItemSkus(nextChecked);

    if (willBeChecked) {
      setItemVerifiedTimestamps((prev) => ({
        ...prev,
        [sku]: recordingDuration,
      }));
      playAudioCue('item_verified');
    }

    if (selectedOrder) {
      const allCount = selectedOrder.items.length;
      const checkedCount = Object.values(nextChecked).filter(Boolean).length;
      if (checkedCount >= allCount) {
        setPackingStep('STEP_3_SEAL_BOX');
        playAudioCue('all_items_ready');
        showToast('🎉 บรรจุสินค้าครบทุกชิ้นแล้ว! ปลดล็อคขั้นตอนปิดกล่องพัสดุ');
      } else {
        setPackingStep('STEP_2_SCAN_ITEMS');
      }
    }
  };

  // Packaging supplies derived from products
  const packagingItems = useMemo(() => {
    return products.filter((p) => isPackagingItem(p));
  }, [products]);

  const extraCatalog = useMemo(() => {
    const inStock = (p: Product) =>
      p.status !== 'SOLD' && (Number(p.qty_on_hand) || 0) > 0;
    return {
      STONE_FREEBIE: products.filter((p) => isStoneFreebie(p) && inStock(p)),
      GIFT_NON_STONE: products.filter((p) => isNonStoneFreebie(p) && inStock(p)),
      STAND: products.filter((p) => isStandItem(p) && inStock(p)),
    };
  }, [products]);

  const filteredExtraCatalog = useMemo(() => {
    const list = extraCatalog[extraPickerTab] || [];
    const q = extraPickerSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) =>
        p.sku.toLowerCase().includes(q) ||
        p.name.toLowerCase().includes(q) ||
        (p.stone_type || '').toLowerCase().includes(q)
    );
  }, [extraCatalog, extraPickerTab, extraPickerSearch]);

  const selectedExtraSummary = useMemo(() => {
    let count = 0;
    let totalCost = 0;
    const list: Array<{ product: Product; qty: number }> = [];
    for (const [pid, qty] of Object.entries(extraPickerQtys)) {
      if (qty > 0) {
        const prod = products.find((p) => p.id === pid);
        if (prod) {
          count += qty;
          totalCost += (Number(prod.cost_price) || 0) * qty;
          list.push({ product: prod, qty });
        }
      }
    }
    return { count, totalCost, list };
  }, [extraPickerQtys, products]);

  const adjustExtraPickerQty = (product: Product, delta: number) => {
    const maxQty = Math.max(0, Number(product.qty_on_hand) || 0);
    setExtraPickerQtys((prev) => {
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

  const openExtraBoxPicker = (tab: 'STONE_FREEBIE' | 'GIFT_NON_STONE' | 'STAND') => {
    setExtraPickerTab(tab);
    setExtraPickerSearch('');
    setExtraPickerQtys({});
    setShowExtraBoxPickerModal(true);
  };

  const handleConfirmAddExtraItems = async () => {
    if (!selectedOrder || selectedExtraSummary.list.length === 0) return;
    setIsSavingExtraItems(true);
    try {
      const appendItems = selectedExtraSummary.list.map(({ product, qty }) => ({
        product_id: product.id,
        sku: product.sku,
        name: product.name,
        qty,
        unit_price: 0,
        cost_price: Number(product.cost_price) || 0,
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
        setOrders((prev) =>
          prev.map((o) =>
            o.id === updatedOrder.id || o.order_no === updatedOrder.order_no
              ? updatedOrder
              : o
          )
        );

        // Auto-mark newly added gifts/stands as packed in the active box checklist
        setCheckedItemSkus((prev) => {
          const next = { ...prev };
          for (let i = startIdx; i < (updatedOrder.items || []).length; i++) {
            next[updatedOrder.items[i].sku] = true;
          }
          return next;
        });
      }

      // Update local stock counts immediately
      setProducts((prev) =>
        prev.map((p) => {
          const picked = selectedExtraSummary.list.find((x) => x.product.id === p.id);
          if (!picked) return p;
          const nextQty = Math.max(0, (Number(p.qty_on_hand) || 0) - picked.qty);
          return {
            ...p,
            qty_on_hand: nextQty,
            status: nextQty === 0 ? 'SOLD' : 'AVAILABLE',
          };
        })
      );

      showToast(
        `🎁 เพิ่มลงกล่อง ${selectedExtraSummary.count} ชิ้นเรียบร้อย (ต้นทุนเพิ่ม +฿${selectedExtraSummary.totalCost.toFixed(2)})`
      );
      setShowExtraBoxPickerModal(false);
      setExtraPickerQtys({});
    } catch (err: any) {
      alert(`เพิ่มของแถม/ขาตั้งไม่สำเร็จ: ${err?.message || ''}`);
    } finally {
      setIsSavingExtraItems(false);
    }
  };

  const packagingBoxes = useMemo(() => {
    return packagingItems.filter((p) => p.stone_type === 'กล่องพัสดุ');
  }, [packagingItems]);

  const packagingAccessories = useMemo(() => {
    return packagingItems.filter((p) => p.stone_type !== 'กล่องพัสดุ');
  }, [packagingItems]);

  // Default 1 thank-you card (PKG-CARD-001) when packaging items load
  useEffect(() => {
    const card = packagingItems.find((p) => p.sku === 'PKG-CARD-001' && (p.qty_on_hand || 0) > 0);
    if (card) {
      setSelectedPackagingQtys((prev) =>
        Object.keys(prev).length === 0 ? { [card.id]: 1 } : prev
      );
    }
  }, [packagingItems]);

  const adjustPackagingQty = (productId: string, delta: number) => {
    setSelectedPackagingQtys((prev) => {
      const nextVal = Math.max(0, (prev[productId] || 0) + delta);
      const next = { ...prev };
      if (nextVal === 0) {
        delete next[productId];
      } else {
        next[productId] = nextVal;
      }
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

  const deductSelectedPackaging = async () => {
    if (packagingDeducted || selectedPackagingSummary.list.length === 0) return;
    setPackagingDeducted(true);
    try {
      const res = await fetch('/api/packaging/deduct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderNo: selectedOrder?.order_no || selectedSku || '',
          items: selectedPackagingSummary.list,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          deducted?: PackagingDeductItem[];
          totalPackagingCost?: number;
        };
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
          showToast(
            `📦 ตัดสต็อกแพ็คเกจจิ้ง ${deducted.length} รายการ (฿${data.totalPackagingCost ?? 0}) เรียบร้อย!`
          );
        }
      }
    } catch (err) {
      console.warn('Packaging deduction error:', err);
    }
  };

  // Finish Box & Seal
  const handleConfirmSealBox = async () => {
    stopRecording();
    playAudioCue('box_sealed');
    await deductSelectedPackaging();
    showToast('🎉 ยืนยันปิดกล่องพัสดุเสร็จสิ้น! วิดีโอและสต็อกแพ็คเกจจิ้งถูกบันทึกเรียบร้อย');
  };

  // Save or update tracking number on the active order at any time
  const handleSaveTrackingToOrder = async () => {
    if (!selectedOrder) return;
    const cleanTrack = trackingNo.trim() || null;
    if (cleanTrack) {
      const upper = cleanTrack.toUpperCase();
      const isInternalSku =
        products.some((p) => p.sku.toUpperCase() === upper) ||
        /^(GIFT|STN|PKG|INV|PROP)-/i.test(upper);
      if (isInternalSku) {
        alert(
          `"${cleanTrack}" เป็นรหัสสินค้า/รหัสบิลภายในร้าน ไม่ใช่เลขพัสดุขนส่ง\nกรุณากรอกเลขพัสดุจากบริษัทขนส่ง (เช่น Flash, Kerry, ไปรษณีย์)`
        );
        return;
      }
    }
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
          status: cleanTrack ? 'SHIPPED' : selectedOrder.status,
        }),
      });
      if (res.ok) {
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
            ? `🚚 บันทึกเลขพัสดุ ${cleanTrack}${shipCostNum > 0 ? ` (ค่าส่ง ฿${shipCostNum})` : ''} เรียบร้อย!`
            : 'บันทึกค่าส่ง/ล้างเลขพัสดุเรียบร้อย'
        );
      }
    } catch (e) {
      console.error(e);
      showToast('⚠️ ไม่สามารถอัปเดตเลขพัสดุได้');
    } finally {
      setIsSavingTracking(false);
    }
  };

  // Reset for next parcel
  const handleReadyForNextParcel = () => {
    setPackingStep('STEP_1_SCAN_ORDER');
    setSelectedOrder(null);
    setSelectedSku('');
    setTrackingNo('');
    setShippingCostInput('');
    setCheckedItemSkus({});
    setItemVerifiedTimestamps({});
    setRecordedBlob(null);
    setRecordedVideoUrl(null);
    setUploadedPublicUrl(null);
    setRecordingState('idle');
    setRecordingDuration(0);
    recordedChunksRef.current = [];
    setPackagingDeducted(false);
    const card = packagingItems.find((p) => p.sku === 'PKG-CARD-001' && (p.qty_on_hand || 0) > 0);
    setSelectedPackagingQtys(card ? { [card.id]: 1 } : {});
    showToast('📦 พร้อมแพ็กกล่องถัดไป: นำใบปะหน้าพัสดุมาส่องกล้องได้เลยครับ');
  };

  // Auto-Index & Save Record
  const autoIndexAndSaveRecording = async (
    blob: Blob,
    localUrl: string,
    target: typeof activeTargetRef.current
  ) => {
    setIsUploading(true);
    let finalUrl = localUrl;

    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const contentType = blob.type || (ext === 'mp4' ? 'video/mp4' : 'video/webm');
    const cleanTrack = target.trackingNo ? target.trackingNo.replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const cleanOrder = target.order?.order_no ? target.order.order_no.replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const cleanSku = target.sku ? target.sku.replace(/[^a-zA-Z0-9_-]/g, '') : '';

    const fileName = `PACK_${cleanTrack ? cleanTrack + '_' : ''}${cleanOrder ? cleanOrder + '_' : ''}${cleanSku ? cleanSku + '_' : ''}${Date.now()}.${ext}`;
    let uploadedCloudUrl: string | null = null;

    try {
      // 1. Prefer direct presigned R2 upload (bypasses Vercel 4.5MB body limit for videos!)
      const preRes = await fetch('/api/upload-presigned', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName,
          folder: 'packing',
          sku: cleanSku || undefined,
          contentType,
        }),
      });

      if (preRes.ok) {
        const { uploadUrl, publicUrl } = await preRes.json();
        if (uploadUrl && publicUrl) {
          const putRes = await fetch(uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': contentType },
            body: blob,
          });
          if (putRes.ok) {
            uploadedCloudUrl = publicUrl;
          }
        }
      }

      // 2. Fallback to /api/upload only for small clips (<4MB) if presigned failed
      if (!uploadedCloudUrl && blob.size < 4 * 1024 * 1024) {
        const formData = new FormData();
        formData.append('file', blob, fileName);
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
        }
      }

      if (uploadedCloudUrl) {
        finalUrl = uploadedCloudUrl;
        showToast('☁️ อัปโหลดคลิปแพ็กของขึ้น Cloudflare R2 สำเร็จ!');
      } else {
        showToast('⚠️ อัปโหลดคลิปขึ้นคลาวด์ไม่สำเร็จ กรุณากดดาวน์โหลดคลิปเก็บไว้');
      }
    } catch (e) {
      console.warn('Video upload error:', e);
      showToast('⚠️ อัปโหลดคลิปขึ้นคลาวด์ไม่สำเร็จ กรุณากดดาวน์โหลดคลิปเก็บไว้');
    } finally {
      setIsUploading(false);
    }

    setUploadedPublicUrl(uploadedCloudUrl);

    const packedAtIso = new Date().toISOString();
    const itemsLog: PackedItemLogEntry[] = target.order
      ? target.order.items.map((it) => ({
          sku: it.sku,
          name: it.name,
          verified_at_second: itemVerifiedTimestamps[it.sku] ?? 0,
        }))
      : target.sku
      ? [{ sku: target.sku, name: target.productName || undefined, verified_at_second: 0 }]
      : [];

    // Save Indexed Record
    const newRecord: PackingLog = {
      id: `pack_${Date.now()}`,
      order_id: target.order?.id || null,
      order_no: target.order?.order_no || null,
      sku: target.sku || null,
      product_name: target.productName || 'หิน Vivida Crystal',
      customer_name: target.order?.customer_name || (target.customerIg ? `@${target.customerIg.replace('@', '')}` : 'ลูกค้า IG'),
      customer_ig: target.customerIg || null,
      video_url: finalUrl,
      duration_seconds: recordingDuration,
      packed_at: packedAtIso,
      packed_items_log: itemsLog,
      tracking_no: target.trackingNo || null,
      notes: packingNotes || null,
    };

    setPackingRecords((prev) => {
      const next = [newRecord, ...prev];
      localStorage.setItem(LS_PACKING_RECORDS, JSON.stringify(next));
      return next;
    });

    // Automatically update Order in Supabase/API (Attach Packing Video, Timestamps, and Tracking if provided)
    if (target.order) {
      try {
        const finalTracking = target.trackingNo || target.order.tracking_no || null;
        await fetch('/api/orders', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: target.order.id,
            order_no: target.order.order_no,
            status: finalTracking ? 'SHIPPED' : target.order.status,
            packing_video_url: uploadedCloudUrl || undefined,
            packed_at: packedAtIso,
            packed_items_log: itemsLog,
            tracking_no: finalTracking,
          }),
        });
      } catch (err) {
        console.warn('Order sync error:', err);
      }
    }
  };

  // Download local video file (.webm / .mp4)
  const handleDownloadVideo = () => {
    if (!recordedVideoUrl) return;
    const a = document.createElement('a');
    a.href = recordedVideoUrl;
    const cleanTrack = trackingNo ? trackingNo.replace(/[^a-zA-Z0-9_-]/g, '') : '';
    const cleanOrder = selectedOrder?.order_no ? selectedOrder.order_no.replace(/[^a-zA-Z0-9_-]/g, '') : '';
    a.download = `PACK_${cleanTrack ? cleanTrack + '_' : ''}${cleanOrder ? cleanOrder + '_' : ''}${Date.now()}.webm`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    showToast('📥 ดาวน์โหลดคลิปวิดีโอลงเครื่องแล้ว');
  };

  // Generate IG Message
  const handleCopyIgMessage = (rec?: PackingLog) => {
    const custName = rec?.customer_name || selectedOrder?.customer_name || (customerIg ? `@${customerIg.replace('@', '')}` : 'คุณลูกค้า');
    const stoneNames = rec?.product_name || (selectedOrder ? selectedOrder.items.map((i) => `${i.name} (${i.sku})`).join(', ') : selectedSku || 'น้องหิน');
    const videoLink = rec?.video_url || uploadedPublicUrl || recordedVideoUrl || '(แนบคลิปส่งในแชท)';
    const trackCode = rec?.tracking_no || trackingNo;
    const trackStr = trackCode ? `🚚 เลขพัสดุ Tracking: ${trackCode}\n` : '';

    const text = `สวัสดีค่ะคุณ ${custName} 📦✨
ทางร้าน Vivida Crystal แพ็กน้อง ${stoneNames} ให้เรียบร้อยแล้วนะคะ
ห่อบับเบิ้ลกันกระแทกอย่างหนาแน่นและตรวจเช็คสภาพความสมบูรณ์ก่อนลงกล่องเรียบร้อยค่ะ 🥰

🎥 คลิปวิดีโอตอนแพ็ก: ${videoLink}
${trackStr}
ขอบคุณที่อุดหนุนและรับน้องไปดูแลนะคะ ขอให้น้องนำพาพลังงานดีๆ และความสุขมาให้ค่ะ 🙏💎💖`;

    navigator.clipboard.writeText(text);
    showToast('📋 คัดลอกข้อความส่งลูกค้า IG เรียบร้อยแล้ว!');
  };

  // Format Duration seconds to MM:SS
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };

  // Progress computation
  const totalItemsCount = selectedOrder ? selectedOrder.items.length : 1;
  const verifiedItemsCount = Object.values(checkedItemSkus).filter(Boolean).length;
  const isAllItemsVerified = verifiedItemsCount >= totalItemsCount;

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

  return (
    <div className="min-h-screen bg-[#fafafa] flex flex-col md:pl-64 pb-24 md:pb-16 text-zinc-800 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-0">
      <Navbar />

      {/* Main Container */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-5 sm:px-8 lg:px-10 py-8 space-y-6">
          <div className="space-y-6">
            {/* Minimal Header */}
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pb-5 border-b border-zinc-200">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
                  สแกนแพ็คของ &amp; อัดวิดีโอ
                </h1>
                <p className="text-xs sm:text-sm text-zinc-500 mt-1">
                  สแกนบาร์โค้ดเช็กสินค้าลงกล่อง พร้อมบันทึกคลิปแนบบิล
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white text-zinc-700 border border-zinc-200 text-xs font-medium shrink-0">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>กล้องพร้อมทำงาน</span>
              </span>
            </div>

            {/* Stepper Bar */}
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-zinc-200 space-y-4">
              <div className="hidden">
                <div>
                  <h1 />
                </div>
                <div>

                  <button
                    type="button"
                    onClick={() => setSoundEnabled(!soundEnabled)}
                    className={`p-2 rounded-xl border transition ${
                      soundEnabled ? 'border-purple-200 bg-purple-50 text-purple-700' : 'border-slate-200 text-slate-400'
                    }`}
                    title={soundEnabled ? 'เปิดเสียงสัญญาณ Beep' : 'ปิดเสียงสัญญาณ'}
                  >
                    {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Stepper Pills */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div
                  className={`p-3.5 rounded-2xl border transition flex items-center gap-3 ${
                    packingStep === 'STEP_1_SCAN_ORDER'
                      ? 'bg-purple-600 text-white border-purple-600 shadow-md shadow-purple-600/20'
                      : selectedOrder
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-50 text-slate-400 border-slate-200'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                      packingStep === 'STEP_1_SCAN_ORDER'
                        ? 'bg-white text-purple-700'
                        : selectedOrder
                        ? 'bg-emerald-500 text-white'
                        : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {selectedOrder ? <Check className="w-4 h-4 stroke-[3]" /> : '1'}
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold block uppercase tracking-wider opacity-80">ขั้นตอนที่ 1</span>
                    <span className="text-xs sm:text-sm font-black truncate block">
                      {selectedOrder ? `กำลังแพ็กบิล: ${selectedOrder.order_no}` : 'สแกนใบปะหน้าเริ่มแพ็ก'}
                    </span>
                  </div>
                </div>

                <div
                  className={`p-3.5 rounded-2xl border transition flex items-center gap-3 ${
                    packingStep === 'STEP_2_SCAN_ITEMS'
                      ? 'bg-purple-600 text-white border-purple-600 shadow-md shadow-purple-600/20'
                      : isAllItemsVerified && selectedOrder
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-50 text-slate-400 border-slate-200'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                      packingStep === 'STEP_2_SCAN_ITEMS'
                        ? 'bg-white text-purple-700'
                        : isAllItemsVerified && selectedOrder
                        ? 'bg-emerald-500 text-white'
                        : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {isAllItemsVerified && selectedOrder ? <Check className="w-4 h-4 stroke-[3]" /> : '2'}
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold block uppercase tracking-wider opacity-80">ขั้นตอนที่ 2</span>
                    <span className="text-xs sm:text-sm font-black truncate block">
                      สแกนตรวจหินลงกล่อง ({verifiedItemsCount}/{totalItemsCount})
                    </span>
                  </div>
                </div>

                <div
                  className={`p-3.5 rounded-2xl border transition flex items-center gap-3 ${
                    packingStep === 'STEP_3_SEAL_BOX'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-md shadow-emerald-600/25'
                      : recordingState === 'recorded'
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      : 'bg-slate-50 text-slate-400 border-slate-200'
                  }`}
                >
                  <div
                    className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-sm shrink-0 ${
                      packingStep === 'STEP_3_SEAL_BOX'
                        ? 'bg-white text-emerald-700'
                        : recordingState === 'recorded'
                        ? 'bg-emerald-500 text-white'
                        : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {recordingState === 'recorded' ? <Check className="w-4 h-4 stroke-[3]" /> : '3'}
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-bold block uppercase tracking-wider opacity-80">ขั้นตอนที่ 3</span>
                    <span className="text-xs sm:text-sm font-black truncate block">
                      ปิดกล่อง & สิ้นสุดการแพ็ก
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Studio Main Viewfinder & Checklist */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* LEFT: CAMERA VIEWFINDER WITH RETICLE SCANNER (7 or 8 Cols) */}
          <div className="lg:col-span-7 xl:col-span-8 bg-white rounded-3xl border border-slate-200 shadow-sm p-4 sm:p-6 space-y-4">
            {/* Viewfinder Header Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span
                  className={`w-3.5 h-3.5 rounded-full ${
                    recordingState === 'recording'
                      ? 'bg-rose-500 animate-ping'
                      : isCameraActive
                      ? 'bg-emerald-500'
                      : 'bg-slate-300'
                  }`}
                />
                <h2 className="font-bold text-sm sm:text-base text-slate-800">
                  {recordingState === 'recorded'
                    ? '🎬 ตัวอย่างคลิปที่บันทึกเสร็จแล้ว'
                    : isCameraActive
                    ? '📹 สตูดิโอกล้อง (นำบาร์โค้ดมาจ่อหน้ากล้องได้เลย)'
                    : '📹 สตูดิโอกล้องสำหรับแพ็กของ'}
                </h2>
              </div>

              {/* Camera Switchers */}
              <div className="flex items-center gap-1.5 flex-wrap">
                {videoDevices.length > 0 && (
                  <select
                    value={selectedDeviceId}
                    onChange={(e) => handleSelectDevice(e.target.value)}
                    className="max-w-[160px] px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-slate-50 focus:outline-none focus:ring-2 focus:ring-purple-500"
                    title="เลือกตัวกล้อง (รองรับกล้องคอม, USB, Iriun, Camo)"
                  >
                    <option value="auto">🎥 กล้องอัตโนมัติ</option>
                    {videoDevices.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `กล้องตัวที่ ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}

                <button
                  type="button"
                  onClick={startRemoteCameraSession}
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold flex items-center gap-1 transition ${
                    isRemoteCameraActive
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100'
                  }`}
                  title="ใช้กล้องมือถือส่งภาพสดเข้าคอมผ่าน QR (ไม่ต้องใช้ Apple ID เดียวกัน)"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>{isRemoteCameraActive ? 'มือถือเชื่อมแล้ว' : 'กล้องมือถือ (QR)'}</span>
                </button>

                {!isRemoteCameraActive && (
                  <button
                    type="button"
                    onClick={toggleCameraFacing}
                    className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100 flex items-center gap-1 transition"
                    title="สลับกล้องหน้า/กล้องหลัง"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-purple-600" />
                    <span className="hidden sm:inline">
                      {cameraFacing === 'environment' ? 'กล้องหลัง (โต๊ะแพ็ก)' : 'กล้องหน้า'}
                    </span>
                  </button>
                )}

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
                  className={`px-2.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1 transition ${
                    isMicEnabled
                      ? 'border-purple-200 bg-purple-50 text-purple-700 hover:bg-purple-100'
                      : 'border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100'
                  }`}
                  title={isMicEnabled ? 'กำลังอัดเสียงไมค์ (กดเพื่อปิดเสียง)' : 'ปิดเสียงไมค์อยู่ (อัดเฉพาะภาพ)'}
                >
                  {isMicEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                  <span className="hidden sm:inline">{isMicEnabled ? 'อัดเสียง' : 'ไม่มีเสียง'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setAspectRatio(aspectRatio === '16-9' ? '9-16' : '16-9')}
                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-100 flex items-center gap-1 transition"
                  title="เปลี่ยนสัดส่วนแนวนอน (16:9) หรือแนวตั้ง (9:16)"
                >
                  <Sliders className="w-3.5 h-3.5 text-slate-500" />
                  <span>{aspectRatio === '16-9' ? 'แนวนอน 16:9' : 'แนวตั้ง 9:16'}</span>
                </button>
              </div>
            </div>

            {/* Viewfinder Screen Box */}
            <div
              className={`relative bg-slate-950 rounded-2xl overflow-hidden flex items-center justify-center transition-all ${
                aspectRatio === '16-9' ? 'aspect-video w-full' : 'aspect-[9/16] max-w-sm mx-auto'
              }`}
            >
              {/* Recorded Video Playback Preview */}
              {recordingState === 'recorded' && recordedVideoUrl ? (
                <video
                  src={recordedVideoUrl}
                  controls
                  autoPlay
                  playsInline
                  className="w-full h-full object-contain bg-black"
                />
              ) : (
                /* Live Camera Stream */
                <video
                  ref={videoPreviewRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${!isCameraActive ? 'hidden' : ''}`}
                />
              )}

              {/* Camera Off Placeholder */}
              {!isCameraActive && recordingState !== 'recorded' && (
                <div className="text-center p-6 space-y-4 text-slate-400">
                  <div className="w-16 h-16 rounded-3xl bg-slate-800/80 mx-auto flex items-center justify-center text-purple-400 border border-slate-700">
                    <Camera className="w-8 h-8" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-white">กล้องยังไม่ได้เปิดใช้งาน</p>
                    <p className="text-xs text-slate-400">คลิกเปิดกล้องเพื่อเริ่มตรวจจับบาร์โค้ด</p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => startCamera()}
                      className="px-4 py-2.5 rounded-xl bg-purple-600 text-white font-bold text-xs sm:text-sm hover:bg-purple-700 transition shadow-lg shadow-purple-600/30 flex items-center gap-1.5"
                    >
                      <Camera className="w-4 h-4" />
                      <span>เปิดกล้องสตูดิโอ</span>
                    </button>
                    <button
                      type="button"
                      onClick={startRemoteCameraSession}
                      className="px-4 py-2.5 rounded-xl bg-slate-800 text-purple-200 border border-slate-700 font-bold text-xs sm:text-sm hover:bg-slate-700 transition flex items-center gap-1.5"
                    >
                      <Smartphone className="w-4 h-4 text-emerald-400" />
                      <span>ใช้กล้องมือถือ (QR)</span>
                    </button>
                  </div>
                </div>
              )}

              {/* ===================================================== */}
              {/* CAMERA AIMING RETICLE & LASER SCANNER OVERLAY         */}
              {/* ===================================================== */}
              {isCameraActive && recordingState !== 'recorded' && (
                <div className="absolute inset-0 pointer-events-none p-4 flex flex-col justify-between select-none">
                  {/* Top Overlay: Branding & Recording Indicator */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="bg-black/60 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 flex items-center gap-2 text-white">
                      <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                      <span className="text-[11px] font-black tracking-wider uppercase">
                        VIVIDA CRYSTAL • CAMERA SCANNER
                      </span>
                    </div>

                    {recordingState === 'recording' && (
                      <div className="bg-rose-600/95 backdrop-blur-md px-3 py-1 rounded-xl text-white font-mono font-bold text-xs flex items-center gap-1.5 shadow-lg animate-pulse">
                        <span className="w-2.5 h-2.5 rounded-full bg-white" />
                        <span>REC {formatTime(recordingDuration)}</span>
                      </div>
                    )}
                  </div>

                  {/* CENTER: AIMING RETICLE BOX FOR BARCODE SCANNING */}
                  <div className="self-center relative w-72 h-44 rounded-2xl border-2 border-dashed border-emerald-400/80 bg-emerald-500/5 flex flex-col items-center justify-center p-3 text-center shadow-2xl">
                    {/* Animated Scanning Laser Line */}
                    <div className="absolute left-2 right-2 h-0.5 bg-gradient-to-r from-transparent via-emerald-400 to-transparent animate-bounce shadow-lg shadow-emerald-400" />

                    {/* Corner Reticle Brackets */}
                    <div className="absolute top-0 left-0 w-4 h-4 border-t-4 border-l-4 border-emerald-400 rounded-tl-lg" />
                    <div className="absolute top-0 right-0 w-4 h-4 border-t-4 border-r-4 border-emerald-400 rounded-tr-lg" />
                    <div className="absolute bottom-0 left-0 w-4 h-4 border-b-4 border-l-4 border-emerald-400 rounded-bl-lg" />
                    <div className="absolute bottom-0 right-0 w-4 h-4 border-b-4 border-r-4 border-emerald-400 rounded-br-lg" />

                    {/* Guidance Text inside Reticle */}
                    <div className="bg-black/70 backdrop-blur-sm px-3 py-1.5 rounded-xl border border-white/10 text-white text-xs space-y-0.5">
                      {packingStep === 'STEP_1_SCAN_ORDER' && (
                        <>
                          <p className="font-bold text-amber-300">🎯 จ่อบาร์โค้ดใบปะหน้าพัสดุ</p>
                          <p className="text-[10px] text-slate-300">เพื่อเริ่มแพ็กและอัดวิดีโอ</p>
                        </>
                      )}
                      {packingStep === 'STEP_2_SCAN_ITEMS' && (
                        <>
                          <p className="font-bold text-emerald-300">💎 จ่อบาร์โค้ดหินทีละชิ้น</p>
                          <p className="text-[10px] text-slate-300">เพื่อตรวจเช็คของลงกล่อง</p>
                        </>
                      )}
                      {packingStep === 'STEP_3_SEAL_BOX' && (
                        <>
                          <p className="font-bold text-emerald-300">📦 หินครบทุกชิ้นแล้ว!</p>
                          <p className="text-[10px] text-slate-300">พันบับเบิ้ล & ปิดเทปกล่องหน้ากล้อง</p>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Bottom Overlay: Last Detected Code Feedback */}
                  <div className="bg-black/75 backdrop-blur-md px-3.5 py-2 rounded-xl border border-white/10 max-w-md text-white text-xs flex items-center justify-between">
                    <span className="text-[11px] text-slate-300 truncate">
                      {lastDetectedCode ? `🔍 ล่าสุดตรวจพบ: ${lastDetectedCode}` : '📷 กำลังตรวจจับบาร์โค้ดในเฟรม...'}
                    </span>
                    <span className="text-[10px] text-emerald-400 font-mono font-bold shrink-0">
                      Auto-Detect: ON
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Studio Action & Quick Control Bar */}
            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                {/* Left Action buttons depending on Step */}
                <div className="flex items-center gap-2">
                  {recordingState === 'recorded' && (
                    <>
                      <button
                        type="button"
                        onClick={handleReadyForNextParcel}
                        className="px-5 py-3 rounded-2xl bg-purple-600 hover:bg-purple-700 text-white font-black text-sm transition flex items-center gap-2 shadow-md shadow-purple-600/20 active:scale-95"
                      >
                        <Box className="w-4 h-4" />
                        <span>📦 พร้อมแพ็กกล่องถัดไป</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadVideo}
                        className="p-3 rounded-2xl bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition shadow-xs"
                        title="ดาวน์โหลดคลิปลงเครื่อง"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </>
                  )}

                  {recordingState === 'recording' && packingStep !== 'STEP_3_SEAL_BOX' && (
                    <div className="inline-flex items-center gap-2 text-xs font-bold text-purple-700 bg-purple-50 px-3.5 py-2.5 rounded-xl border border-purple-200">
                      <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping" />
                      <span>กำลังอัดวิดีโอ: สแกนบาร์โค้ดหินในกล่องให้ครบเพื่อปลดล็อคปุ่มปิดกล่อง</span>
                    </div>
                  )}
                </div>

                {/* Right: Instagram Direct Message Auto-Copy Button */}
                <button
                  type="button"
                  onClick={() => handleCopyIgMessage()}
                  className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-pink-500 via-rose-500 to-amber-500 text-white font-bold text-xs sm:text-sm shadow-md shadow-pink-500/20 hover:opacity-95 active:scale-95 transition flex items-center gap-1.5 ml-auto"
                  title="คัดลอกข้อความทักหาลูกค้าใน IG พร้อมลิงก์คลิป"
                >
                  <Share2 className="w-4 h-4" />
                  <span>📋 ก๊อปปี้ข้อความส่ง IG</span>
                </button>
              </div>

              {/* Hint text */}
              <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-200/60">
                <span>💡 นำบาร์โค้ดมาจ่อหน้ากล้องระยะประมาณ 10-25 ซม. ให้ตรงกับกรอบเล็งสีเขียว</span>
                <span>🔊 ระบบจะส่งเสียง Beep ทันทีเมื่อกล้องจับภาพได้</span>
              </div>
            </div>
          </div>

          {/* ========================================================= */}
          {/* RIGHT: GUIDED ITEMS CHECKLIST & ORDER DETAILS (5 Cols)    */}
          {/* ========================================================= */}
          <div className="lg:col-span-5 xl:col-span-4 space-y-5">
            {/* Box Target & Items Checklist Card */}
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-4">
              {/* Header */}
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="space-y-0.5">
                  <h3 className="font-bold text-sm text-slate-900 flex items-center gap-1.5">
                    <Box className="w-4 h-4 text-purple-600" />
                    <span>รายการสินค้าในกล่องนี้</span>
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {selectedOrder ? `ออเดอร์: ${selectedOrder.order_no}` : 'รอสแกนใบปะหน้าบิล'}
                  </p>
                </div>

                {/* Verified Counter Badge */}
                {selectedOrder && (
                  <span
                    className={`text-xs font-black px-2.5 py-1 rounded-full border ${
                      isAllItemsVerified
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                        : 'bg-amber-100 text-amber-800 border-amber-300'
                    }`}
                  >
                    {verifiedItemsCount} / {totalItemsCount} ชิ้น
                  </span>
                )}
              </div>

              {/* USB / Wireless Barcode Gun & Manual Scan Input Bar */}
              <form onSubmit={handleManualScanSubmit} className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Barcode className="w-4 h-4 text-purple-600 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={manualScanCode}
                    onChange={(e) => setManualScanCode(e.target.value)}
                    placeholder={
                      packingStep === 'STEP_1_SCAN_ORDER'
                        ? 'ยิงบาร์โค้ด/พิมพ์รหัสบิล INV-... เพื่อเริ่มแพ็ก'
                        : 'ยิงบาร์โค้ดหิน / ของแถม GIFT-... เพื่อติ๊กลงกล่อง'
                    }
                    className="w-full pl-9 pr-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
                <button
                  type="submit"
                  className="px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs shrink-0 transition"
                >
                  สแกน
                </button>
              </form>

              {/* STATE 1: WAITING FOR ORDER SCAN */}
              {!selectedOrder && packingStep === 'STEP_1_SCAN_ORDER' && (
                <div className="p-5 text-center bg-slate-50 rounded-2xl border border-dashed border-slate-300 space-y-3">
                  <div className="w-12 h-12 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center mx-auto">
                    <Scan className="w-6 h-6 animate-pulse" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-slate-800">ขั้นตอนที่ 1: สแกนใบปะหน้าเริ่มแพ็ก</p>
                    <p className="text-xs text-slate-500 leading-relaxed">
                      นำใบปะหน้าซองพัสดุ (QR Code / Barcode ของบิล) มาส่องหน้ากล้อง หรือใช้ปืนยิงบาร์โค้ดยิงเพื่อโหลดรายการหินและเริ่มอัดวิดีโออัตโนมัติ
                    </p>
                  </div>

                  {/* Manual Order Picker Fallback (just in case printed barcode is missing) */}
                  <div className="pt-2 border-t border-slate-200/80 space-y-2">
                    <span className="text-[11px] text-slate-400 block">หรือคลิกเลือกบิลที่พร้อมแพ็ก:</span>
                    <select
                      value=""
                      onChange={(e) => {
                        const ord = orders.find((o) => o.id === e.target.value);
                        if (ord) openOrderBoxAndStartRecording(ord);
                      }}
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-purple-500 font-semibold"
                    >
                      <option value="">-- เลือกบิลที่ต้องการแพ็กของ --</option>
                      {orders
                        .filter((o) => o.status !== 'OPEN_BOX' && o.status !== 'CANCELLED')
                        .map((ord) => (
                          <option key={ord.id} value={ord.id}>
                            {ord.order_no} • {ord.customer_name} ({ord.items.length} รายการ)
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              )}

              {/* STATE 2 & 3: ORDER OPENED - SHOW ITEMS CHECKLIST */}
              {selectedOrder && (
                <div className="space-y-3">
                  {/* Order Customer Info & Label Print Button */}
                  <div className="p-3 bg-purple-50/60 rounded-2xl border border-purple-100 text-xs space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-black text-purple-950">{selectedOrder.order_no}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLabelModalOrder(selectedOrder)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold text-[10px] transition"
                          title="ดูหรือพิมพ์ใบปะหน้าพัสดุ"
                        >
                          <QrCode className="w-3 h-3" />
                          <span>ใบปะหน้า</span>
                        </button>
                        <span className="text-[10px] text-purple-700 font-bold bg-purple-100 px-1.5 py-0.5 rounded">
                          {selectedOrder.channel}
                        </span>
                      </div>
                    </div>
                    <p className="text-slate-700">
                      👤 ลูกค้า: <span className="font-bold">{selectedOrder.customer_name}</span>
                    </p>
                    {selectedOrder.customer_phone && (
                      <p className="text-slate-600 text-[11px]">📞 โทร: {selectedOrder.customer_phone}</p>
                    )}
                  </div>

                  {/* Guided Items Checklist */}
                  <div className="space-y-2">
                    <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider block">
                      จ่อบาร์โค้ดหิน / ของแถมทีละชิ้นหน้ากล้องเพื่อเช็กของลงกล่อง:
                    </span>

                    {selectedOrder.items.map((item, idx) => {
                      const isChecked = Boolean(checkedItemSkus[item.sku]);
                      const verifiedAtSec = itemVerifiedTimestamps[item.sku];
                      const isGift = Boolean(item.sku?.startsWith('GIFT'));
                      const isStand = Boolean(item.sku?.startsWith('STN-'));
                      return (
                        <div
                          key={idx}
                          className={`p-3 rounded-2xl border transition flex items-center justify-between gap-3 ${
                            isChecked
                              ? 'bg-emerald-50/80 border-emerald-300 text-emerald-950'
                              : 'bg-white border-slate-200 text-slate-700 shadow-xs'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {/* Checkmark or Step Number */}
                            <button
                              type="button"
                              onClick={() => handleManualToggleItem(item.sku)}
                              className={`w-7 h-7 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 transition ${
                                isChecked
                                  ? 'bg-emerald-500 text-white shadow-xs'
                                  : 'bg-slate-100 text-slate-400 hover:bg-slate-200'
                              }`}
                              title="คลิกเพื่อสลับสถานะด้วยตนเอง"
                            >
                              {isChecked ? <Check className="w-4 h-4 stroke-[3]" /> : idx + 1}
                            </button>

                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-xs truncate">{item.name}</span>
                                {isGift && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
                                    🎁 ของแถม
                                  </span>
                                )}
                                {isStand && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-purple-100 text-purple-800 border border-purple-300">
                                    🪵 ขาตั้ง
                                  </span>
                                )}
                                <span className="text-[10px] font-black text-slate-500">
                                  x{item.qty || 1}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[10px] font-mono text-purple-700 font-semibold">
                                  {item.sku}
                                </span>
                                {isChecked && verifiedAtSec !== undefined && (
                                  <span className="text-[9px] font-mono font-bold text-emerald-700 bg-emerald-100/80 px-1.5 py-0.2 rounded">
                                    🎥 บันทึกตอน {formatTime(verifiedAtSec)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Status Badge */}
                          <div className="shrink-0 text-right">
                            {isChecked ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>ใส่กล่องแล้ว</span>
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                                ⏳ รอสแกน
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Add Freebies & Stands directly while packing (updates order cost) */}
                  {selectedOrder && (
                    <div className="p-3 bg-emerald-50/70 rounded-2xl border border-emerald-200/90 space-y-2">
                      <div className="flex items-center justify-between text-[11px] gap-2">
                        <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                          <Gift className="w-3.5 h-3.5 text-emerald-600" />
                          <span>เพิ่มของแถม / ขาตั้งลงกล่อง</span>
                        </span>
                        <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-full">
                          ต้นทุนบิลนี้ ฿{Number(selectedOrder.total_cost || 0).toLocaleString()}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => openExtraBoxPicker('STONE_FREEBIE')}
                          className="py-2 px-2 rounded-xl bg-white hover:bg-emerald-100/80 border border-emerald-200 text-emerald-900 font-bold text-[11px] flex items-center justify-center gap-1 transition active:scale-95"
                        >
                          <Gem className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          <span className="truncate">+ หินของแถม</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openExtraBoxPicker('GIFT_NON_STONE')}
                          className="py-2 px-2 rounded-xl bg-white hover:bg-teal-100/80 border border-teal-200 text-teal-900 font-bold text-[11px] flex items-center justify-center gap-1 transition active:scale-95"
                        >
                          <Gift className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                          <span className="truncate">+ ของแถม</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openExtraBoxPicker('STAND')}
                          className="py-2 px-2 rounded-xl bg-white hover:bg-purple-100/80 border border-purple-200 text-purple-900 font-bold text-[11px] flex items-center justify-center gap-1 transition active:scale-95"
                        >
                          <Layers className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                          <span className="truncate">+ ขาตั้ง</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Flexible Tracking Number & Shipping Cost Box (Can fill now or later) */}
                  <div className="p-3 bg-zinc-50 rounded-2xl border border-zinc-200 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-zinc-800 flex items-center gap-1.5">
                        <Truck className="w-3.5 h-3.5 text-zinc-500" />
                        <span>เลขพัสดุ &amp; ค่าส่งจริง</span>
                      </span>
                      <span className="text-[10px] text-zinc-400">ใส่ตอนนี้หรือทีหลังได้</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={trackingNo}
                        onChange={(e) => setTrackingNo(e.target.value)}
                        placeholder="เลขพัสดุ..."
                        className="flex-1 min-w-0 px-3 py-1.5 text-xs font-mono bg-white border border-zinc-200 rounded-xl focus:outline-none focus:border-zinc-900"
                      />
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={shippingCostInput}
                        onChange={(e) => setShippingCostInput(e.target.value)}
                        placeholder="ค่าส่ง ฿"
                        title="ค่าส่งจริงที่จ่ายขนส่ง (นำไปหักกำไรอัตโนมัติ)"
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
                  </div>

                  {/* Packaging Supplies Picker (Auto-deducted on Seal Box) */}
                  {packagingItems.length > 0 && (
                    <div className="p-3 bg-amber-50/70 rounded-2xl border border-amber-200/90 space-y-2.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="font-bold text-amber-950 flex items-center gap-1.5">
                          <Box className="w-3.5 h-3.5 text-amber-600" />
                          <span>แพ็คเกจจิ้งที่ใช้ (ตัดสต็อกตอนปิดกล่อง)</span>
                        </span>
                        <span className="text-[10px] font-bold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">
                          เลือก {selectedPackagingSummary.count} ชิ้น (~฿
                          {selectedPackagingSummary.totalCost.toFixed(2)})
                        </span>
                      </div>

                      {/* Boxes (Single-pick toggle) */}
                      {packagingBoxes.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 block">
                            📦 กล่องพัสดุ:
                          </span>
                          <div className="grid grid-cols-2 gap-1.5">
                            {packagingBoxes.map((b) => {
                              const active = (selectedPackagingQtys[b.id] || 0) > 0;
                              const outOfStock = (b.qty_on_hand || 0) <= 0;
                              return (
                                <button
                                  key={b.id}
                                  type="button"
                                  disabled={outOfStock || packagingDeducted}
                                  onClick={() => toggleBoxSelection(b.id)}
                                  className={`p-2 rounded-xl border text-left transition text-[11px] disabled:opacity-40 ${
                                    active
                                      ? 'bg-amber-600 text-white border-amber-600 font-bold shadow-xs'
                                      : 'bg-white text-slate-700 border-slate-200 hover:border-amber-400'
                                  }`}
                                >
                                  <div className="truncate font-semibold">
                                    {b.name.replace('กล่องไปรษณีย์ฝาชน ', '').replace('กล่องไทยโทน ', '')}
                                  </div>
                                  <div
                                    className={`text-[9px] mt-0.5 ${
                                      active ? 'text-amber-100' : 'text-slate-400'
                                    }`}
                                  >
                                    เหลือ {b.qty_on_hand} • ฿{Number(b.cost_price).toFixed(2)}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Bags & Thank-you Card (Stepper) */}
                      {packagingAccessories.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[10px] font-bold text-slate-600 block">
                            🃏 การ์ดขอบคุณ & ถุงซิป/ถุงฝากาว:
                          </span>
                          <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                            {packagingAccessories.map((acc) => {
                              const qty = selectedPackagingQtys[acc.id] || 0;
                              return (
                                <div
                                  key={acc.id}
                                  className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border text-[11px] ${
                                    qty > 0
                                      ? 'bg-white border-amber-400 text-slate-900 font-semibold'
                                      : 'bg-white/60 border-slate-200/80 text-slate-600'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate">{acc.name}</p>
                                    <p className="text-[9px] text-slate-400">
                                      เหลือ {acc.qty_on_hand} • ฿{Number(acc.cost_price).toFixed(2)}
                                    </p>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      disabled={qty <= 0 || packagingDeducted}
                                      onClick={() => adjustPackagingQty(acc.id, -1)}
                                      className="w-6 h-6 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold disabled:opacity-30"
                                    >
                                      -
                                    </button>
                                    <span className="w-5 text-center font-mono font-bold text-xs">
                                      {qty}
                                    </span>
                                    <button
                                      type="button"
                                      disabled={
                                        packagingDeducted || qty >= (acc.qty_on_hand || 0)
                                      }
                                      onClick={() => adjustPackagingQty(acc.id, 1)}
                                      className="w-6 h-6 rounded-lg bg-amber-100 hover:bg-amber-200 text-amber-900 font-bold disabled:opacity-30"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {packagingDeducted && (
                        <p className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2.5 py-1 rounded-lg">
                          ✅ ตัดสต็อกแพ็คเกจจิ้งของกล่องนี้เรียบร้อยแล้ว
                        </p>
                      )}
                    </div>
                  )}

                  {/* STEP 3 ACTION BOX: UNLOCKED ONLY WHEN ALL ITEMS VERIFIED */}
                  {packingStep === 'STEP_3_SEAL_BOX' ? (
                    <div className="p-4 bg-emerald-50 border-2 border-emerald-400 rounded-2xl space-y-3 animate-in fade-in">
                      <div className="flex items-center gap-2 text-emerald-900 font-bold text-xs">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>ขั้นตอนที่ 3: สินค้าครบทุกชิ้นแล้ว พร้อมปิดกล่องพัสดุ!</span>
                      </div>
                      <p className="text-[11px] text-emerald-800 leading-relaxed">
                        โชว์การพันบับเบิ้ลและปิดเทปกล่องพัสดุหน้ากล้องให้เรียบร้อย จากนั้นกดยืนยันเพื่อหยุดอัดและอัปโหลดคลิปผูกกับบิลอัตโนมัติ
                      </p>
                      <button
                        type="button"
                        onClick={handleConfirmSealBox}
                        className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm transition flex items-center justify-center gap-1.5 shadow-md shadow-emerald-600/25 active:scale-95"
                      >
                        <CheckCheck className="w-4 h-4" />
                        <span>✅ ยืนยันปิดกล่อง & เสร็จสิ้นการแพ็ก</span>
                      </button>
                    </div>
                  ) : (
                    <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl text-[11px] text-slate-500 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-purple-600 shrink-0" />
                      <span>ปุ่มปิดกล่องจะปลดล็อคอัตโนมัติเมื่อสแกนสินค้าครบทุกชิ้น</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Checklist Quality Reminders */}
            <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-2.5">
              <span className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>คำแนะนำการตรวจเช็คหน้ากล้อง</span>
              </span>
              <ul className="text-xs text-slate-600 space-y-1.5 list-disc pl-4">
                <li>ส่องไฟหมุนหิน 360° ให้เห็นเนื้อผลึกชัดเจนในคลิป</li>
                <li>สแกนบาร์โค้ดป้ายหินให้ติดเสียง Beep ยืนยันทีละชิ้น</li>
                <li>พันบับเบิ้ลหนา 3-4 ชั้น ใส่การ์ดขอบคุณก่อนปิดกล่อง</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      {/* ========================================================= */}
      {/* 3. RECENT PACKING RECORDS & TRACKING SEARCH INDEX         */}
      {/* ========================================================= */}
        <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-purple-600" />
                <span>คลังประวัติวิดีโอแพ็กของ (Order & Tracking Video Logs)</span>
              </h3>
              <p className="text-xs text-slate-500">
                วิดีโอทุกคลิปถูกผูกชื่อไฟล์และค้นหาได้ทันทีด้วยเลข Tracking, เลข Order หรือชื่อลูกค้า
              </p>
            </div>

            {/* Search by Tracking No or Order ID */}
            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="ค้นหาด้วยเลข Tracking หรือ Order ID..."
                value={searchHistoryQuery}
                onChange={(e) => setSearchHistoryQuery(e.target.value)}
                className="w-full pl-10 pr-8 py-2 text-xs sm:text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-purple-500 font-mono"
              />
              {searchHistoryQuery && (
                <button
                  type="button"
                  onClick={() => setSearchHistoryQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {filteredPackingRecords.length === 0 ? (
            <div className="text-center py-12 text-slate-400 space-y-2">
              <Package className="w-10 h-10 mx-auto text-slate-300 stroke-1" />
              <p className="text-sm font-semibold text-slate-600">
                {searchHistoryQuery ? `ไม่พบคลิปที่ตรงกับ "${searchHistoryQuery}"` : 'ยังไม่มีคลิปบันทึกการแพ็กในระบบ'}
              </p>
              <p className="text-xs text-slate-400">
                เมื่อสแกนเปิดกล่องและแพ็กของเสร็จ รายการจะถูกบันทึกและแสดงที่นี่ทันที
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredPackingRecords.map((rec) => {
                const trackUpper = (rec.tracking_no || '').toUpperCase();
                const isValidTracking =
                  Boolean(rec.tracking_no) && !/^(GIFT|STN|PKG|INV|PROP)-/.test(trackUpper);
                return (
                  <div
                    key={rec.id}
                    className="p-4 rounded-2xl bg-white border border-zinc-200 hover:border-zinc-300 transition space-y-3 flex flex-col justify-between"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-zinc-900 bg-zinc-100 px-2.5 py-1 rounded-lg">
                          {rec.order_no || rec.sku || 'PACK'}
                        </span>
                        <span className="text-[11px] text-zinc-400 shrink-0 tabular-nums">
                          {new Date(rec.packed_at).toLocaleString('th-TH', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 text-[11px] font-mono">
                        <Truck className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        {isValidTracking ? (
                          <span className="font-medium text-emerald-700">
                            เลขพัสดุ: {rec.tracking_no}
                          </span>
                        ) : (
                          <span className="text-zinc-400">ยังไม่ระบุเลขพัสดุ</span>
                        )}
                      </div>

                      <div className="text-xs space-y-0.5 pt-1">
                        <p className="font-medium text-zinc-900 truncate">{rec.product_name}</p>
                        <p className="text-zinc-500 truncate">
                          ผู้รับ: <span className="text-zinc-700">{rec.customer_name}</span>
                        </p>
                      </div>
                    </div>

                    {/* Actions for this record */}
                    <div className="flex items-center gap-2 pt-3 border-t border-zinc-100">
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
                        className="p-2 rounded-xl bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50 transition"
                        title="คัดลอกข้อความทักหาลูกค้าใน IG"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(rec.video_url);
                          showToast('📋 คัดลอกลิงก์วิดีโอแล้ว!');
                        }}
                        className="p-2 rounded-xl bg-white border border-zinc-200 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-50 transition"
                        title="คัดลอกลิงก์วิดีโอ"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (confirm('ยืนยันลบรายการบันทึกนี้?')) {
                            const next = packingRecords.filter((r) => r.id !== rec.id);
                            setPackingRecords(next);
                            localStorage.setItem(LS_PACKING_RECORDS, JSON.stringify(next));
                            showToast('ลบรายการสำเร็จ');
                          }
                        }}
                        className="p-2 rounded-xl bg-white border border-zinc-200 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 transition"
                        title="ลบรายการ"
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
      </main>

      {/* Video Preview Modal */}
      {previewVideoModalUrl && (
        <div
          onClick={() => setPreviewVideoModalUrl(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-slate-900 rounded-3xl overflow-hidden shadow-2xl border border-slate-800 space-y-3 p-4"
          >
            <div className="flex items-center justify-between text-white pb-2 border-b border-slate-800">
              <span className="font-bold text-sm flex items-center gap-2">
                <Video className="w-4 h-4 text-purple-400" />
                <span>คลิปวิดีโอหลักฐานการแพ็กสินค้า</span>
              </span>
              <button
                type="button"
                onClick={() => setPreviewVideoModalUrl(null)}
                className="p-1 rounded-full text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="aspect-video bg-black rounded-2xl overflow-hidden">
              <video src={previewVideoModalUrl} controls autoPlay className="w-full h-full object-contain" />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(previewVideoModalUrl);
                  showToast('📋 คัดลอกลิงก์วิดีโอแล้ว!');
                }}
                className="px-4 py-2 rounded-xl bg-purple-600 text-white font-bold text-xs hover:bg-purple-700 transition flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>คัดลอกลิงก์</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remote Mobile Camera QR Pairing Modal */}
      {showRemoteQrModal && remoteRoomId && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden">
            <div className="p-5 bg-slate-900 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-5 h-5 text-emerald-400" />
                <div>
                  <h3 className="font-bold text-sm sm:text-base">เชื่อมต่อกล้องมือถือผ่านเว็บ</h3>
                  <p className="text-[11px] text-slate-300">
                    ไม่ต้องใช้ Apple ID เดียวกัน • ไม่ต้องลงแอปเพิ่ม
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowRemoteQrModal(false);
                  if (remoteCameraStatus !== 'connected') {
                    stopRemoteCameraSession();
                  }
                }}
                className="p-1.5 rounded-full hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 text-center space-y-4">
              {(() => {
                const origin =
                  typeof window !== 'undefined'
                    ? window.location.origin
                    : 'https://crystal-inventory.vercel.app';
                const camUrl = `${origin}/packing/camera?room=${encodeURIComponent(remoteRoomId)}`;
                const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?format=svg&size=220x220&margin=0&data=${encodeURIComponent(
                  camUrl
                )}`;
                return (
                  <>
                    <div className="inline-block p-3 bg-white border-2 border-slate-200 rounded-2xl shadow-sm">
                      <img src={qrSrc} alt="QR Remote Camera" className="w-48 h-48 mx-auto" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-xs font-bold text-slate-800">
                        1. เปิดกล้องมือถือสแกน QR Code ด้านบน
                      </p>
                      <p className="text-xs text-slate-500">
                        2. กดปุ่ม <span className="font-bold text-purple-700">&quot;เปิดกล้อง &amp; ส่งภาพเข้าคอม&quot;</span> บนมือถือ
                      </p>
                    </div>
                    <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl text-[11px] text-amber-800 font-semibold flex items-center justify-center gap-2">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin text-amber-600" />
                      <span>กำลังรอสัญญาณจากมือถือ (ห้อง {remoteRoomId})...</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(camUrl);
                        showToast('📋 คัดลอกลิงก์กล้องมือถือแล้ว');
                      }}
                      className="w-full py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center justify-center gap-1.5 transition"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>คัดลอกลิงก์ไปเปิดในมือถือ</span>
                    </button>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Shipping Label Print Modal */}
      <ShippingLabelModal
        order={labelModalOrder}
        onClose={() => setLabelModalOrder(null)}
      />

      {/* Card Picker Modal: Add Freebies & Stands into Box */}
      {showExtraBoxPickerModal && selectedOrder && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-3xl w-full shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90dvh]">
            <div className="px-5 py-4 bg-gradient-to-r from-emerald-800 via-teal-800 to-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
              <div>
                <h3 className="text-base sm:text-lg font-black flex items-center gap-2">
                  <Gift className="w-5 h-5 text-emerald-300" />
                  <span>เลือกของแถม / ขาตั้งใส่ลงกล่อง</span>
                </h3>
                <p className="text-[11px] text-emerald-100/90 mt-0.5">
                  บิล {selectedOrder.order_no} • ระบบจะตัดสต็อกและนำต้นทุนไปคำนวณในบิลให้อัตโนมัติ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowExtraBoxPickerModal(false)}
                className="p-2 rounded-full hover:bg-white/10 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-3 border-b border-slate-100 shrink-0">
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setExtraPickerTab('STONE_FREEBIE')}
                  className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
                    extraPickerTab === 'STONE_FREEBIE'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Gem className="w-3.5 h-3.5" />
                  <span>หินของแถม ({extraCatalog.STONE_FREEBIE.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExtraPickerTab('GIFT_NON_STONE')}
                  className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
                    extraPickerTab === 'GIFT_NON_STONE'
                      ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Gift className="w-3.5 h-3.5" />
                  <span>ของแถม ({extraCatalog.GIFT_NON_STONE.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setExtraPickerTab('STAND')}
                  className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
                    extraPickerTab === 'STAND'
                      ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" />
                  <span>ขาตั้ง ({extraCatalog.STAND.length})</span>
                </button>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={extraPickerSearch}
                  onChange={(e) => setExtraPickerSearch(e.target.value)}
                  placeholder="ค้นหา SKU, ชื่อรายการ หรือหมวดหมู่..."
                  className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="p-4 sm:p-5 overflow-y-auto flex-1 bg-slate-50/70">
              {filteredExtraCatalog.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-sm">
                  ไม่มีรายการคงเหลือในหมวดนี้
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {filteredExtraCatalog.map((item) => {
                    const qty = extraPickerQtys[item.id] || 0;
                    const maxQty = Number(item.qty_on_hand) || 0;
                    const selected = qty > 0;
                    return (
                      <div
                        key={item.id}
                        onClick={() => {
                          if (qty === 0) adjustExtraPickerQty(item, 1);
                        }}
                        className={`rounded-2xl border p-3 bg-white transition flex flex-col justify-between gap-2.5 cursor-pointer ${
                          selected
                            ? 'border-emerald-500 ring-2 ring-emerald-500/20 shadow-sm'
                            : 'border-slate-200 hover:border-emerald-300'
                        }`}
                      >
                        <div className="flex gap-2.5 items-start">
                          <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
                            {item.r2_thumbnail_url ? (
                              <img
                                src={item.r2_thumbnail_url}
                                alt={item.name}
                                className="w-full h-full object-cover"
                              />
                            ) : extraPickerTab === 'STAND' ? (
                              <Layers className="w-6 h-6 text-purple-400" />
                            ) : extraPickerTab === 'STONE_FREEBIE' ? (
                              <Gem className="w-6 h-6 text-emerald-400" />
                            ) : (
                              <Gift className="w-6 h-6 text-teal-400" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 truncate">
                                {item.sku}
                              </span>
                              <span className="text-[10px] font-bold text-slate-500 shrink-0">
                                เหลือ {maxQty}
                              </span>
                            </div>
                            <h4 className="text-xs font-bold text-slate-900 mt-1 line-clamp-2">
                              {item.name}
                            </h4>
                            <p className="text-[10px] text-slate-500 truncate mt-0.5">
                              {item.stone_type || '-'}
                            </p>
                          </div>
                        </div>

                        <div
                          className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="text-[11px] font-bold text-slate-700">
                            ต้นทุน ฿{formatUnitCost(item.cost_price)}
                          </span>
                          {qty === 0 ? (
                            <button
                              type="button"
                              onClick={() => adjustExtraPickerQty(item, 1)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[11px] transition"
                            >
                              + เลือก
                            </button>
                          ) : (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => adjustExtraPickerQty(item, -1)}
                                className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center"
                              >
                                <Minus className="w-3 h-3" />
                              </button>
                              <span className="min-w-[1.5rem] text-center text-xs font-black text-emerald-700">
                                {qty}
                              </span>
                              <button
                                type="button"
                                disabled={qty >= maxQty}
                                onClick={() => adjustExtraPickerQty(item, 1)}
                                className="w-7 h-7 rounded-lg bg-emerald-100 hover:bg-emerald-200 text-emerald-800 flex items-center justify-center disabled:opacity-40"
                              >
                                <Plus className="w-3 h-3" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-5 py-4 bg-white border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
              <div className="text-xs font-bold text-slate-700">
                เลือกแล้ว{' '}
                <span className="text-emerald-700">{selectedExtraSummary.count} ชิ้น</span>{' '}
                • คิดต้นทุนเพิ่ม{' '}
                <span className="text-rose-600">
                  +฿{selectedExtraSummary.totalCost.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowExtraBoxPickerModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  disabled={isSavingExtraItems || selectedExtraSummary.count === 0}
                  onClick={handleConfirmAddExtraItems}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black shadow-sm disabled:opacity-40 transition"
                >
                  {isSavingExtraItems
                    ? 'กำลังบันทึก...'
                    : 'ยืนยันใส่ลงกล่อง & คิดต้นทุน'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-20 md:bottom-8 right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2 text-xs sm:text-sm font-semibold border border-slate-800 animate-in fade-in slide-in-from-bottom-2">
          <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}
