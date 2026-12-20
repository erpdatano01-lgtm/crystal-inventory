'use client';

import React, { useState, useEffect } from 'react';
import Navbar from '@/components/Navbar';
import TeamManagementSection from '@/components/TeamManagementSection';
import AccountSection from '@/components/AccountSection';
import {
  OverviewShopSection,
  SalesShippingSection,
  CostsAccountingSection,
} from '@/components/UnifiedSettingsSections';
import { ShopPreferences } from '@/types';
import { DEFAULT_SHOP_PREFERENCES } from '@/lib/shopConstants';
import {
  Settings,
  Gem,
  Plus,
  Pencil,
  Trash2,
  RotateCcw,
  Sparkles,
  Check,
  X,
  Search,
  Layers,
  HelpCircle,
  AlertCircle,
  Tag,
  Eye,
  EyeOff,
  ShieldCheck,
  Printer,
  Bluetooth,
  Usb,
  Loader2,
  Rows2,
  Users,
  LayoutDashboard,
  ShoppingBag,
  Receipt,
  Store,
  Truck,
  Calculator,
  UserCircle2,
} from 'lucide-react';
import {
  BarcodeLabelConfig,
  DEFAULT_BARCODE_CONFIG,
  BARCODE_SIZE_PRESETS,
  NiimbotPaperType,
  PrinterModelProfile,
  SplitSheetMode,
  getSavedBarcodeConfig,
  saveBarcodeConfig,
  getSavedNiimbotDensity,
  saveNiimbotDensity,
  getSavedNiimbotDpi,
  saveNiimbotDpi,
  getNiimbotRollMemoryKey,
  getRememberedNiimbotRollConfig,
  hasConfiguredNiimbotRoll,
  markNiimbotRollConfigured,
} from '@/lib/barcodeGenerator';
import NiimbotPaperSetupModal from '@/components/NiimbotPaperSetupModal';
import {
  connectNiimbotBluetooth,
  connectNiimbotSerial,
  disconnectNiimbot,
  getNiimbotConnectionInfo,
  onNiimbotConnectionChange,
  readNiimbotRfid,
  setNiimbotDpi,
  NiimbotConnectionInfo,
  NiimbotRfidInfo,
} from '@/lib/niimbotDirectPrint';
import {
  StoneShapeItem,
  StoneTypeItem,
  getStoneShapes,
  saveStoneShapes,
  resetStoneShapes,
  getStoneTypes,
  saveStoneTypes,
  resetStoneTypes,
  suggestAbbreviation,
  groupStoneTypes,
  getHideCostPreference,
  setHideCostPreference,
  fetchCloudSettings,
} from '@/lib/settingsService';

type SettingsCategory = 'overview' | 'inventory' | 'sales' | 'costs';
type SettingsSubTab =
  | 'shop-profile'
  | 'team'
  | 'account'
  | 'shapes'
  | 'stones'
  | 'printer'
  | 'tester'
  | 'sales-defaults'
  | 'privacy'
  | 'accounting';

const CATEGORY_DEFAULT_TAB: Record<SettingsCategory, SettingsSubTab> = {
  overview: 'shop-profile',
  inventory: 'shapes',
  sales: 'sales-defaults',
  costs: 'privacy',
};

