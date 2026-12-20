'use client';

import React, { useEffect, useState } from 'react';
import {
  UserCircle2,
  Mail,
  KeyRound,
  LogOut,
  Save,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Building2,
  HardDrive,
} from 'lucide-react';
import { useShop } from '@/components/ShopProvider';
import { createSupabaseBrowserClient } from '@/lib/supabaseBrowser';

export default function AccountSection() {
  const { userEmail, authMode, shop, shopName, shops, role, switchShop, logout } = useShop();

  const [fullName, setFullName] = useState('');
  const [providerLabel, setProviderLabel] = useState<string>('Email / Password');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [storageInfo, setStorageInfo] = useState<{
    storageUsedMb: number;
    quotaMb: number;
    quotaLabel: string;
    totalClips: number;
    expiredClips: number;
    retentionDays: number;
  } | null>(null);

  useEffect(() => {
    fetch('/api/packing/cleanup', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && typeof d.quotaMb === 'number') setStorageInfo(d);
      })
      .catch(() => {});
  }, [shop?.id]);

  useEffect(() => {
    if (authMode !== 'supabase') return;
    const supabase = createSupabaseBrowserClient();
    supabase.auth
      .getUser()
      .then(({ data }) => {
        const u = data?.user;
        if (!u) return;
        const metaName =
          (u.user_metadata?.full_name as string | undefined) ||
          (u.user_metadata?.name as string | undefined) ||
          '';
        setFullName(metaName);
        const providers = Array.isArray(u.app_metadata?.providers)
          ? (u.app_metadata.providers as string[])
          : [];
        if (providers.includes('google')) {
          setProviderLabel('Google Account');
        } else {
          setProviderLabel('Email / Password');
        }
      })
      .catch(() => {});
  }, [authMode]);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    if (authMode !== 'supabase') return;

    setSavingProfile(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.updateUser({
        data: { full_name: fullName.trim() },
      });
      if (error) throw error;
      setMsg('บันทึกชื่อผู้ใช้เรียบร้อยแล้ว');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'ไม่สามารถอัปเดตชื่อผู้ใช้ได้');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErr(null);
    if (authMode !== 'supabase') return;

    if (newPassword.length < 6) {
      setErr('รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErr('รหัสผ่านใหม่ทั้ง 2 ช่องไม่ตรงกัน');
      return;
    }

    setSavingPassword(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });
      if (error) throw error;
      setNewPassword('');
      setConfirmPassword('');
      setMsg('เปลี่ยนรหัสผ่านเรียบร้อยแล้ว');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'ไม่สามารถเปลี่ยนรหัสผ่านได้');
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Account Summary Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
              <UserCircle2 className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">บัญชีผู้ใช้ของฉัน (Account)</h2>
              <p className="text-xs text-slate-500">
                {authMode === 'supabase'
                  ? `เข้าสู่ระบบด้วย ${providerLabel}`
                  : 'เข้าสู่ระบบด้วยรหัสผ่านร้าน (Passcode)'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>ออกจากระบบ</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] text-slate-500 flex items-center gap-1">
              <Mail className="w-3 h-3" />
              <span>อีเมลบัญชี</span>
            </div>
            <div className="font-semibold text-slate-900 mt-1 truncate">
              {userEmail || 'ไม่ระบุ (Passcode)'}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] text-slate-500 flex items-center gap-1">
              <Building2 className="w-3 h-3" />
              <span>ร้านที่กำลังใช้งาน</span>
            </div>
            <div className="font-semibold text-slate-900 mt-1 truncate">{shopName}</div>
          </div>

          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-[11px] text-slate-500">สิทธิ์ของคุณในร้านนี้</div>
            <div className="font-bold text-slate-900 mt-1">
              {role === 'admin'
                ? 'แอดมินขาย (Admin)'
                : role === 'packer'
                ? 'คนแพ็คของ (Packer)'
                : 'เจ้าของร้าน (Owner)'}
            </div>
          </div>
        </div>

        {shops.length > 1 && shop && (
          <div className="pt-2">
            <label className="text-xs font-semibold text-slate-700 block mb-1.5">
              สลับร้านค้าที่สังกัด
            </label>
            <select
              value={shop.id}
              onChange={(e) => switchShop(e.target.value)}
              className="w-full sm:max-w-xs px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800"
            >
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.role})
                </option>
              ))}
            </select>
          </div>
        )}

        {storageInfo && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                <HardDrive className="w-3.5 h-3.5 text-slate-500" />
                <span>พื้นที่จัดเก็บรูป &amp; วิดีโอ (Cloud Storage)</span>
              </span>
              <span className="font-mono font-bold text-slate-900">
                {storageInfo.storageUsedMb >= 1024
                  ? `${(storageInfo.storageUsedMb / 1024).toFixed(2)} GB`
                  : `${storageInfo.storageUsedMb.toFixed(1)} MB`}{' '}
                / {storageInfo.quotaLabel}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  storageInfo.storageUsedMb / Math.max(1, storageInfo.quotaMb) > 0.85
                    ? 'bg-rose-500'
                    : 'bg-zinc-900'
                }`}
                style={{
                  width: `${Math.min(
                    100,
                    Math.max(2, (storageInfo.storageUsedMb / Math.max(1, storageInfo.quotaMb)) * 100)
                  )}%`,
                }}
              />
            </div>
            <p className="text-[11px] text-slate-500">
              คลิปแพ็กของในคลัง: {storageInfo.totalClips} คลิป •{' '}
              {storageInfo.retentionDays > 0
                ? `ลบคลิปแพ็กของเก่าอัตโนมัติทุก ${storageInfo.retentionDays} วัน (ตั้งค่าได้ที่หมวด การขาย & จัดส่ง)`
                : 'ปิดการลบคลิปอัตโนมัติ'}
            </p>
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

      {authMode === 'supabase' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Display Name */}
          <form
            onSubmit={handleSaveName}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3.5"
          >
            <div className="text-xs font-bold text-slate-900">ชื่อแสดงผล (Display Name)</div>
            <input
              type="text"
              placeholder="ชื่อเล่น หรือชื่อ-นามสกุล"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            />
            <button
              type="submit"
              disabled={savingProfile}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
            >
              {savingProfile ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>บันทึกชื่อ</span>
            </button>
          </form>

          {/* Change Password */}
          <form
            onSubmit={handleChangePassword}
            className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
          >
            <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-slate-500" />
              <span>ตั้ง / เปลี่ยนรหัสผ่าน</span>
            </div>
            <input
              type="password"
              placeholder="รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            />
            <input
              type="password"
              placeholder="ยืนยันรหัสผ่านใหม่อีกครั้ง"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="w-full px-3.5 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-zinc-900"
            />
            <button
              type="submit"
              disabled={savingPassword}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
            >
              {savingPassword ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <KeyRound className="w-3.5 h-3.5" />
              )}
              <span>อัปเดตรหัสผ่าน</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
