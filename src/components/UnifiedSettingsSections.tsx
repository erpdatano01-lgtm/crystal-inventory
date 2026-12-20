'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Store,
  Phone,
  MapPin,
  FileText,
  Truck,
  QrCode,
  Calculator,
  Download,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Save,
  ExternalLink,
  ShieldAlert,
  Package,
  Landmark,
  Video,
} from 'lucide-react';
import { ShopPreferences, SALES_CHANNELS_CONFIG, SalesChannel } from '@/types';
import { DEFAULT_SHOP_PREFERENCES } from '@/lib/shopConstants';
import { useShop } from '@/components/ShopProvider';
import { getShopPlanStatus } from '@/lib/planConfig';
import ImageUploader from '@/components/ImageUploader';

interface PreferencesSectionProps {
  preferences: ShopPreferences;
  onSavePreferences: (next: ShopPreferences) => Promise<void>;
  savingPreferences: boolean;
}

export function OverviewShopSection({
  preferences,
  onSavePreferences,
  savingPreferences,
}: PreferencesSectionProps) {
  const { shop, shopName, role, refreshShop } = useShop();
  const planStatus = getShopPlanStatus(shop);
  const isOwner = role === 'owner';

  const [nameInput, setNameInput] = useState(shopName);
  const [logoImages, setLogoImages] = useState<string[]>(shop?.logo_url ? [shop.logo_url] : []);
  const [form, setForm] = useState<ShopPreferences>(preferences);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [savingAll, setSavingAll] = useState(false);

  useEffect(() => {
    setNameInput(shopName);
  }, [shopName]);

  useEffect(() => {
    setLogoImages(shop?.logo_url ? [shop.logo_url] : []);
  }, [shop?.logo_url]);

  useEffect(() => {
    setForm(preferences);
  }, [preferences]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    setSavingAll(true);
    try {
      const nextLogoUrl = logoImages[0] || null;
      const logoChanged = nextLogoUrl !== (shop?.logo_url || null);
      const nameChanged = Boolean(nameInput.trim() && nameInput.trim() !== shopName);

      if (isOwner && (nameChanged || logoChanged)) {
        const res = await fetch('/api/shops/me', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...(nameChanged ? { name: nameInput.trim() } : {}),
            ...(logoChanged ? { logoUrl: nextLogoUrl } : {}),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'ไม่สามารถบันทึกข้อมูลร้านได้');
        }
        await refreshShop();
      }
      await onSavePreferences(form);
      setMsg('บันทึกข้อมูลร้านค้าเรียบร้อยแล้ว');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'เกิดข้อผิดพลาดในการบันทึก');
    } finally {
      setSavingAll(false);
    }
  };

  return (
    <div className="space-y-4">
      <form
        onSubmit={handleSave}
        className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
              <Store className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">ข้อมูลร้านค้า &amp; การแสดงผล</h2>
              <p className="text-xs text-slate-500">
                ข้อมูลนี้จะใช้แสดงบนหัวเว็บ ป้าย QR และใบปะหน้าพัสดุอัตโนมัติ
              </p>
            </div>
          </div>

          <Link
            href="/pricing"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-800 transition"
          >
            <span>
              แพ็กเกจ: {planStatus.planLabel}
              {planStatus.daysLeft !== null ? ` (${planStatus.daysLeft} วัน)` : ''}
            </span>
            <ExternalLink className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Store className="w-3.5 h-3.5 text-slate-400" />
              <span>ชื่อร้านค้า</span>
            </label>
            <input
              type="text"
              disabled={!isOwner}
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900 disabled:opacity-60"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Phone className="w-3.5 h-3.5 text-slate-400" />
              <span>เบอร์โทรผู้ส่งเริ่มต้น (บนใบปะหน้า)</span>
            </label>
            <input
              type="text"
              placeholder="08x-xxx-xxxx"
              value={form.senderPhone}
              onChange={(e) => setForm({ ...form, senderPhone: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-slate-400" />
              <span>ที่อยู่ร้านค้า (สำหรับใบปะหน้า / ใบเสร็จ)</span>
            </label>
            <textarea
              rows={2}
              placeholder="บ้านเลขที่ / ถนน / แขวง-ตำบล / เขต-อำเภอ / จังหวัด / รหัสไปรษณีย์"
              value={form.senderAddress}
              onChange={(e) => setForm({ ...form, senderAddress: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            />
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-400" />
              <span>ข้อความท้ายบิล / ขอบคุณลูกค้า</span>
            </label>
            <input
              type="text"
              value={form.receiptFooter}
              onChange={(e) => setForm({ ...form, receiptFooter: e.target.value })}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            />
          </div>

          {isOwner && (
            <div className="md:col-span-2 pt-1">
              <ImageUploader
                images={logoImages}
                onChange={setLogoImages}
                maxFiles={1}
                allowCamera={false}
                folder="products"
                sku="SHOP-LOGO"
                label="โลโก้ร้านค้า (แสดงบนหัวเว็บ & ใบเสร็จ)"
              />
            </div>
          )}
        </div>

        {err && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}
        {msg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{msg}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingAll || savingPreferences}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
          >
            {savingAll || savingPreferences ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>บันทึกข้อมูลร้านค้า</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export function SalesShippingSection({
  preferences,
  onSavePreferences,
  savingPreferences,
}: PreferencesSectionProps) {
  const [form, setForm] = useState<ShopPreferences>(preferences);
  const [msg, setMsg] = useState<string | null>(null);
  const [cleanupStats, setCleanupStats] = useState<{
    totalClips: number;
    expiredClips: number;
    storageUsedMb: number;
    quotaLabel: string;
  } | null>(null);
  const [cleaningNow, setCleaningNow] = useState(false);

  const loadCleanupStats = () => {
    fetch('/api/packing/cleanup', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.totalClips === 'number') setCleanupStats(d);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadCleanupStats();
  }, []);

  const handleCleanupNow = async () => {
    setCleaningNow(true);
    setMsg(null);
    try {
      const days = form.packingVideoRetentionDays ?? 60;
      const res = await fetch('/api/packing/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ retentionDays: days }),
      });
      const data = await res.json();
      if (res.ok) {
        setMsg(
          data.deletedCount > 0
            ? `ลบคลิปแพ็กของที่เก่ากว่า ${days} วันออกแล้ว ${data.deletedCount} คลิป`
            : 'ยังไม่มีคลิปแพ็กของที่ครบกำหนดลบ'
        );
        loadCleanupStats();
      }
    } finally {
      setCleaningNow(false);
    }
  };

  useEffect(() => {
    setForm(preferences);
  }, [preferences]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    await onSavePreferences(form);
    setMsg('บันทึกค่าเริ่มต้นการขายและจัดส่งเรียบร้อยแล้ว');
  };

  const channels = Object.entries(SALES_CHANNELS_CONFIG) as Array<
    [SalesChannel, { label: string }]
  >;

  return (
    <form
      onSubmit={handleSave}
      className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5"
    >
      <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
        <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center">
          <Truck className="w-4 h-4" />
        </div>
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            ตั้งค่าเริ่มต้นการเปิดบิล &amp; ใบปะหน้าพัสดุ
          </h2>
          <p className="text-xs text-slate-500">
            กำหนดค่าส่งเริ่มต้น เกณฑ์ส่งฟรี และขนาดใบปะหน้าที่ใช้ประจำ
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 block">
            ช่องทางขายเริ่มต้นตอนเปิดบิล
          </label>
          <select
            value={form.defaultChannel}
            onChange={(e) => setForm({ ...form, defaultChannel: e.target.value })}
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
          >
            {channels.map(([key, cfg]) => (
              <option key={key} value={key}>
                {cfg.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 block">
            ค่าจัดส่งเริ่มต้น (฿)
          </label>
          <input
            type="number"
            min={0}
            value={form.defaultShippingFee}
            onChange={(e) =>
              setForm({ ...form, defaultShippingFee: Math.max(0, Number(e.target.value) || 0) })
            }
            className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 block">
            ยอดซื้อขั้นต่ำส่งฟรี (฿) — ใส่ 0 หากไม่มีส่งฟรี
          </label>
          <input
            type="number"
            min={0}
            value={form.freeShippingThreshold}
            onChange={(e) =>
              setForm({
                ...form,
                freeShippingThreshold: Math.max(0, Number(e.target.value) || 0),
              })
            }
            className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
          />
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-700 block">
            ขนาดใบปะหน้าพัสดุเริ่มต้น
          </label>
          <select
            value={form.defaultLabelFormat}
            onChange={(e) =>
              setForm({
                ...form,
                defaultLabelFormat: e.target.value as ShopPreferences['defaultLabelFormat'],
              })
            }
            className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
          >
            <option value="100x150">100 × 150 mm (ใบปะหน้ามาตรฐาน)</option>
            <option value="50x50">50 × 50 mm (สติกเกอร์จัตุรัส)</option>
            <option value="50x30">50 × 30 mm (สติกเกอร์ขนาดเล็ก)</option>
          </select>
        </div>

        <div className="space-y-1.5 md:col-span-2">
          <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
            <QrCode className="w-3.5 h-3.5 text-slate-400" />
            <span>QR Code บนใบปะหน้าเริ่มต้น</span>
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setForm({ ...form, defaultQrMode: 'order_no' })}
              className={`p-3 rounded-xl border text-left text-xs transition cursor-pointer ${
                form.defaultQrMode === 'order_no'
                  ? 'border-zinc-900 bg-zinc-900/5 font-semibold text-zinc-900'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <div>เลขที่บิล (Order No.)</div>
              <p className="text-[11px] font-normal text-slate-500 mt-0.5">
                เหมาะสำหรับสแกนเข้าหน้าแพ็กของในระบบทันที
              </p>
            </button>
            <button
              type="button"
              onClick={() => setForm({ ...form, defaultQrMode: 'packing_url' })}
              className={`p-3 rounded-xl border text-left text-xs transition cursor-pointer ${
                form.defaultQrMode === 'packing_url'
                  ? 'border-zinc-900 bg-zinc-900/5 font-semibold text-zinc-900'
                  : 'border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <div>ลิงก์หน้าแพ็กของ (Packing URL)</div>
              <p className="text-[11px] font-normal text-slate-500 mt-0.5">
                สแกนจากกล้องมือถือทั่วไปแล้วเปิดหน้าแพ็กทันที
              </p>
            </button>
          </div>
        </div>

        {/* Shop Bank & PromptPay */}
        <div className="md:col-span-2 pt-3 border-t border-slate-100 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
            <Landmark className="w-4 h-4 text-emerald-600" />
            <span>บัญชีรับเงินของร้าน (สำหรับให้ลูกค้าโอนค่าสินค้า)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">ชื่อธนาคาร</span>
              <input
                type="text"
                placeholder="เช่น กสิกรไทย / ไทยพาณิชย์"
                value={form.bankName}
                onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">เลขบัญชีธนาคาร</span>
              <input
                type="text"
                placeholder="เลขบัญชีธนาคาร"
                value={form.bankAccountNumber}
                onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">ชื่อบัญชี</span>
              <input
                type="text"
                placeholder="เช่น บจก. วิวีดา คริสตัล"
                value={form.bankAccountName}
                onChange={(e) => setForm({ ...form, bankAccountName: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-600">เลข PromptPay</span>
              <input
                type="text"
                placeholder="เบอร์โทร / เลขประจำตัวผู้เสียภาษี"
                value={form.promptpayId}
                onChange={(e) => setForm({ ...form, promptpayId: e.target.value })}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
              />
            </label>
          </div>
        </div>

        {/* Auto-cleanup old packing videos */}
        <div className="md:col-span-2 pt-3 border-t border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <Video className="w-4 h-4 text-purple-600" />
              <span>ระบบลบคลิปแพ็กของเก่าอัตโนมัติ (ประหยัดพื้นที่ Cloud)</span>
            </div>
            {cleanupStats && (
              <span className="text-[11px] font-medium text-slate-500">
                มี {cleanupStats.totalClips} คลิป • ครบกำหนดลบ {cleanupStats.expiredClips} คลิป
              </span>
            )}
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <select
              value={form.packingVideoRetentionDays ?? 60}
              onChange={(e) =>
                setForm({
                  ...form,
                  packingVideoRetentionDays: Number(e.target.value),
                })
              }
              className="flex-1 px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            >
              <option value={14}>เก็บไว้ 14 วัน แล้วลบคลิปอัตโนมัติ</option>
              <option value={30}>เก็บไว้ 30 วัน แล้วลบคลิปอัตโนมัติ</option>
              <option value={60}>เก็บไว้ 60 วัน แล้วลบคลิปอัตโนมัติ (แนะนำ)</option>
              <option value={90}>เก็บไว้ 90 วัน แล้วลบคลิปอัตโนมัติ</option>
              <option value={0}>เก็บถาวร (ไม่ลบคลิปอัตโนมัติ)</option>
            </select>
            <button
              type="button"
              onClick={handleCleanupNow}
              disabled={cleaningNow || (form.packingVideoRetentionDays ?? 60) <= 0}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-700 cursor-pointer transition"
            >
              {cleaningNow ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Trash2 className="w-3.5 h-3.5 text-rose-500" />
              )}
              <span>ล้างคลิปเก่าตอนนี้</span>
            </button>
          </div>
          <p className="text-[11px] text-slate-400">
            ระบบจะลบเฉพาะไฟล์วิดีโอแพ็กของที่เก่าเกินกำหนดเพื่อคืนพื้นที่ Cloud โดยข้อมูลบิลและรูปสินค้ายังคงอยู่ครบถ้วน
          </p>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={savingPreferences}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
        >
          {savingPreferences ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          <span>บันทึกการตั้งค่าการขาย &amp; จัดส่ง</span>
        </button>
      </div>
    </form>
  );
}

export function CostsAccountingSection({
  preferences,
  onSavePreferences,
  savingPreferences,
}: PreferencesSectionProps) {
  const { role } = useShop();
  const isOwner = role === 'owner';

  const [form, setForm] = useState<ShopPreferences>(preferences);
  const [markupText, setMarkupText] = useState(
    (preferences.markupPresets || DEFAULT_SHOP_PREFERENCES.markupPresets).join(', ')
  );
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    setForm(preferences);
    setMarkupText(
      (preferences.markupPresets || DEFAULT_SHOP_PREFERENCES.markupPresets).join(', ')
    );
  }, [preferences]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);

    const parsedMarkups = markupText
      .split(',')
      .map((s) => parseFloat(s.trim()))
      .filter((n) => Number.isFinite(n) && n > 0);

    await onSavePreferences({
      ...form,
      markupPresets:
        parsedMarkups.length > 0
          ? parsedMarkups
          : DEFAULT_SHOP_PREFERENCES.markupPresets,
    });
    setMsg('บันทึกการตั้งค่าต้นทุน & บัญชีเรียบร้อยแล้ว');
  };

  const handleResetShopData = async (target: 'products' | 'expenses') => {
    const label = target === 'products' ? 'สินค้าทั้งหมด' : 'ค่าใช้จ่ายและล็อตทั้งหมด';
    const typed = prompt(
      `คำเตือน: การลบ${label}ของร้านนี้ไม่สามารถกู้คืนได้!\nพิมพ์คำว่า DELETE เพื่อยืนยัน:`
    );
    if (typed !== 'DELETE') return;

    setResetting(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await fetch('/api/reset-data', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'ไม่สามารถล้างข้อมูลได้');
      setMsg(data.message || 'ล้างข้อมูลเรียบร้อยแล้ว');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'เกิดข้อผิดพลาด');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Markup & Packaging & Low Stock Thresholds */}
      <form
        onSubmit={handleSave}
        className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
            <Calculator className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              ตั้งค่าคำนวณกำไร, ตัวคูณราคา &amp; เกณฑ์แจ้งเตือนสต็อก
            </h2>
            <p className="text-xs text-slate-500">
              ใช้เป็นค่าเริ่มต้นในการคำนวณราคาขายด่วน ต้นทุนแพ็คของ และแจ้งเตือนของใกล้หมด
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              ตัวคูณราคาขายแนะนำ (คั่นด้วยลูกน้ำ)
            </label>
            <input
              type="text"
              placeholder="2, 2.5, 3"
              value={markupText}
              onChange={(e) => setMarkupText(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              ค่าแพ็กเกจต่อชิ้นเริ่มต้น (฿)
            </label>
            <input
              type="number"
              min={0}
              value={form.defaultPackagingCost}
              onChange={(e) =>
                setForm({
                  ...form,
                  defaultPackagingCost: Math.max(0, Number(e.target.value) || 0),
                })
              }
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
              <Package className="w-3.5 h-3.5 text-slate-400" />
              <span>เกณฑ์แจ้งเตือนสต็อกใกล้หมด (ชิ้น)</span>
            </label>
            <input
              type="number"
              min={0}
              value={form.defaultLowStockThreshold}
              onChange={(e) =>
                setForm({
                  ...form,
                  defaultLowStockThreshold: Math.max(0, Math.round(Number(e.target.value) || 0)),
                })
              }
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl tabular-nums focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            />
          </div>
        </div>

        {err && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{err}</span>
          </div>
        )}
        {msg && (
          <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{msg}</span>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingPreferences}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
          >
            {savingPreferences ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>บันทึกการตั้งค่าบัญชี</span>
          </button>
        </div>
      </form>

      {/* Export CSV + Danger Zone (Owner Only) */}
      {isOwner && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
              <Download className="w-4 h-4 text-emerald-600" />
              <span>ส่งออกข้อมูลบัญชี &amp; สต็อก (CSV)</span>
            </div>
            <p className="text-xs text-slate-500">
              ดาวน์โหลดไฟล์ CSV ภาษาไทยพร้อมเปิดใน Excel หรือ Google Sheets
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <a
                href="/api/export/products"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-semibold transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ส่งออกสต็อกสินค้า</span>
              </a>
              <a
                href="/api/export/expenses"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-semibold transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>ส่งออกค่าใช้จ่าย &amp; ล็อต</span>
              </a>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-rose-200 p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-rose-700">
              <ShieldAlert className="w-4 h-4" />
              <span>ล้างข้อมูลทดสอบ (เฉพาะร้านนี้)</span>
            </div>
            <p className="text-xs text-slate-500">
              ลบข้อมูลเฉพาะร้านของคุณ (ต้องพิมพ์ DELETE เพื่อยืนยัน ป้องกันการกดพลาด)
            </p>
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                disabled={resetting}
                onClick={() => handleResetShopData('products')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ล้างข้อมูลสินค้า</span>
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => handleResetShopData('expenses')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-semibold cursor-pointer transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>ล้างรายจ่าย &amp; ล็อต</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
