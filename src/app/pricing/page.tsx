'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Check,
  Gem,
  ArrowLeft,
  ArrowRight,
  ShieldCheck,
  QrCode,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import { SAAS_PLANS, getShopPlanStatus, PlanDefinition } from '@/lib/planConfig';
import { useShop } from '@/components/ShopProvider';
import ImageUploader from '@/components/ImageUploader';

export default function PricingPage() {
  const { shop, shopName, userEmail, loading } = useShop();
  const planStatus = getShopPlanStatus(shop);

  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [selectedPlan, setSelectedPlan] = useState<PlanDefinition | null>(null);
  const [slipImages, setSlipImages] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const handleOpenUpgrade = (plan: PlanDefinition) => {
    if (plan.id === 'trial') {
      window.location.href = shop ? '/products' : '/login';
      return;
    }
    if (!shop && !loading) {
      window.location.href = '/login?next=/pricing';
      return;
    }
    setSelectedPlan(plan);
    setSlipImages([]);
    setNote('');
    setSubmitError(null);
    setSubmitSuccess(null);
  };

  const handleSubmitBilling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan) return;
    setSubmitError(null);
    setSubmitSuccess(null);

    const amount =
      billingCycle === 'yearly'
        ? selectedPlan.priceYearly
        : selectedPlan.priceMonthly;

    if (slipImages.length === 0) {
      setSubmitError('กรุณาอัปโหลดรูปสลิปการโอนเงินก่อนส่งคำขอ');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/billing/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          plan: selectedPlan.id,
          billingCycle,
          amount,
          slipUrl: slipImages[0],
          note,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || 'ส่งคำขอไม่สำเร็จ');
        return;
      }
      setSubmitSuccess(data.message || 'ส่งหลักฐานแจ้งโอนเรียบร้อยแล้ว!');
    } catch {
      setSubmitError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fafafa] text-zinc-900">
      {/* Top Bar */}
      <header className="border-b border-zinc-200 bg-white">
        <div className="max-w-5xl mx-auto px-5 py-4 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
              <Gem className="w-4 h-4" />
            </span>
            <span className="font-semibold text-sm tracking-tight text-zinc-900">
              Crystal Inventory
            </span>
          </Link>

          <div className="flex items-center gap-2.5">
            {shop ? (
              <Link
                href="/products"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-xs font-semibold text-zinc-800 transition"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>กลับไปคลังสินค้า ({shopName})</span>
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold transition"
              >
                <span>เข้าสู่ระบบ / ทดลองใช้ฟรี</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-5 py-12 space-y-10">
        {/* Hero Header */}
        <div className="text-center max-w-2xl mx-auto space-y-4">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-zinc-900 text-balance">
            โปรแกรมจัดการสต็อกหินและบัญชีสำหรับร้านคริสตัล
          </h1>
          <p className="text-sm sm:text-base text-zinc-600 leading-relaxed">
            สร้างรหัส SKU ตามทรงและชนิดหินอัตโนมัติ หารต้นทุนรายล็อต พิมพ์ป้าย QR ตรงเข้า NIIMBOT B2 Pro พร้อมระบบอัดคลิปแพ็กของและสรุปกำไร-ขาดทุนในที่เดียว
          </p>

          {shop && (
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-white border border-zinc-200 text-xs font-medium text-zinc-700">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>
                ร้านปัจจุบัน: <strong>{shopName}</strong> • แพ็กเกจ{' '}
                <strong>{planStatus.planLabel}</strong>
                {planStatus.daysLeft !== null
                  ? ` (เหลือ ${planStatus.daysLeft} วัน)`
                  : ''}
              </span>
            </div>
          )}

          {/* Billing Cycle Toggle */}
          <div className="pt-2 flex items-center justify-center">
            <div className="inline-flex p-1 rounded-xl bg-zinc-200/70 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-4 py-2 rounded-lg transition cursor-pointer ${
                  billingCycle === 'monthly'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                รายเดือน
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('yearly')}
                className={`px-4 py-2 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
                  billingCycle === 'yearly'
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <span>รายปี</span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  ฟรี 2 เดือน
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Plan Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {SAAS_PLANS.map((plan) => {
            const price =
              billingCycle === 'yearly' ? plan.priceYearly : plan.priceMonthly;
            const isPro = plan.id === 'pro';
            const isCurrent = shop?.plan === plan.id;

            return (
              <div
                key={plan.id}
                className={`rounded-2xl p-6 flex flex-col justify-between bg-white border ${
                  isPro
                    ? 'border-zinc-900 shadow-lg'
                    : 'border-zinc-200'
                }`}
              >
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-zinc-900">{plan.name}</h2>
                    {plan.badge && (
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-zinc-900 text-white">
                        {plan.badge}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-zinc-500 min-h-[32px]">{plan.tagline}</p>

                  <div className="pt-1 pb-2 border-b border-zinc-100">
                    <div className="flex items-baseline gap-1 tabular-nums">
                      <span className="text-3xl font-bold text-zinc-900">
                        {price === 0 ? 'ฟรี' : `฿${price.toLocaleString()}`}
                      </span>
                      {price > 0 && (
                        <span className="text-xs text-zinc-500">
                          / {billingCycle === 'yearly' ? 'ปี' : 'เดือน'}
                        </span>
                      )}
                    </div>
                  </div>

                  <ul className="space-y-2.5 text-xs text-zinc-700">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="pt-6">
                  <button
                    type="button"
                    onClick={() => handleOpenUpgrade(plan)}
                    className={`w-full py-2.5 px-4 rounded-xl text-xs font-semibold transition cursor-pointer ${
                      isPro
                        ? 'bg-zinc-900 hover:bg-zinc-800 text-white'
                        : 'bg-zinc-100 hover:bg-zinc-200 text-zinc-900'
                    }`}
                  >
                    {isCurrent
                      ? plan.id === 'trial'
                        ? 'ใช้งานคลังสินค้า (แพ็กเกจปัจจุบัน)'
                        : 'ต่ออายุแพ็กเกจนี้'
                      : plan.id === 'trial'
                      ? shop
                        ? 'ใช้งานคลังสินค้า'
                        : 'เริ่มทดลองใช้ฟรี 14 วัน'
                      : 'เลือกแพ็กเกจนี้'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </main>

      {/* PromptPay Upgrade / Slip Modal */}
      {selectedPlan && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-zinc-950/60 flex items-center justify-center p-4"
          onClick={() => !submitting && setSelectedPlan(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md bg-white rounded-2xl border border-zinc-200 shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <QrCode className="w-4 h-4 text-zinc-700" />
                <h3 className="text-sm font-bold text-zinc-900">
                  แจ้งโอนชำระแพ็กเกจ {selectedPlan.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPlan(null)}
                aria-label="ปิดหน้าต่าง"
                className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitBilling} className="p-5 space-y-4">
              <div className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs space-y-1">
                <p className="text-zinc-500">
                  ร้าน: <strong className="text-zinc-900">{shopName}</strong>{' '}
                  {userEmail ? `(${userEmail})` : ''}
                </p>
                <p className="text-zinc-500 tabular-nums">
                  ยอดโอน:{' '}
                  <strong className="text-base text-zinc-900">
                    ฿
                    {(billingCycle === 'yearly'
                      ? selectedPlan.priceYearly
                      : selectedPlan.priceMonthly
                    ).toLocaleString()}
                  </strong>{' '}
                  ({billingCycle === 'yearly' ? 'รายปี' : 'รายเดือน'})
                </p>
                <div className="mt-2 pt-2 border-t border-zinc-200/80 space-y-1 text-[11px] text-zinc-600">
                  <p className="font-semibold text-zinc-800">ช่องทางโอนชำระค่าแพ็กเกจ:</p>
                  {process.env.NEXT_PUBLIC_BILLING_PROMPTPAY || process.env.NEXT_PUBLIC_BILLING_BANK ? (
                    <>
                      {process.env.NEXT_PUBLIC_BILLING_PROMPTPAY && (
                        <p>
                          PromptPay: <strong className="font-mono text-zinc-900 select-all">{process.env.NEXT_PUBLIC_BILLING_PROMPTPAY}</strong>
                        </p>
                      )}
                      {process.env.NEXT_PUBLIC_BILLING_BANK && (
                        <p>
                          บัญชีธนาคาร: <strong className="text-zinc-900 select-all">{process.env.NEXT_PUBLIC_BILLING_BANK}</strong>
                        </p>
                      )}
                    </>
                  ) : (
                    <p className="text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                      ติดต่อแอดมินเพื่อขอรับ QR PromptPay / เลขบัญชีโอนชำระ ก่อนแนบสลิปด้านล่าง
                    </p>
                  )}
                </div>
              </div>

              <ImageUploader
                images={slipImages}
                onChange={setSlipImages}
                maxFiles={1}
                allowCamera={false}
                folder="receipts"
                label="แนบสลิปการโอนเงิน"
              />

              <div>
                <label className="text-xs font-medium text-zinc-700 block mb-1">
                  หมายเหตุเพิ่มเติม (ถ้ามี)
                </label>
                <input
                  type="text"
                  placeholder="เช่น โอนเวลา 14:30 น. / LINE ID ติดต่อกลับ"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-zinc-50 border border-zinc-200 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                />
              </div>

              {submitError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{submitError}</span>
                </div>
              )}

              {submitSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{submitSuccess}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedPlan(null)}
                  className="px-3.5 py-2 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
                >
                  ปิด
                </button>
                <button
                  type="submit"
                  disabled={submitting || Boolean(submitSuccess)}
                  className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  {submitting ? 'กำลังส่งข้อมูล...' : 'ส่งหลักฐานแจ้งโอน'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