export default function SettingsPage() {
  const [activeCategory, setActiveCategory] = useState<SettingsCategory>('overview');
  const [activeTab, setActiveTab] = useState<SettingsSubTab>('shop-profile');
  const [hideCost, setHideCost] = useState(true);
  const [preferences, setPreferences] = useState<ShopPreferences>(DEFAULT_SHOP_PREFERENCES);
  const [savingPreferences, setSavingPreferences] = useState(false);

  const selectCategory = (cat: SettingsCategory) => {
    setActiveCategory(cat);
    setActiveTab(CATEGORY_DEFAULT_TAB[cat]);
  };

  // Printer & NIIMBOT state (shared via localStorage with BarcodePrintModal)
  const [printerConfig, setPrinterConfig] = useState<BarcodeLabelConfig>(DEFAULT_BARCODE_CONFIG);
  const [niimbotConn, setNiimbotConn] = useState<NiimbotConnectionInfo>({
    connected: false,
    deviceName: '',
    transport: null,
    dpi: 300,
  });
  const [niimbotDensity, setNiimbotDensity] = useState<number>(1);
  const [niimbotDpiState, setNiimbotDpiState] = useState<203 | 300>(300);
  const [isConnectingPrinter, setIsConnectingPrinter] = useState(false);
  const [isReadingRfid, setIsReadingRfid] = useState(false);
  const [showPaperSetupModal, setShowPaperSetupModal] = useState(false);
  const [pendingRollKey, setPendingRollKey] = useState<string>('no_rfid_default');
  const [printerStatus, setPrinterStatus] = useState<string>('');
  const [printerError, setPrinterError] = useState<string>('');
  const [printerWidthInput, setPrinterWidthInput] = useState<string>(String(DEFAULT_BARCODE_CONFIG.widthCm));
  const [printerHeightInput, setPrinterHeightInput] = useState<string>(String(DEFAULT_BARCODE_CONFIG.heightCm));

  // Shapes state
  const [shapes, setShapes] = useState<StoneShapeItem[]>([]);
  const [shapeSearch, setShapeSearch] = useState('');
  const [editingShape, setEditingShape] = useState<StoneShapeItem | null>(null);
  const [isAddingShape, setIsAddingShape] = useState(false);
  const [shapeForm, setShapeForm] = useState<{
    id: string;
    code: string;
    nameEn: string;
    nameTh: string;
    desc: string;
  }>({
    id: '',
    code: '',
    nameEn: '',
    nameTh: '',
    desc: '',
  });

  // Stones state
  const [stones, setStones] = useState<StoneTypeItem[]>([]);
  const [stoneSearch, setStoneSearch] = useState('');
  const [editingStone, setEditingStone] = useState<StoneTypeItem | null>(null);
  const [isAddingStone, setIsAddingStone] = useState(false);
  const [stoneForm, setStoneForm] = useState<{
    id: string;
    code: string;
    nameEn: string;
    nameTh: string;
  }>({
    id: '',
    code: '',
    nameEn: '',
    nameTh: '',
  });

  // SKU Tester state
  const [testShapeId, setTestShapeId] = useState<string>('Sphere');
  const [testStoneId, setTestStoneId] = useState<string>('Amethyst');
  const [testNumber, setTestNumber] = useState<number>(1);

  // Toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 2500);
  };

  // Load settings on mount (cache first, then live cloud sync)
  useEffect(() => {
    setShapes(getStoneShapes());
    setStones(getStoneTypes());
    setHideCost(getHideCostPreference());

    const savedCfg = getSavedBarcodeConfig();
    setPrinterConfig(savedCfg);
    setPrinterWidthInput(String(savedCfg.widthCm));
    setPrinterHeightInput(String(savedCfg.heightCm));
    setNiimbotDensity(getSavedNiimbotDensity());
    const savedDpi = getSavedNiimbotDpi();
    setNiimbotDpiState(savedDpi);
    setNiimbotDpi(savedDpi);
    setNiimbotConn(getNiimbotConnectionInfo());

    const unsubscribe = onNiimbotConnectionChange((info) => {
      setNiimbotConn(info);
    });

    fetchCloudSettings().then((cloud) => {
      if (cloud) {
        if (cloud.shapes && cloud.shapes.length > 0) setShapes(cloud.shapes);
        if (cloud.stones && cloud.stones.length > 0) setStones(cloud.stones);
        if (typeof cloud.hideCost === 'boolean') setHideCost(cloud.hideCost);
      }
    });

    fetch('/api/settings', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.preferences) {
          setPreferences({ ...DEFAULT_SHOP_PREFERENCES, ...data.preferences });
        }
      })
      .catch(() => {});

    return () => {
      unsubscribe();
    };
  }, []);

  const handleSavePreferences = async (next: ShopPreferences) => {
    setSavingPreferences(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferences: next }),
      });
      const data = await res.json();
      if (res.ok && data?.preferences) {
        setPreferences({ ...DEFAULT_SHOP_PREFERENCES, ...data.preferences });
        showToast('บันทึกการตั้งค่าเรียบร้อยแล้ว');
      }
    } finally {
      setSavingPreferences(false);
    }
  };

  // ----------------------------------------------------
  // PRINTER & NIIMBOT HANDLERS
  // ----------------------------------------------------
  const updatePrinterConfig = (patch: Partial<BarcodeLabelConfig>) => {
    setPrinterConfig((prev) => {
      const next = { ...prev, ...patch };
      saveBarcodeConfig(next);
      if (patch.widthCm !== undefined) setPrinterWidthInput(String(next.widthCm));
      if (patch.heightCm !== undefined) setPrinterHeightInput(String(next.heightCm));
      return next;
    });
  };

  const handleSetPrinterDensity = (lvl: number) => {
    setNiimbotDensity(lvl);
    saveNiimbotDensity(lvl);
    showToast(`บันทึกความเข้มหมึก NIIMBOT ระดับ ${lvl} แล้ว`);
  };

  const handleSetPrinterDpi = (dpiVal: 203 | 300) => {
    setNiimbotDpiState(dpiVal);
    setNiimbotDpi(dpiVal);
    saveNiimbotDpi(dpiVal);
    showToast(`บันทึกความละเอียด ${dpiVal} DPI แล้ว`);
  };

  const formatPaperTypeLabel = (pt?: number) => {
    if (pt === 1) return 'Gap';
    if (pt === 2) return 'Black Mark';
    if (pt === 3) return 'Continuous';
    return pt !== undefined ? `#${pt}` : 'Gap';
  };

  const isRfidSizeMatching = Boolean(
    niimbotConn.rfidInfo?.widthMm &&
      niimbotConn.rfidInfo?.heightMm &&
      Math.abs(printerConfig.widthCm - Math.min(5.0, Math.max(1.5, Math.round((niimbotConn.rfidInfo.widthMm / 10) * 10) / 10))) < 0.01 &&
      Math.abs(printerConfig.heightCm - Math.min(15.0, Math.max(1.0, Math.round((niimbotConn.rfidInfo.heightMm / 10) * 10) / 10))) < 0.01
  );

  const applyRfidSizeIfClear = (rfid?: NiimbotRfidInfo | null): boolean => {
    const validPaperType =
      rfid?.paperType === 1 || rfid?.paperType === 2 || rfid?.paperType === 3
        ? (rfid.paperType as NiimbotPaperType)
        : undefined;

    if (!rfid?.widthMm || !rfid?.heightMm) {
      const rollKey = getNiimbotRollMemoryKey(rfid);
      const remembered = getRememberedNiimbotRollConfig(rollKey);
      if (remembered) {
        updatePrinterConfig(remembered);
        return true;
      }
      if (validPaperType !== undefined) {
        updatePrinterConfig({ paperType: validPaperType });
      }
      return false;
    }
    const wCm = Math.min(5.0, Math.max(1.5, Math.round((rfid.widthMm / 10) * 10) / 10));
    const hCm = Math.min(15.0, Math.max(1.0, Math.round((rfid.heightMm / 10) * 10) / 10));
    updatePrinterConfig({
      widthCm: wCm,
      heightCm: hCm,
      ...(validPaperType !== undefined ? { paperType: validPaperType } : {}),
      ...(rfid.paperBackground ? { paperBackground: rfid.paperBackground } : {}),
    });
    return true;
  };

  const handleConnectPrinterBle = async () => {
    if (isConnectingPrinter) return;
    setIsConnectingPrinter(true);
    setPrinterError('');
    setPrinterStatus('กำลังค้นหาเครื่องปริ้น NIIMBOT ผ่าน Bluetooth...');
    try {
      const info = await connectNiimbotBluetooth();
      const syncedDpi = info.detectedDpi ?? niimbotDpiState;
      setNiimbotDpiState(syncedDpi);
      setNiimbotDpi(syncedDpi);
      saveNiimbotDpi(syncedDpi);
      setNiimbotConn(getNiimbotConnectionInfo());
      const applied = applyRfidSizeIfClear(info.rfidInfo);
      if (!applied) {
        const rollKey = getNiimbotRollMemoryKey(info.rfidInfo);
        if (!hasConfiguredNiimbotRoll(rollKey)) {
          setPendingRollKey(rollKey);
          setShowPaperSetupModal(true);
        }
      }
      const rfidNote = applied && info.rfidInfo?.widthMm && info.rfidInfo?.heightMm
        ? ` • ปรับขนาดตาม RFID: ${info.rfidInfo.widthMm}×${info.rfidInfo.heightMm} mm`
        : '';
      setPrinterStatus(`เชื่อมต่อสำเร็จ: ${info.deviceName} (${syncedDpi} DPI)${rfidNote}`);
    } catch (err: unknown) {
      setPrinterStatus('');
      setPrinterError(err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อ Bluetooth ได้');
    } finally {
      setIsConnectingPrinter(false);
    }
  };

  const handleConnectPrinterUsb = async () => {
    if (isConnectingPrinter) return;
    setIsConnectingPrinter(true);
    setPrinterError('');
    setPrinterStatus('กำลังเชื่อมต่อเครื่องปริ้น NIIMBOT ผ่านสาย USB...');
    try {
      const info = await connectNiimbotSerial();
      const syncedDpi = info.detectedDpi ?? niimbotDpiState;
      setNiimbotDpiState(syncedDpi);
      setNiimbotDpi(syncedDpi);
      saveNiimbotDpi(syncedDpi);
      setNiimbotConn(getNiimbotConnectionInfo());
      const applied = applyRfidSizeIfClear(info.rfidInfo);
      if (!applied) {
        const rollKey = getNiimbotRollMemoryKey(info.rfidInfo);
        if (!hasConfiguredNiimbotRoll(rollKey)) {
          setPendingRollKey(rollKey);
          setShowPaperSetupModal(true);
        }
      }
      const rfidNote = applied && info.rfidInfo?.widthMm && info.rfidInfo?.heightMm
        ? ` • ปรับขนาดตาม RFID: ${info.rfidInfo.widthMm}×${info.rfidInfo.heightMm} mm`
        : '';
      setPrinterStatus(`เชื่อมต่อสาย USB สำเร็จ: ${info.deviceName} (${syncedDpi} DPI)${rfidNote}`);
    } catch (err: unknown) {
      setPrinterStatus('');
      setPrinterError(err instanceof Error ? err.message : 'ไม่สามารถเชื่อมต่อสาย USB ได้');
    } finally {
      setIsConnectingPrinter(false);
    }
  };

  const handleDisconnectPrinter = async () => {
    await disconnectNiimbot();
    setNiimbotConn(getNiimbotConnectionInfo());
    setPrinterStatus('');
    setPrinterError('');
  };

  const handleReadPrinterRfid = async () => {
    if (isReadingRfid || !niimbotConn.connected) return;
    setIsReadingRfid(true);
    setPrinterError('');
    try {
      const rfid = await readNiimbotRfid();
      setNiimbotConn(getNiimbotConnectionInfo());
      if (rfid) {
        const applied = applyRfidSizeIfClear(rfid);
        if (!applied) {
          const rollKey = getNiimbotRollMemoryKey(rfid);
          if (!hasConfiguredNiimbotRoll(rollKey)) {
            setPendingRollKey(rollKey);
            setShowPaperSetupModal(true);
          }
        }
        setPrinterStatus(
          applied && rfid.widthMm && rfid.heightMm
            ? `อ่าน RFID สำเร็จ: ${rfid.barcode || ''} (${rfid.widthMm}×${rfid.heightMm} mm) และปรับขนาดเริ่มต้นแล้ว`
            : `อ่าน RFID สำเร็จ: ${rfid.barcode || rfid.uuid || 'พบแท็ก RFID'}`
        );
      } else {
        const rollKey = getNiimbotRollMemoryKey(null);
        if (!hasConfiguredNiimbotRoll(rollKey)) {
          setPendingRollKey(rollKey);
          setShowPaperSetupModal(true);
        }
        setPrinterStatus('ไม่พบแท็ก RFID บนสติกเกอร์ม้วนนี้ (ใช้ขนาดที่ตั้งเองได้ตามปกติ)');
      }
    } finally {
      setIsReadingRfid(false);
    }
  };

  const handleResetPrinterDefaults = () => {
    updatePrinterConfig(DEFAULT_BARCODE_CONFIG);
    handleSetPrinterDensity(1);
    handleSetPrinterDpi(300);
    showToast('คืนค่าเริ่มต้นเครื่องพิมพ์และฉลากบาร์โค้ดแล้ว');
  };

  // ----------------------------------------------------
  // SHAPES HANDLERS
  // ----------------------------------------------------
  const handleOpenAddShape = () => {
    setShapeForm({ id: '', code: '', nameEn: '', nameTh: '', desc: '' });
    setIsAddingShape(true);
    setEditingShape(null);
  };

  const handleOpenEditShape = (sh: StoneShapeItem) => {
    // Try to extract English & Thai
    const match = sh.label.match(/^(.*?)\s*(?:\((.*?)\))?$/);
    const nameEn = match ? match[1].replace(/^\d+\.\s*/, '').trim() : sh.id;
    const nameTh = match && match[2] ? match[2].trim() : '';

    setShapeForm({
      id: sh.id,
      code: sh.code,
      nameEn,
      nameTh,
      desc: sh.desc || '',
    });
    setEditingShape(sh);
    setIsAddingShape(false);
  };

  const handleShapeNameEnChange = (enName: string) => {
    const updated = { ...shapeForm, nameEn: enName, id: enName.trim() };
    // Auto detect unique suggestion (never collides with existing shape codes)
    if (!editingShape) {
      const existingCodes = shapes.map((s) => s.code);
      updated.code = suggestAbbreviation(enName, existingCodes);
    }
    setShapeForm(updated);
  };

  // Real-time duplicate checks for Shape Modal
  const otherShapes = shapes.filter((s) => s.id !== editingShape?.id);
  const conflictingShapeByName = shapeForm.nameEn.trim()
    ? otherShapes.find(
        (s) => s.id.toLowerCase() === shapeForm.nameEn.trim().toLowerCase()
      )
    : undefined;
  const conflictingShapeByCode = shapeForm.code.trim()
    ? otherShapes.find(
        (s) => s.code.toUpperCase() === shapeForm.code.trim().toUpperCase()
      )
    : undefined;
  const suggestedUniqueShapeCode = suggestAbbreviation(
    shapeForm.nameEn || 'SHAPE',
    otherShapes.map((s) => s.code)
  );

  // Check if saved shapes list already has any duplicate codes (from prior localStorage)
  const duplicateShapeCodes = shapes.filter(
    (sh, idx) =>
      shapes.findIndex(
        (other) => other.code.toUpperCase() === sh.code.toUpperCase()
      ) !== idx
  );

  const handleFixDuplicateShapeCodes = () => {
    const used: string[] = [];
    const fixed = shapes.map((sh) => {
      const upper = sh.code.toUpperCase();
      if (!used.includes(upper)) {
        used.push(upper);
        return sh;
      }
      const nextCode = suggestAbbreviation(sh.id, used);
      used.push(nextCode.toUpperCase());
      return { ...sh, code: nextCode };
    });
    setShapes(fixed);
    saveStoneShapes(fixed);
    showToast('ปรับแก้ตัวย่อรูปทรงที่ซ้ำกันให้ไม่ซ้ำเรียบร้อยแล้ว!');
  };

  const handleSaveShape = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = shapeForm.nameEn.trim() || shapeForm.id.trim();
    const cleanCode = shapeForm.code.trim().toUpperCase();

    if (!cleanId || !cleanCode) {
      alert('กรุณากรอกชื่อทรงหิน และตัวย่อ SKU');
      return;
    }

    const dupName = otherShapes.find(
      (s) => s.id.toLowerCase() === cleanId.toLowerCase()
    );
    if (dupName) {
      alert(`มีรูปทรง "${dupName.label}" อยู่ในระบบแล้ว กรุณาใช้ชื่ออื่น`);
      return;
    }

    const dupCode = otherShapes.find(
      (s) => s.code.toUpperCase() === cleanCode
    );
    if (dupCode) {
      alert(
        `ตัวย่อ SKU "${cleanCode}" ถูกใช้ไปแล้วโดย "${dupCode.label}"\nไม่สามารถใช้ตัวย่อซ้ำกันได้เพราะจะทำให้รหัส SKU ชนกัน (แนะนำให้ใช้ "${suggestedUniqueShapeCode}")`
      );
      return;
    }

    const fullLabel = shapeForm.nameTh.trim()
      ? `${cleanId} (${shapeForm.nameTh.trim()})`
      : cleanId;

    let updatedList: StoneShapeItem[];

    if (editingShape) {
      updatedList = shapes.map((sh) =>
        sh.id === editingShape.id
          ? {
              ...sh,
              id: cleanId,
              code: cleanCode,
              label: fullLabel,
              desc: shapeForm.desc.trim(),
            }
          : sh
      );
      showToast(`แก้ไขทรงหิน ${cleanId} [${cleanCode}] เรียบร้อย!`);
    } else {
      const newItem: StoneShapeItem = {
        id: cleanId,
        code: cleanCode,
        label: fullLabel,
        desc: shapeForm.desc.trim(),
        isDefault: false,
      };
      updatedList = [...shapes, newItem];
      showToast(`เพิ่มทรงหิน ${cleanId} [${cleanCode}] เรียบร้อย!`);
    }

    setShapes(updatedList);
    saveStoneShapes(updatedList);
    setIsAddingShape(false);
    setEditingShape(null);
  };

  const handleDeleteShape = (id: string) => {
    if (shapes.length <= 1) {
      alert('ต้องมีรูปทรงหินอย่างน้อย 1 รายการ');
      return;
    }
    if (confirm(`คุณต้องการลบรูปทรง "${id}" ใช่หรือไม่?`)) {
      const updated = shapes.filter((sh) => sh.id !== id);
      setShapes(updated);
      saveStoneShapes(updated);
      showToast(`ลบรูปทรง ${id} เรียบร้อยแล้ว`);
    }
  };

  const handleResetShapes = () => {
    if (confirm('ต้องการคืนค่ารูปทรงหินทั้งหมดกลับเป็นค่าเริ่มต้น 8 ทรงมาตรฐานใช่หรือไม่?')) {
      const defaults = resetStoneShapes();
      setShapes(defaults);
      showToast('คืนค่ารูปทรงเริ่มต้นเรียบร้อยแล้ว');
    }
  };

  // ----------------------------------------------------
  // STONES HANDLERS
  // ----------------------------------------------------
  const handleOpenAddStone = () => {
    setStoneForm({ id: '', code: '', nameEn: '', nameTh: '' });
    setIsAddingStone(true);
    setEditingStone(null);
  };

  const handleOpenEditStone = (st: StoneTypeItem) => {
    const match = st.label.match(/^(.*?)\s*(?:\((.*?)\))?$/);
    const nameEn = match ? match[1].trim() : st.id;
    const nameTh = match && match[2] ? match[2].trim() : '';

    setStoneForm({
      id: st.id,
      code: st.code,
      nameEn,
      nameTh,
    });
    setEditingStone(st);
    setIsAddingStone(false);
  };

  const handleStoneNameEnChange = (enName: string) => {
    const updated = { ...stoneForm, nameEn: enName, id: enName.trim() };
    if (!editingStone) {
      const existingCodes = stones.map((s) => s.code);
      updated.code = suggestAbbreviation(enName, existingCodes);
    }
    setStoneForm(updated);
  };

  // Real-time duplicate checks for Stone Modal
  const otherStones = stones.filter((s) => s.id !== editingStone?.id);
  const conflictingStoneByName = stoneForm.nameEn.trim()
    ? otherStones.find(
        (s) => s.id.toLowerCase() === stoneForm.nameEn.trim().toLowerCase()
      )
    : undefined;
  const conflictingStoneByCode = stoneForm.code.trim()
    ? otherStones.find(
        (s) => s.code.toUpperCase() === stoneForm.code.trim().toUpperCase()
      )
    : undefined;
  const suggestedUniqueStoneCode = suggestAbbreviation(
    stoneForm.nameEn || 'STONE',
    otherStones.map((s) => s.code)
  );

  // Check if saved stones list already has any duplicate codes (from prior localStorage)
  const duplicateStoneCodes = stones.filter(
    (st, idx) =>
      stones.findIndex(
        (other) => other.code.toUpperCase() === st.code.toUpperCase()
      ) !== idx
  );

  const handleFixDuplicateStoneCodes = () => {
    const used: string[] = [];
    const fixed = stones.map((st) => {
      const upper = st.code.toUpperCase();
      if (!used.includes(upper)) {
        used.push(upper);
        return st;
      }
      const nextCode = suggestAbbreviation(st.id, used);
      used.push(nextCode.toUpperCase());
      return { ...st, code: nextCode };
    });
    setStones(fixed);
    saveStoneTypes(fixed);
    showToast('ปรับแก้ตัวย่อชนิดหินที่ซ้ำกันให้ไม่ซ้ำเรียบร้อยแล้ว!');
  };

  const handleSaveStone = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = stoneForm.nameEn.trim() || stoneForm.id.trim();
    const cleanCode = stoneForm.code.trim().toUpperCase();

    if (!cleanId || !cleanCode) {
      alert('กรุณากรอกชื่อชนิดหิน และตัวย่อ SKU');
      return;
    }

    const dupName = otherStones.find(
      (s) => s.id.toLowerCase() === cleanId.toLowerCase()
    );
    if (dupName) {
      alert(`มีชนิดหิน "${dupName.label}" อยู่ในระบบแล้ว กรุณาใช้ชื่ออื่น`);
      return;
    }

    const dupCode = otherStones.find(
      (s) => s.code.toUpperCase() === cleanCode
    );
    if (dupCode) {
      alert(
        `ตัวย่อ SKU "${cleanCode}" ถูกใช้ไปแล้วโดย "${dupCode.label}"\nไม่สามารถใช้ตัวย่อซ้ำกันได้เพราะจะทำให้รหัส SKU ชนกัน (แนะนำให้ใช้ "${suggestedUniqueStoneCode}")`
      );
      return;
    }

    const fullLabel = stoneForm.nameTh.trim()
      ? `${cleanId} (${stoneForm.nameTh.trim()})`
      : cleanId;

    let updatedList: StoneTypeItem[];

    if (editingStone) {
      updatedList = stones.map((st) =>
        st.id === editingStone.id
          ? {
              ...st,
              id: cleanId,
              code: cleanCode,
              label: fullLabel,
            }
          : st
      );
      showToast(`แก้ไขชนิดหิน ${cleanId} [${cleanCode}] เรียบร้อย!`);
    } else {
      const newItem: StoneTypeItem = {
        id: cleanId,
        code: cleanCode,
        label: fullLabel,
        isDefault: false,
      };
      updatedList = [...stones, newItem];
      showToast(`เพิ่มชนิดหิน ${cleanId} [${cleanCode}] เรียบร้อย!`);
    }

    setStones(updatedList);
    saveStoneTypes(updatedList);
    setIsAddingStone(false);
    setEditingStone(null);
  };

  const handleDeleteStone = (id: string) => {
    if (stones.length <= 1) {
      alert('ต้องมีชนิดหินอย่างน้อย 1 รายการ');
      return;
    }
    if (confirm(`คุณต้องการลบชนิดหิน "${id}" ใช่หรือไม่?`)) {
      const updated = stones.filter((st) => st.id !== id);
      setStones(updated);
      saveStoneTypes(updated);
      showToast(`ลบชนิดหิน ${id} เรียบร้อยแล้ว`);
    }
  };

  const handleResetStones = () => {
    if (confirm('ต้องการคืนค่าชนิดหินทั้งหมดกลับเป็นค่ามาตรฐาน 17 ชนิดใช่หรือไม่?')) {
      const defaults = resetStoneTypes();
      setStones(defaults);
      showToast('คืนค่าชนิดหินเริ่มต้นเรียบร้อยแล้ว');
    }
  };

  // Filtered lists
  const filteredShapes = shapes.filter(
    (s) =>
      s.id.toLowerCase().includes(shapeSearch.toLowerCase()) ||
      s.code.toLowerCase().includes(shapeSearch.toLowerCase()) ||
      s.label.toLowerCase().includes(shapeSearch.toLowerCase())
  );

  const filteredStones = stones.filter(
    (s) =>
      s.id.toLowerCase().includes(stoneSearch.toLowerCase()) ||
      s.code.toLowerCase().includes(stoneSearch.toLowerCase()) ||
      s.label.toLowerCase().includes(stoneSearch.toLowerCase())
  );

  // Compute test SKU
  const matchedTestShape = shapes.find((s) => s.id === testShapeId) || shapes[0];
  const matchedTestStone = stones.find((s) => s.id === testStoneId) || stones[0];
  const testShapeCode = matchedTestShape ? matchedTestShape.code : 'RAW';
  const testStoneCode = matchedTestStone ? matchedTestStone.code : 'CRY';
  const computedSku = `${testShapeCode}-${testStoneCode}-${String(testNumber).padStart(3, '0')}`;

  return (
    <div className="min-h-screen flex flex-col pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:pb-16 bg-[#fafafa] md:pl-64 pt-[calc(4rem+env(safe-area-inset-top))] md:pt-0">
      <Navbar />

      {/* Floating Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-24 md:bottom-8 right-4 md:right-8 z-50 bg-zinc-900 text-white px-4 py-2.5 rounded-xl flex items-center gap-2 text-xs sm:text-sm font-medium border border-zinc-800">
          <Sparkles className="w-4 h-4 text-zinc-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      <main className="max-w-7xl w-full mx-auto px-5 sm:px-8 py-6 sm:py-8 space-y-5 flex-1">
        {/* Header */}
        <div className="pb-5 border-b border-zinc-200">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900">
            ศูนย์รวมการตั้งค่าระบบทั้งหมด
          </h1>
          <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">
            จัดการครบทุกหมวดหมู่ในที่เดียว: ภาพรวมร้าน &amp; ทีมงาน, คลังสินค้า, การขาย &amp; จัดส่ง และต้นทุน &amp; บัญชี
          </p>
        </div>

        {/* 4 Main Category Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {(
            [
              {
                id: 'overview',
                label: 'ภาพรวม',
                desc: 'ข้อมูลร้าน, แพ็กเกจ & ทีมงาน',
                icon: LayoutDashboard,
              },
              {
                id: 'inventory',
                label: 'คลังสินค้า',
                desc: 'ทรงหิน, ชนิดหิน, SKU & เครื่องพิมพ์',
                icon: Layers,
              },
              {
                id: 'sales',
                label: 'การขาย & จัดส่ง',
                desc: 'ค่าส่ง, ส่งฟรี & ใบปะหน้า',
                icon: ShoppingBag,
              },
              {
                id: 'costs',
                label: 'ต้นทุน & บัญชี',
                desc: 'ซ่อนทุน, ตัวคูณราคา, Export & ล้างข้อมูล',
                icon: Receipt,
              },
            ] as const
          ).map((cat) => {
            const Icon = cat.icon;
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => selectCategory(cat.id)}
                className={`p-3.5 rounded-2xl border text-left transition cursor-pointer flex items-start gap-3 ${
                  isActive
                    ? 'bg-zinc-900 text-white border-zinc-900 shadow-sm'
                    : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300'
                }`}
              >
                <span
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                    isActive ? 'bg-white/15 text-white' : 'bg-slate-100 text-slate-700'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-bold truncate">{cat.label}</div>
                  <div
                    className={`text-[11px] truncate mt-0.5 ${
                      isActive ? 'text-zinc-300' : 'text-slate-500'
                    }`}
                  >
                    {cat.desc}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Sub-tabs inside selected category */}
        {activeCategory === 'overview' && (
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('shop-profile')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'shop-profile'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Store className="w-3.5 h-3.5 text-zinc-700" />
              <span>ข้อมูลร้านค้า &amp; แพ็กเกจ</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('team')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'team'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-purple-600" />
              <span>ทีมงาน &amp; สิทธิ์</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('account')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'account'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCircle2 className="w-3.5 h-3.5 text-zinc-700" />
              <span>บัญชีผู้ใช้ (Account)</span>
            </button>
          </div>
        )}

        {activeCategory === 'inventory' && (
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('shapes')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'shapes'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-purple-600" />
              <span>รูปทรงหิน</span>
              <span className="text-[11px] px-1.5 rounded-md bg-purple-100 text-purple-800 tabular-nums">
                {shapes.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('stones')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'stones'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Gem className="w-3.5 h-3.5 text-indigo-600" />
              <span>ชนิดหิน &amp; แร่</span>
              <span className="text-[11px] px-1.5 rounded-md bg-indigo-100 text-indigo-800 tabular-nums">
                {stones.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('printer')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'printer'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Printer className="w-3.5 h-3.5 text-indigo-600" />
              <span>เครื่องพิมพ์ &amp; บาร์โค้ด</span>
              {niimbotConn.connected && (
                <span className="w-2 h-2 rounded-full bg-emerald-500" title="NIIMBOT เชื่อมต่ออยู่" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('tester')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'tester'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>ทดลองสร้าง SKU</span>
            </button>
          </div>
        )}

        {activeCategory === 'sales' && (
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('sales-defaults')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'sales-defaults'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Truck className="w-3.5 h-3.5 text-blue-600" />
              <span>ค่าส่ง, ส่งฟรี &amp; ใบปะหน้า</span>
            </button>
          </div>
        )}

        {activeCategory === 'costs' && (
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('privacy')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'privacy'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
              <span>ซ่อนราคาทุน</span>
              {hideCost && (
                <span className="text-[10px] px-1.5 rounded-md bg-emerald-100 text-emerald-800 font-bold">
                  ON
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('accounting')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold cursor-pointer transition flex items-center gap-1.5 ${
                activeTab === 'accounting'
                  ? 'bg-white text-slate-900 border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Calculator className="w-3.5 h-3.5 text-amber-600" />
              <span>ตัวคูณราคา, สต็อกขั้นต่ำ &amp; Export</span>
            </button>
          </div>
        )}

        {activeTab === 'shop-profile' && (
          <OverviewShopSection
            preferences={preferences}
            onSavePreferences={handleSavePreferences}
            savingPreferences={savingPreferences}
          />
        )}

        {activeTab === 'account' && <AccountSection />}

        {activeTab === 'sales-defaults' && (
          <SalesShippingSection
            preferences={preferences}
            onSavePreferences={handleSavePreferences}
            savingPreferences={savingPreferences}
          />
        )}

        {activeTab === 'accounting' && (
          <CostsAccountingSection
            preferences={preferences}
            onSavePreferences={handleSavePreferences}
            savingPreferences={savingPreferences}
          />
        )}

        {/* ========================================================= */}
        {/* TAB 1: SHAPES                                             */}
        {/* ========================================================= */}
        {activeTab === 'shapes' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="ค้นหารูปทรง หรือตัวย่อ SKU..."
                  value={shapeSearch}
                  onChange={(e) => setShapeSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleResetShapes}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold flex items-center gap-1.5 transition"
                  title="คืนค่ารูปทรงเริ่มต้น"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>คืนค่าเริ่มต้น</span>
                </button>

                <button
                  onClick={handleOpenAddShape}
                  className="px-4 py-2 bg-gradient-to-r from-purple-600 to-indigo-600 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md shadow-purple-600/20 hover:from-purple-700 hover:to-indigo-700 transition flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ เพิ่มรูปทรงใหม่</span>
                </button>
              </div>
            </div>

            {duplicateShapeCodes.length > 0 && (
              <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-rose-900">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-sm">
                      พบตัวย่อรูปทรงซ้ำกัน ({duplicateShapeCodes.map((d) => d.code).join(', ')})
                    </p>
                    <p className="text-rose-700 mt-0.5">
                      ตัวย่อที่ซ้ำกันจะทำให้รหัส SKU ชนกัน กดปุ่มด้านขวาเพื่อแยกตัวย่อให้อัตโนมัติ หรือกดแก้ไขที่การ์ดโดยตรง
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleFixDuplicateShapeCodes}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition shrink-0"
                >
                  ✨ แยกตัวย่อที่ซ้ำอัตโนมัติ
                </button>
              </div>
            )}

            {/* Shapes Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredShapes.map((sh, idx) => {
                const dupPartners = shapes.filter(
                  (other) =>
                    other.id !== sh.id &&
                    other.code.toUpperCase() === sh.code.toUpperCase()
                );
                const isDupCode = dupPartners.length > 0;
                return (
                <div
                  key={sh.id}
                  className={`p-4 bg-white rounded-2xl border shadow-sm hover:shadow-md transition flex flex-col justify-between space-y-3 ${
                    isDupCode ? 'border-2 border-rose-400 bg-rose-50/20' : 'border-slate-200/80'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-mono text-xs font-black px-2.5 py-1 rounded-lg border ${
                            isDupCode
                              ? 'bg-rose-100 text-rose-900 border-rose-300'
                              : 'bg-purple-100 text-purple-900 border-purple-200'
                          }`}
                        >
                          {sh.code}
                        </span>
                        {isDupCode && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white">
                            ⚠️ ซ้ำกับ {dupPartners[0].id}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                    </div>
                    <h3 className="font-bold text-sm text-slate-900">{sh.label}</h3>
                    {sh.desc && (
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">{sh.desc}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                    <span className="text-[11px] text-slate-400 font-mono">
                      ตัวอย่าง SKU: <strong className="text-purple-700">{sh.code}-AME-001</strong>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenEditShape(sh)}
                        className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                        title="แก้ไขรูปทรงนี้"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteShape(sh.id)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition"
                        title="ลบรูปทรงนี้"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 2: STONE TYPES                                        */}
        {/* ========================================================= */}
        {activeTab === 'stones' && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="ค้นหาชื่อชนิดหิน แร่ หรือตัวย่อ SKU..."
                  value={stoneSearch}
                  onChange={(e) => setStoneSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleResetStones}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold flex items-center gap-1.5 transition"
                  title="คืนค่าชนิดหินเริ่มต้น"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>คืนค่าเริ่มต้น</span>
                </button>

                <button
                  onClick={handleOpenAddStone}
                  className="px-4 py-2 bg-gradient-to-r from-indigo-600 to-purple-600 text-white rounded-xl text-xs sm:text-sm font-bold shadow-md shadow-indigo-600/20 hover:from-indigo-700 hover:to-purple-700 transition flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>+ เพิ่มชนิดหินใหม่</span>
                </button>
              </div>
            </div>

            {duplicateStoneCodes.length > 0 && (
              <div className="p-4 bg-rose-50 border-2 border-rose-300 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-start gap-2.5 text-xs text-rose-900">
                  <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-sm">
                      พบตัวย่อชนิดหินซ้ำกัน ({duplicateStoneCodes.map((d) => d.code).join(', ')})
                    </p>
                    <p className="text-rose-700 mt-0.5">
                      ตัวย่อที่ซ้ำกันจะทำให้รหัส SKU ชนกัน กดปุ่มด้านขวาเพื่อแยกตัวย่อให้อัตโนมัติ หรือกดแก้ไขที่การ์ดโดยตรง
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleFixDuplicateStoneCodes}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition shrink-0"
                >
                  ✨ แยกตัวย่อที่ซ้ำอัตโนมัติ
                </button>
              </div>
            )}

            {/* Stones Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {filteredStones.map((st, idx) => {
                const dupPartners = stones.filter(
                  (other) =>
                    other.id !== st.id &&
                    other.code.toUpperCase() === st.code.toUpperCase()
                );
                const isDupCode = dupPartners.length > 0;
                return (
                <div
                  key={st.id}
                  className={`p-4 bg-white rounded-2xl border shadow-sm hover:shadow-md transition flex flex-col justify-between space-y-3 ${
                    isDupCode ? 'border-2 border-rose-400 bg-rose-50/20' : 'border-slate-200/80'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-mono text-xs font-black px-2.5 py-1 rounded-lg border ${
                            isDupCode
                              ? 'bg-rose-100 text-rose-900 border-rose-300'
                              : 'bg-indigo-100 text-indigo-900 border-indigo-200'
                          }`}
                        >
                          {st.code}
                        </span>
                        {isDupCode && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-600 text-white">
                            ⚠️ ซ้ำกับ {dupPartners[0].id}
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] text-slate-400 font-mono">
                        #{String(idx + 1).padStart(2, '0')}
                      </span>
                    </div>
                    <h3 className="font-bold text-sm text-slate-900">{st.label}</h3>
                  </div>

                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-xs">
                    <span className="text-[11px] text-slate-400 font-mono">
                      ตัวอย่าง SKU: <strong className="text-indigo-700">SPH-{st.code}-001</strong>
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleOpenEditStone(st)}
                        className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition"
                        title="แก้ไขชนิดหินนี้"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeleteStone(st.id)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition"
                        title="ลบชนิดหินนี้"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 3: SKU TESTER                                         */}
        {/* ========================================================= */}
        {activeTab === 'tester' && (
          <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-sm space-y-6">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-amber-500" />
                ทดลองสร้างรหัส Smart SKU ตามตั้งค่าปัจจุบัน
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                เลือกลองจับคู่รูปทรงและชนิดหิน เพื่อดูว่ารหัส SKU จะถูกสร้างขึ้นมาอย่างไร
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  เลือกรูปทรง (Shape)
                </label>
                <select
                  value={testShapeId}
                  onChange={(e) => setTestShapeId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500 font-semibold"
                >
                  {shapes.map((sh) => (
                    <option key={sh.id} value={sh.id}>
                      [{sh.code}] {sh.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  เลือกชนิดหิน (Stone Type)
                </label>
                <select
                  value={testStoneId}
                  onChange={(e) => setTestStoneId(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-indigo-500 font-semibold"
                >
                  {groupStoneTypes(stones).map((g) => (
                    <optgroup key={g.group} label={g.label}>
                      {g.items.map((st) => (
                        <option key={st.id} value={st.id}>
                          [{st.code}] {st.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  ลำดับชิ้น (Seq Number)
                </label>
                <input
                  type="number"
                  min="1"
                  value={testNumber}
                  onChange={(e) => setTestNumber(Math.max(1, parseInt(e.target.value) || 1))}
                  className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-purple-500 font-bold"
                />
              </div>
            </div>

            {/* Computed SKU Display */}
            <div className="p-6 bg-gradient-to-r from-purple-50 via-indigo-50 to-amber-50 rounded-2xl border-2 border-purple-200 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block mb-1">
                  รหัส Smart SKU ที่ระบบจะสร้างให้อัตโนมัติ:
                </span>
                <div className="text-3xl sm:text-4xl font-black font-mono tracking-wider text-purple-900">
                  {computedSku}
                </div>
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-600 bg-white/80 backdrop-blur p-3 rounded-xl border border-purple-100">
                <div className="text-center">
                  <span className="font-mono font-bold text-purple-700 block text-sm">
                    {testShapeCode}
                  </span>
                  <span className="text-[10px] text-slate-400">รูปทรง</span>
                </div>
                <span className="text-slate-300">-</span>
                <div className="text-center">
                  <span className="font-mono font-bold text-indigo-700 block text-sm">
                    {testStoneCode}
                  </span>
                  <span className="text-[10px] text-slate-400">ชนิดหิน</span>
                </div>
                <span className="text-slate-300">-</span>
                <div className="text-center">
                  <span className="font-mono font-bold text-amber-700 block text-sm">
                    {String(testNumber).padStart(3, '0')}
                  </span>
                  <span className="text-[10px] text-slate-400">ลำดับชิ้น</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 4: PRIVACY & COST HIDING                              */}
        {/* ========================================================= */}
        {activeTab === 'privacy' && (
          <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200/80 shadow-sm space-y-6">
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                โหมดความปลอดภัย & ซ่อนราคาทุน (Cost Privacy & Storefront View)
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                กำหนดการแสดงผลราคาทุนในระบบ เพื่อความปลอดภัยเมื่อถือจอให้ลูกค้าเลือกชมสินค้าหน้าร้าน
              </p>
            </div>

            {/* Toggle Card */}
            <div className="p-5 bg-gradient-to-r from-emerald-50 via-teal-50 to-indigo-50 rounded-2xl border-2 border-emerald-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-slate-900">
                    เปิดโหมดซ่อนราคาทุนเป็นค่าเริ่มต้น
                  </span>
                  {hideCost ? (
                    <span className="text-[10px] bg-emerald-600 text-white font-bold px-2 py-0.5 rounded-full">
                      เปิดใช้งานอยู่ (ปลอดภัย)
                    </span>
                  ) : (
                    <span className="text-[10px] bg-slate-300 text-slate-700 font-bold px-2 py-0.5 rounded-full">
                      ปิดอยู่ (แสดงทุน)
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-600 max-w-xl">
                  เมื่อเปิดใช้งาน ในหน้าคลังสินค้าจะแสดงเฉพาะราคาขาย โดยไม่แสดงราคาทุน และ<strong>ไม่แสดงคำว่า &quot;โหมดลูกค้า&quot; หรือข้อความแจ้งเตือนใดๆ</strong> ให้ลูกค้าทราบ
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  const next = !hideCost;
                  setHideCost(next);
                  setHideCostPreference(next);
                  showToast(next ? '🔒 บันทึก: เปิดโหมดซ่อนราคาทุนแล้ว' : '👁️ บันทึก: ปิดโหมดซ่อนราคาทุนแล้ว');
                }}
                className={`px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition flex items-center gap-2 shadow-sm ${
                  hideCost
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-600/20'
                    : 'bg-slate-200 hover:bg-slate-300 text-slate-800'
                }`}
              >
                {hideCost ? (
                  <>
                    <EyeOff className="w-4 h-4" />
                    <span>ซ่อนราคาทุน (ON)</span>
                  </>
                ) : (
                  <>
                    <Eye className="w-4 h-4" />
                    <span>แสดงราคาทุน (OFF)</span>
                  </>
                )}
              </button>
            </div>

            {/* Comparison Preview */}
            <div className="space-y-3 pt-2">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                เปรียบเทียบสิ่งที่แสดงบนหน้าจอ
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Customer View Preview */}
                <div className="p-4 bg-slate-50 rounded-2xl border-2 border-emerald-300 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-emerald-800">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      มุมมองที่ลูกค้าเห็น (เมื่อเปิดซ่อนทุน)
                    </span>
                    <span className="text-[10px] bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">
                      เนียนตา 100%
                    </span>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-slate-200 text-xs space-y-1">
                    <div className="text-[11px] text-purple-700 font-bold">Azurite</div>
                    <div className="font-bold text-slate-900">Azurite Cabochon #01</div>
                    <div className="p-2 bg-slate-50 rounded-lg flex items-center justify-between font-black text-slate-900">
                      <span className="text-[10px] text-slate-400 font-normal">ราคาขาย</span>
                      <span className="text-sm">฿1,800</span>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    ✓ แสดงเฉพาะราคาขายปกติ ไม่มีคำว่า &quot;โหมดลูกค้า&quot; หรือข้อความใดๆ ให้ลูกค้ารู้
                  </p>
                </div>

                {/* Owner View Preview */}
                <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                    <span className="flex items-center gap-1.5">
                      <Eye className="w-4 h-4 text-purple-600" />
                      มุมมองสำหรับเจ้าของร้าน (เมื่อกดแสดงทุน)
                    </span>
                  </div>
                  <div className="p-3 bg-white rounded-xl border border-slate-200 text-xs space-y-1">
                    <div className="text-[11px] text-purple-700 font-bold">Azurite</div>
                    <div className="font-bold text-slate-900">Azurite Cabochon #01</div>
                    <div className="p-2 bg-slate-50 rounded-lg space-y-1">
                      <div className="flex items-center justify-between font-black text-slate-900">
                        <span className="text-[10px] text-slate-400 font-normal">ราคาขาย</span>
                        <span className="text-sm">฿1,800</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-200/50">
                        <span>ทุน: ฿650</span>
                        <span className="text-amber-700 font-semibold">ต่ำสุด: ฿1,500</span>
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    เจ้าของร้านสามารถกดปุ่มรูปตาที่หัวหน้าจอคลังสินค้า เพื่อสลับดูราคาทุนได้ตลอดเวลา
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* TAB 5: PRINTER & NIIMBOT SETTINGS                         */}
        {/* ========================================================= */}
        {activeTab === 'printer' && (
          <div className="space-y-4">
            {/* NIIMBOT Connection & RFID Card */}
            <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-purple-950 via-indigo-950 to-slate-900 text-white border border-purple-700/60 shadow-lg space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                      niimbotConn.connected
                        ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                        : 'bg-amber-400 animate-pulse'
                    }`}
                  />
                  <div>
                    <h3 className="text-sm font-extrabold">
                      {niimbotConn.connected
                        ? `เชื่อมต่อแล้ว: ${niimbotConn.deviceName} (${niimbotDpiState} DPI)`
                        : 'การเชื่อมต่อเครื่องพิมพ์ NIIMBOT (Bluetooth / USB)'}
                    </h3>
                    <p className="text-[11px] text-purple-200/90">
                      ค่าที่ตั้งในหน้านี้จะซิงก์กับหน้าต่างพิมพ์บาร์โค้ดโดยอัตโนมัติ
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {!niimbotConn.connected ? (
                    <>
                      <button
                        type="button"
                        onClick={handleConnectPrinterBle}
                        disabled={isConnectingPrinter}
                        className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 shadow transition"
                      >
                        {isConnectingPrinter ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Bluetooth className="w-3.5 h-3.5" />
                        )}
                        <span>{isConnectingPrinter ? 'กำลังเชื่อมต่อ...' : 'เชื่อมต่อ Bluetooth'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleConnectPrinterUsb}
                        disabled={isConnectingPrinter}
                        className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 border border-white/20 transition"
                      >
                        <Usb className="w-3.5 h-3.5" />
                        <span>ต่อสาย USB</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={handleDisconnectPrinter}
                      className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/30 text-xs font-bold transition"
                    >
                      ตัดการเชื่อมต่อ
                    </button>
                  )}
                </div>
              </div>

              {/* Density & DPI Controls */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-white/10 text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-300">ความเข้มหมึก:</span>
                    {[1, 2, 3, 4, 5].map((lvl) => (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => handleSetPrinterDensity(lvl)}
                        className={`w-7 h-7 rounded-lg font-bold transition ${
                          niimbotDensity === lvl
                            ? 'bg-amber-400 text-slate-950 shadow ring-1 ring-amber-300'
                            : 'bg-white/10 text-slate-300 hover:bg-white/20'
                        }`}
                      >
                        {lvl}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-slate-300">ความละเอียด:</span>
                    {([203, 300] as const).map((dpiVal) => (
                      <button
                        key={dpiVal}
                        type="button"
                        onClick={() => handleSetPrinterDpi(dpiVal)}
                        className={`px-2.5 py-1 rounded-lg font-bold transition ${
                          niimbotDpiState === dpiVal
                            ? 'bg-purple-500 text-white shadow ring-1 ring-purple-300'
                            : 'bg-white/10 text-slate-300 hover:bg-white/20'
                        }`}
                      >
                        {dpiVal} DPI
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* RFID Info Bar */}
              {niimbotConn.connected && (
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-white/5 border border-white/10 text-xs">
                  <div className="flex flex-wrap items-center gap-2 text-slate-200">
                    <span className="font-bold text-cyan-300">RFID ม้วนสติกเกอร์:</span>
                    {niimbotConn.rfidInfo ? (
                      <>
                        {niimbotConn.rfidInfo.barcode && (
                          <span className="font-mono font-bold text-white">
                            {niimbotConn.rfidInfo.barcode}
                          </span>
                        )}
                        {niimbotConn.rfidInfo.widthMm && niimbotConn.rfidInfo.heightMm ? (
                          <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200 font-bold">
                            ขนาดม้วน RFID: {niimbotConn.rfidInfo.widthMm}×{niimbotConn.rfidInfo.heightMm} มม. ({Math.round((niimbotConn.rfidInfo.widthMm / 10) * 10) / 10}×{Math.round((niimbotConn.rfidInfo.heightMm / 10) * 10) / 10} ซม.)
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-200 font-semibold">
                            ไม่พบขนาดใน RFID — กำลังใช้ขนาดที่ตั้งเอง ({printerConfig.widthCm}×{printerConfig.heightCm} ซม.)
                          </span>
                        )}
                        {niimbotConn.rfidInfo.description && (
                          <span className="px-2 py-0.5 rounded bg-indigo-500/25 text-indigo-100 font-semibold">
                            {niimbotConn.rfidInfo.description}
                          </span>
                        )}
                        {niimbotConn.rfidInfo.paperType !== undefined && (
                          <span className="px-2 py-0.5 rounded bg-white/10 text-slate-200 font-semibold">
                            กระดาษ RFID: {formatPaperTypeLabel(niimbotConn.rfidInfo.paperType)}
                          </span>
                        )}
                        {niimbotConn.rfidInfo.remainingCount !== undefined && (
                          <span className="text-emerald-300 font-semibold">
                            คงเหลือ {niimbotConn.rfidInfo.remainingCount} ดวง
                          </span>
                        )}
                      </>
                    ) : (
                      <span className="text-slate-300">
                        ไม่พบแท็ก RFID — <strong className="text-amber-300">กำลังใช้ขนาดที่ตั้งเอง {printerConfig.widthCm}×{printerConfig.heightCm} ซม. ({Math.round(printerConfig.widthCm * 10)}×{Math.round(printerConfig.heightCm * 10)} มม.)</strong>
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {niimbotConn.rfidInfo?.widthMm && niimbotConn.rfidInfo?.heightMm && (
                      <button
                        type="button"
                        onClick={() => applyRfidSizeIfClear(niimbotConn.rfidInfo)}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-bold transition ${
                          isRfidSizeMatching
                            ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30'
                            : 'bg-cyan-500/25 hover:bg-cyan-500/35 text-cyan-100 border-cyan-400/40'
                        }`}
                      >
                        {isRfidSizeMatching ? '✓ ตรงกับขนาดม้วนแล้ว' : 'นำขนาดม้วนนี้ไปใช้'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setPendingRollKey(getNiimbotRollMemoryKey(niimbotConn.rfidInfo));
                        setShowPaperSetupModal(true);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-purple-500/25 hover:bg-purple-500/35 text-purple-100 border border-purple-400/30 text-[11px] font-bold transition"
                    >
                      ตั้งขนาด/พื้นหลัง
                    </button>
                    <button
                      type="button"
                      onClick={handleReadPrinterRfid}
                      disabled={isReadingRfid}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-50 text-slate-200 text-[11px] font-bold transition"
                    >
                      {isReadingRfid ? 'กำลังอ่าน...' : 'อ่าน RFID'}
                    </button>
                  </div>
                </div>
              )}

              {printerStatus && (
                <div className="px-3 py-2 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-xs font-semibold">
                  {printerStatus}
                </div>
              )}
              {printerError && (
                <div className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/40 text-rose-200 text-xs font-semibold">
                  {printerError}
                </div>
              )}
            </div>

            {/* Default Label Config (Fallback when not using RFID or disconnected) */}
            <div className="bg-white p-5 sm:p-6 rounded-2xl border border-slate-200 shadow-sm space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
                <div className="space-y-1.5">
                  <h3 className="text-base font-bold text-slate-900">
                    ค่าเริ่มต้นขนาดฉลาก &amp; รูปแบบบาร์โค้ด
                  </h3>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="px-2.5 py-1 rounded-lg bg-purple-100 text-purple-900 font-extrabold">
                      ขนาดปัจจุบัน: {printerConfig.widthCm}×{printerConfig.heightCm} ซม. ({Math.round(printerConfig.widthCm * 10)}×{Math.round(printerConfig.heightCm * 10)} มม.)
                      {printerConfig.splitSheet ? ` • แบ่ง 2 ดวง (${printerConfig.widthCm}×${Math.round((printerConfig.heightCm / 2) * 100) / 100} ซม.)` : ''}
                    </span>
                    <span className="px-2.5 py-1 rounded-lg bg-cyan-100 text-cyan-900 font-extrabold">
                      กระดาษ: {formatPaperTypeLabel(printerConfig.paperType)} • {printerConfig.paperBackground === 'transparent' ? 'พื้นหลังใส' : 'พื้นหลังขาว'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500">
                    ใช้เป็นค่าหลักและค่าสำรองเมื่อไม่ได้เชื่อมต่อเครื่องพิมพ์หรือใช้ม้วนสติกเกอร์ที่ไม่มี RFID
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetPrinterDefaults}
                  className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100 text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>คืนค่าเริ่มต้น</span>
                </button>
              </div>

              {/* Printer Profile */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 block">โปรไฟล์เครื่องพิมพ์เริ่มต้น</label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      { id: 'niimbot_b21_pro', title: 'NIIMBOT B21 / B2 Pro', desc: 'พิมพ์ตรง Bluetooth / USB (หน้ากว้างสูงสุด 4.8–5 cm)' },
                      { id: 'easyprint_es9920ew', title: 'EasyPrint ES-9920EW', desc: 'พิมพ์ผ่านเบราว์เซอร์ (รองรับหลายตอน/กว้างถึง 10.8 cm)' },
                      { id: 'a4_sheet', title: 'กระดาษ A4 ปกติ', desc: 'จัดเรียงหลายดวงบนหน้ากระดาษ A4' },
                    ] as { id: PrinterModelProfile; title: string; desc: string }[]
                  ).map((prof) => {
                    const active = printerConfig.printerProfile === prof.id;
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() =>
                          updatePrinterConfig({
                            printerProfile: prof.id,
                            paperMode: prof.id === 'a4_sheet' ? 'a4' : 'roll',
                            columnsPerRow: prof.id === 'easyprint_es9920ew' ? printerConfig.columnsPerRow : 1,
                          })
                        }
                        className={`p-3 rounded-xl border text-left transition ${
                          active
                            ? 'bg-purple-50 border-purple-500 ring-1 ring-purple-500'
                            : 'bg-slate-50 border-slate-200 hover:border-purple-300'
                        }`}
                      >
                        <div className="text-xs font-extrabold text-slate-900">{prof.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{prof.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Quick Presets */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-700 block">ขนาดมาตรฐานที่ใช้บ่อย</label>
                <div className="flex flex-wrap gap-2">
                  {BARCODE_SIZE_PRESETS.filter(
                    (p) =>
                      printerConfig.printerProfile === 'a4_sheet'
                        ? (p.columnsPerRow || 1) === 1
                        : p.printer === printerConfig.printerProfile || p.printer === 'both'
                  ).map((preset) => {
                    const presetSplit = Boolean(preset.splitSheet);
                    const active =
                      Math.abs(printerConfig.widthCm - preset.widthCm) < 0.01 &&
                      Math.abs(printerConfig.heightCm - preset.heightCm) < 0.01 &&
                      Boolean(printerConfig.splitSheet) === presetSplit;
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() =>
                          updatePrinterConfig({
                            widthCm: preset.widthCm,
                            heightCm: preset.heightCm,
                            splitSheet: presetSplit,
                            columnsPerRow: preset.columnsPerRow || 1,
                          })
                        }
                        className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition ${
                          active
                            ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-purple-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Dimensions + Split Sheet + Offset */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <label className="text-xs font-bold text-slate-700 block mb-1">ความกว้าง (cm)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="1.5"
                    max="12"
                    value={printerWidthInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setPrinterWidthInput(raw);
                      const val = parseFloat(raw);
                      if (Number.isFinite(val) && val >= 1.5 && val <= 12) {
                        updatePrinterConfig({ widthCm: Math.round(val * 10) / 10 });
                      }
                    }}
                    onBlur={() => {
                      const val = parseFloat(printerWidthInput);
                      const clamped = Number.isFinite(val)
                        ? Math.min(12, Math.max(1.5, Math.round(val * 10) / 10))
                        : printerConfig.widthCm;
                      updatePrinterConfig({ widthCm: clamped });
                      setPrinterWidthInput(String(clamped));
                    }}
                    className="w-full px-3 py-1.5 text-sm font-mono font-bold bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <label className="text-xs font-bold text-slate-700 block mb-1">ความสูงทั้งแผ่น (cm)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="1.0"
                    max="15"
                    value={printerHeightInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setPrinterHeightInput(raw);
                      const val = parseFloat(raw);
                      if (Number.isFinite(val) && val >= 1.0 && val <= 15) {
                        updatePrinterConfig({ heightCm: Math.round(val * 10) / 10 });
                      }
                    }}
                    onBlur={() => {
                      const val = parseFloat(printerHeightInput);
                      const clamped = Number.isFinite(val)
                        ? Math.min(15, Math.max(1.0, Math.round(val * 10) / 10))
                        : printerConfig.heightCm;
                      updatePrinterConfig({ heightCm: clamped });
                      setPrinterHeightInput(String(clamped));
                    }}
                    className="w-full px-3 py-1.5 text-sm font-mono font-bold bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <label className="text-xs font-bold text-slate-700 block mb-1">ขยับซ้าย-ขวา (Offset X mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="-5"
                    max="5"
                    value={printerConfig.offsetXMm}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (Number.isFinite(val)) {
                        updatePrinterConfig({ offsetXMm: Math.min(5, Math.max(-5, val)) });
                      }
                    }}
                    className="w-full px-3 py-1.5 text-sm font-mono font-bold bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>

                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                  <label className="text-xs font-bold text-slate-700 block mb-1">ขยับบน-ล่าง (Offset Y mm)</label>
                  <input
                    type="number"
                    step="0.5"
                    min="-5"
                    max="5"
                    value={printerConfig.offsetYMm}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      if (Number.isFinite(val)) {
                        updatePrinterConfig({ offsetYMm: Math.min(5, Math.max(-5, val)) });
                      }
                    }}
                    className="w-full px-3 py-1.5 text-sm font-mono font-bold bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </div>
              </div>

              {/* Split Sheet Toggle */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <Rows2 className={`w-4 h-4 ${printerConfig.splitSheet ? 'text-emerald-600' : 'text-slate-400'}`} />
                  <div>
                    <div className="text-xs font-bold text-slate-800">โหมด 1 แผ่นแบ่ง 2 ดวง (บน / ล่าง)</div>
                    <div className="text-[11px] text-slate-500">
                      เหมาะสำหรับสติกเกอร์ 4×3 cm ที่ผ่าครึ่งเป็นดวงละ 4×1.5 cm
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {printerConfig.splitSheet && (
                    <select
                      value={printerConfig.splitMode}
                      onChange={(e) => updatePrinterConfig({ splitMode: e.target.value as SplitSheetMode })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700"
                    >
                      <option value="both">2 รหัส/แผ่น (บน+ล่าง)</option>
                      <option value="top">1 รหัส (เฉพาะด้านบน)</option>
                      <option value="bottom">1 รหัส (เฉพาะด้านล่าง)</option>
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => updatePrinterConfig({ splitSheet: !printerConfig.splitSheet })}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      printerConfig.splitSheet
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                    }`}
                  >
                    {printerConfig.splitSheet ? 'เปิดอยู่ (ON)' : 'ปิดอยู่ (OFF)'}
                  </button>
                </div>
              </div>

              {/* Paper Type Selector */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs font-bold text-slate-800">ชนิดกระดาษสติกเกอร์ (NIIMBOT Paper Type)</div>
                  <div className="text-[11px] text-slate-500">
                    ใช้เมื่อพิมพ์ม้วนที่ไม่มี RFID หรือเมื่อเครื่องไม่ได้ส่งชนิดกระดาษกลับมา (ค่าเริ่มต้น: Gap)
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 1, label: 'Gap (มีช่องว่าง)' },
                      { id: 2, label: 'Black Mark (แถบดำ)' },
                      { id: 3, label: 'Continuous (ต่อเนื่อง)' },
                    ] as { id: NiimbotPaperType; label: string }[]
                  ).map((pt) => (
                    <button
                      key={pt.id}
                      type="button"
                      onClick={() => updatePrinterConfig({ paperType: pt.id })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                        printerConfig.paperType === pt.id
                          ? 'bg-cyan-600 text-white border-cyan-600 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-cyan-400'
                      }`}
                    >
                      {pt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'team' && <TeamManagementSection />}

        {/* ========================================================= */}
        {/* MODAL: ADD / EDIT SHAPE                                   */}
        {/* ========================================================= */}
        {(isAddingShape || editingShape) && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[90dvh] sm:max-h-[88dvh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
              {/* Sticky Header */}
              <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-3.5 border-b border-slate-100 bg-white gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2 truncate">
                  <Layers className="w-5 h-5 text-purple-600 shrink-0" />
                  <span className="truncate">{editingShape ? 'แก้ไขรูปทรงหิน' : 'เพิ่มรูปทรงหินใหม่'}</span>
                </h3>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="submit"
                    form="shape-modal-form"
                    disabled={Boolean(conflictingShapeByName || conflictingShapeByCode)}
                    className="px-3.5 py-2 min-h-[38px] text-xs font-bold rounded-xl bg-purple-600 text-white hover:bg-purple-700 active:scale-95 transition shadow-sm disabled:opacity-40 disabled:pointer-events-none"
                  >
                    บันทึก
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingShape(false);
                      setEditingShape(null);
                    }}
                    className="p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <form id="shape-modal-form" onSubmit={handleSaveShape} className="flex flex-col flex-1 min-h-0">
                <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ชื่อรูปทรง (อังกฤษ) *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="เช่น Heart, Pyramid, Moon, Bracelet"
                      value={shapeForm.nameEn}
                      onChange={(e) => handleShapeNameEnChange(e.target.value)}
                      className={`w-full px-3.5 py-2.5 text-base sm:text-sm rounded-xl outline-none font-medium ${
                        conflictingShapeByName
                          ? 'bg-rose-50 border-2 border-rose-400 text-rose-900 focus:ring-2 focus:ring-rose-500'
                          : 'bg-slate-50 border border-slate-300 focus:bg-white focus:ring-2 focus:ring-purple-500'
                      }`}
                    />
                    {conflictingShapeByName ? (
                      <span className="text-xs text-rose-600 font-bold mt-1 block">
                        ⚠️ มีรูปทรง &quot;{conflictingShapeByName.label}&quot; อยู่ในระบบแล้ว
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400 mt-0.5 block">
                        ใช้เป็น ID อ้างอิง และระบบจะตรวจจับตัวย่อที่ไม่ซ้ำให้อัตโนมัติ
                      </span>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ชื่อภาษาไทย (ถ้ามี)
                    </label>
                    <input
                      type="text"
                      placeholder="เช่น ทรงหัวใจ, ทรงปิรามิด, พระจันทร์เสี้ยว"
                      value={shapeForm.nameTh}
                      onChange={(e) => setShapeForm({ ...shapeForm, nameTh: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                    />
                  </div>

                  {/* SKU Code (Auto or Custom) */}
                  <div
                    className={`p-3.5 rounded-2xl space-y-2 border ${
                      conflictingShapeByCode
                        ? 'bg-rose-50/90 border-2 border-rose-300'
                        : 'bg-purple-50/80 border-purple-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-purple-900 flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-purple-600" />
                        ตัวย่อสำหรับทำ SKU (ห้ามซ้ำกัน) *
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setShapeForm({
                            ...shapeForm,
                            code: suggestedUniqueShapeCode,
                          })
                        }
                        className="text-[10px] font-bold text-purple-700 hover:text-purple-900 bg-white px-2 py-0.5 rounded-md border border-purple-300 shadow-2xs transition flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3 text-amber-500" />
                        สุ่มตัวย่อไม่ซ้ำ ({suggestedUniqueShapeCode})
                      </button>
                    </div>

                    <input
                      type="text"
                      required
                      maxLength={6}
                      placeholder="เช่น HRT, PYR, MON, BRC"
                      value={shapeForm.code}
                      onChange={(e) =>
                        setShapeForm({ ...shapeForm, code: e.target.value.toUpperCase() })
                      }
                      className={`w-full px-3.5 py-2.5 text-base bg-white rounded-xl outline-none font-mono font-black uppercase ${
                        conflictingShapeByCode
                          ? 'border-2 border-rose-500 text-rose-900 focus:ring-2 focus:ring-rose-500'
                          : 'border border-purple-300 text-purple-900 focus:ring-2 focus:ring-purple-500'
                      }`}
                    />
                    {conflictingShapeByCode ? (
                      <div className="p-2.5 rounded-xl bg-rose-100/90 border border-rose-300 text-xs text-rose-900 space-y-1.5">
                        <p className="font-bold flex items-center gap-1.5">
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                          <span>
                            ตัวย่อ &quot;{shapeForm.code.trim().toUpperCase()}&quot; ซ้ำกับ &quot;{conflictingShapeByCode.label}&quot;!
                          </span>
                        </p>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-rose-700">
                            หากใช้ตัวย่อซ้ำ รหัส SKU จะชนกัน
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setShapeForm({ ...shapeForm, code: suggestedUniqueShapeCode })
                            }
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shrink-0"
                          >
                            ใช้ &quot;{suggestedUniqueShapeCode}&quot; แทน
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between text-[11px] text-purple-700 font-medium pt-1">
                        <span>ตัวอย่าง SKU ที่ได้ (ไม่ซ้ำแน่นอน):</span>
                        <span className="font-mono font-bold bg-white px-2 py-0.5 rounded border border-purple-200">
                          {shapeForm.code || '???'} - AME - 001
                        </span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      คำอธิบาย / วิธีวัดขนาด (ไม่บังคับ)
                    </label>
                    <textarea
                      rows={2}
                      placeholder="เช่น หินเจียรูปหัวใจ ขนาดกว้าง x ยาว x หนา..."
                      value={shapeForm.desc}
                      onChange={(e) => setShapeForm({ ...shapeForm, desc: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-base sm:text-xs bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-purple-500 outline-none"
                    />
                  </div>
                </div>

                {/* Pinned Sticky Footer */}
                <div className="shrink-0 px-5 sm:px-6 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-slate-200 bg-white flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingShape(false);
                      setEditingShape(null);
                    }}
                    className="flex-1 sm:flex-initial px-4 py-3 sm:py-2.5 min-h-[46px] rounded-2xl text-sm font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 active:scale-95 transition"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={Boolean(conflictingShapeByName || conflictingShapeByCode)}
                    className="flex-[2] sm:flex-initial px-5 py-3 sm:py-2.5 min-h-[46px] rounded-2xl bg-gradient-to-r from-purple-600 to-indigo-600 text-white text-sm font-bold shadow-md shadow-purple-600/20 hover:from-purple-700 hover:to-indigo-700 active:scale-95 transition disabled:opacity-40 disabled:pointer-events-none"
                  >
                    {editingShape ? 'บันทึกการแก้ไข' : 'เพิ่มรูปทรง'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* MODAL: ADD / EDIT STONE                                   */}
        {/* ========================================================= */}
        {(isAddingStone || editingStone) && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
            <div className="bg-white rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[90dvh] sm:max-h-[88dvh] shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
              {/* Sticky Header */}
              <div className="shrink-0 flex items-center justify-between px-5 sm:px-6 py-3.5 border-b border-slate-100 bg-white gap-2">
                <h3 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2 truncate">
                  <Gem className="w-5 h-5 text-indigo-600 shrink-0" />
                  <span className="truncate">{editingStone ? 'แก้ไขชนิดหิน & แร่' : 'เพิ่มชนิดหินใหม่'}</span>
                </h3>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="submit"
                    form="stone-modal-form"
                    disabled={Boolean(conflictingStoneByName || conflictingStoneByCode)}
                    className="px-3.5 py-2 min-h-[38px] text-xs font-bold rounded-xl bg-indigo-600 text-white hover:bg-indigo-700 active:scale-95 transition shadow-sm disabled:opacity-40 disabled:pointer-events-none"
                  >
                    บันทึก
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingStone(false);
                      setEditingStone(null);
                    }}
                    className="p-2 rounded-full text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              <form id="stone-modal-form" onSubmit={handleSaveStone} className="flex flex-col flex-1 min-h-0">
                <div className="flex-1 overflow-y-auto overscroll-contain p-5 sm:p-6 space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ชื่อชนิดหิน (อังกฤษ) *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="เช่น Larimar, Super Seven, Danburite, Kyanite"
                      value={stoneForm.nameEn}
                      onChange={(e) => handleStoneNameEnChange(e.target.value)}
                      className={`w-full px-3.5 py-2.5 text-base sm:text-sm rounded-xl outline-none font-medium ${
                        conflictingStoneByName
                          ? 'bg-rose-50 border-2 border-rose-400 text-rose-900 focus:ring-2 focus:ring-rose-500'
                          : 'bg-slate-50 border border-slate-300 focus:bg-white focus:ring-2 focus:ring-indigo-500'
                      }`}
                    />
                    {conflictingStoneByName ? (
                      <span className="text-xs text-rose-600 font-bold mt-1 block">
                        ⚠️ มีชนิดหิน &quot;{conflictingStoneByName.label}&quot; อยู่ในระบบแล้ว
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400 mt-0.5 block">
                        ระบบจะตรวจจับตัวย่อที่ไม่ซ้ำกับหินอื่นให้อัตโนมัติ หรือจะพิมพ์เองก็ได้
                      </span>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      ชื่อภาษาไทย (ถ้ามี)
                    </label>
                    <input
                      type="text"
                      placeholder="เช่น ลาริมาร์, ซุปเปอร์เซเว่น, แดนบูไรต์"
                      value={stoneForm.nameTh}
                      onChange={(e) => setStoneForm({ ...stoneForm, nameTh: e.target.value })}
                      className="w-full px-3.5 py-2.5 text-base sm:text-sm bg-slate-50 border border-slate-300 rounded-xl focus:bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>

                  {/* SKU Code (Auto or Custom) */}
                  <div
                    className={`p-3.5 rounded-2xl space-y-2 border ${
                      conflictingStoneByCode
                        ? 'bg-rose-50/90 border-2 border-rose-300'
                        : 'bg-indigo-50/80 border-indigo-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-indigo-900 flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-indigo-600" />
                        ตัวย่อชนิดหินสำหรับ SKU (ห้ามซ้ำกัน) *
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setStoneForm({
                            ...stoneForm,
                            code: suggestedUniqueStoneCode,
                          })
                        }
                        className="text-[10px] font-bold text-indigo-700 hover:text-indigo-900 bg-white px-2 py-0.5 rounded-md border border-indigo-300 shadow-2xs transition flex items-center gap-1"
                      >
                        <Sparkles className="w-3 h-3 text-amber-500" />
                        สุ่มตัวย่อไม่ซ้ำ ({suggestedUniqueStoneCode})
                      </button>
                    </div>

                    <input
                      type="text"
                      required
                      maxLength={6}
                      placeholder="เช่น LAR, SP7, DAN, KYA"
                      value={stoneForm.code}
                      onChange={(e) =>
                        setStoneForm({ ...stoneForm, code: e.target.value.toUpperCase() })
                      }
                      className={`w-full px-3.5 py-2.5 text-base bg-white rounded-xl outline-none font-mono font-black uppercase ${
                        conflictingStoneByCode
                          ? 'border-2 border-rose-500 text-rose-900 focus:ring-2 focus:ring-rose-500'
                          : 'border border-indigo-300 text-indigo-900 focus:ring-2 focus:ring-indigo-500'
                      }`}
                    />
                    {conflictingStoneByCode ? (
                      <div className="p-2.5 rounded-xl bg-rose-100/90 border border-rose-300 text-xs text-rose-900 space-y-1.5">
                        <p className="font-bold flex items-center gap-1.5">
                          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                          <span>
                            ตัวย่อ &quot;{stoneForm.code.trim().toUpperCase()}&quot; ซ้ำกับ &quot;{conflictingStoneByCode.label}&quot;!
                          </span>
                        </p>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] text-rose-700">
                            หากใช้ตัวย่อซ้ำ รหัส SKU จะชนกัน
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setStoneForm({ ...stoneForm, code: suggestedUniqueStoneCode })
                            }
                            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold shrink-0"
                          >
                            ใช้ &quot;{suggestedUniqueStoneCode}&quot; แทน
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between text-[11px] text-indigo-700 font-medium pt-1">
                        <span>ตัวอย่าง SKU ที่ได้ (ไม่ซ้ำแน่นอน):</span>
                        <span className="font-mono font-bold bg-white px-2 py-0.5 rounded border border-indigo-200">
                          SPH - {stoneForm.code || '???'} - 001
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Pinned Sticky Footer */}
                <div className="shrink-0 px-5 sm:px-6 pt-3 pb-[calc(0.875rem+env(safe-area-inset-bottom))] sm:pb-4 border-t border-slate-200 bg-white flex items-center justify-end gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingStone(false);
                      setEditingStone(null);
                    }}
                    className="flex-1 sm:flex-initial px-4 py-3 sm:py-2.5 min-h-[46px] rounded-2xl text-sm font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 active:scale-95 transition"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={Boolean(conflictingStoneByName || conflictingStoneByCode)}
                    className="flex-[2] sm:flex-initial px-5 py-3 sm:py-2.5 min-h-[46px] rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 text-white text-sm font-bold shadow-md shadow-indigo-600/20 hover:from-indigo-700 hover:to-purple-700 active:scale-95 transition disabled:opacity-40 disabled:pointer-events-none"
                  >
                    {editingStone ? 'บันทึกการแก้ไข' : 'เพิ่มชนิดหิน'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </main>

      <NiimbotPaperSetupModal
        isOpen={showPaperSetupModal}
        onClose={() => setShowPaperSetupModal(false)}
        onSkip={() => {
          markNiimbotRollConfigured(pendingRollKey);
          setShowPaperSetupModal(false);
        }}
        onConfirm={(patch) => {
          updatePrinterConfig(patch);
          markNiimbotRollConfigured(pendingRollKey, patch);
          setShowPaperSetupModal(false);
          showToast(
            `บันทึกขนาด ${patch.widthCm}×${patch.heightCm} ซม. (${patch.paperBackground === 'transparent' ? 'พื้นหลังใส' : 'พื้นหลังขาว'}) แล้ว`
          );
        }}
        currentConfig={printerConfig}
        rfidInfo={niimbotConn.rfidInfo}
      />
    </div>
  );
}
