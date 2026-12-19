'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Store,
  ArrowRight,
  AlertCircle,
  Loader2,
  LogOut,
  CheckCircle2,
} from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabaseBrowser';

export default function OnboardingPage() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [shopName, setShopName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/shops/me')
      .then(async (res) => {
        if (!active) return;
        if (res.status === 401) {
          router.replace('/login');
          return;
        }
        const data = await res.json();
        if (data.shop) {
          router.replace('/products');
          return;
        }
        setUserEmail(data.userEmail || null);
        setChecking(false);
      })
      .catch(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [router]);

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (shopName.trim().length < 2) {
      setErrorMsg('กรุณากรอกชื่อร้านอย่างน้อย 2 ตัวอักษร');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/shops/onboarding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: shopName.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'ไม่สามารถสร้างร้านได้');
        setSubmitting(false);
        return;
      }
      router.replace('/products');
      router.refresh();
    } catch {
      setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    const supabase = createSupabaseBrowserClient();
    await supabase.auth.signOut();
    router.replace('/login');
    router.refresh();
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#fafafa] flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-zinc-500" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fafafa] flex items-center justify-center p-5">
      <div className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 shadow-sm p-7 sm:p-8 space-y-6">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-2">
            <div className="w-11 h-11 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
              <Store className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">
                ตั้งค่าร้านค้าของคุณ
              </h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                {userEmail
                  ? `เข้าสู่ระบบด้วย ${userEmail}`
                  : 'สร้างพื้นที่ร้านค้าแยกเฉพาะของคุณ (ทดลองใช้ฟรี 14 วัน)'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>ออก</span>
          </button>
        </div>

        <form onSubmit={handleCreateShop} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="shop-name"
              className="text-xs font-semibold text-zinc-800 block"
            >
              ชื่อร้านค้า (จะแสดงบนป้าย QR และใบปะหน้าพัสดุ)
            </label>
            <input
              id="shop-name"
              type="text"
              autoFocus
              required
              placeholder="เช่น Aura Gemstones, Moonstone Studio"
              value={shopName}
              onChange={(e) => {
                setShopName(e.target.value);
                if (errorMsg) setErrorMsg(null);
              }}
              className="w-full px-3.5 py-2.5 text-sm bg-zinc-50 border border-zinc-200 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 text-zinc-900"
            />
          </div>

          <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 space-y-1.5 text-xs text-zinc-600">
            <div className="flex items-center gap-2 text-zinc-800 font-semibold">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>สิ่งที่ระบบเตรียมให้ร้านใหม่อัตโนมัติ:</span>
            </div>
            <p className="pl-5 text-[11px] text-zinc-500 leading-relaxed">
              คลังสินค้าแยกเฉพาะร้าน, รายการชนิดหินและทรงหินมาตรฐาน, ระบบรหัส SKU อัตโนมัติ และสิทธิ์ใช้งานทดลองฟรี 14 วัน
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-sm font-semibold transition cursor-pointer"
          >
            <span>
              {submitting ? 'กำลังสร้างร้านค้า...' : 'สร้างร้านค้าและเริ่มใช้งาน'}
            </span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
