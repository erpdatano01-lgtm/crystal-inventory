'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Gem,
  PackageCheck,
  ShoppingBag,
  Receipt,
  LayoutDashboard,
  PlusCircle,
  FileSpreadsheet,
  Menu,
  X,
  Sparkles,
  Settings,
  Video,
  CornerDownRight,
  Gift,
  Box,
  Megaphone,
  Lock,
  Layers,
  Ruler,
  ScanLine,
  type LucideIcon,
} from 'lucide-react';
import { isSupabaseConfigured } from '@/lib/supabase';
import GoogleSheetsModal from '@/components/GoogleSheetsModal';
import { useShop } from '@/components/ShopProvider';
import { getShopPlanStatus } from '@/lib/planConfig';

interface NavItem {
  href: string;
  label: string;
  mobileLabel: string;
  sublabel: string;
  badge?: string;
  icon: LucideIcon;
  isSubItem?: boolean;
  superAdminOnly?: boolean;
}

interface NavSection {
  title?: string;
  items: NavItem[];
}

export default function Navbar() {
  const pathname = usePathname();
  const { shopName, shops, shop, role, switchShop, logout, userEmail, isSuperAdmin } = useShop();
  const [mounted, setMounted] = useState(false);
  const [showSheetsModal, setShowSheetsModal] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const rawNavSections: NavSection[] = [
    {
      title: 'ภาพรวมระบบ',
      items: [
        {
          href: '/',
          label: 'ภาพรวม',
          mobileLabel: 'ภาพรวม',
          sublabel: 'Dashboard สรุปผล',
          icon: LayoutDashboard,
        },
      ],
    },
    {
      title: 'คลังสินค้า (Inventory)',
      items: [
        {
          href: '/products',
          label: 'คลังหิน & คริสตัล',
          mobileLabel: 'คลังหิน',
          sublabel: 'รายการหินทั้งหมดในคลัง',
          icon: PackageCheck,
        },
        {
          href: '/products/new',
          label: 'รับหินเข้าสต็อก',
          mobileLabel: 'รับเข้า',
          sublabel: 'ลงทะเบียน & บาร์โค้ด',
          icon: PlusCircle,
        },
        {
          href: '/measure',
          label: 'วัดขนาดด้วยกล้อง',
          mobileLabel: 'วัดขนาด',
          sublabel: 'อยู่ระหว่างพัฒนา (Prototype)',
          badge: 'Beta',
          icon: Ruler,
          superAdminOnly: true,
        },
        {
          href: '/stone-freebies',
          label: 'คลังหินของแถม',
          mobileLabel: 'หินของแถม',
          sublabel: 'หินกลิ้ง, หินดิบ & หินแถมลูกค้า',
          icon: Gem,
        },
        {
          href: '/freebies',
          label: 'คลังของแถม',
          mobileLabel: 'ของแถม',
          sublabel: 'โมเดลแมว, แม่เหล็ก & ของแจก',
          icon: Gift,
        },
        {
          href: '/packaging',
          label: 'คลังแพ็คเกจจิ้ง',
          mobileLabel: 'แพ็คเกจ',
          sublabel: 'กล่องพัสดุ, ถุงซิป & การ์ด',
          icon: Box,
        },
        {
          href: '/stands',
          label: 'คลังขาตั้ง & ฐานวาง',
          mobileLabel: 'ขาตั้ง',
          sublabel: 'ฐานลูกแก้ว, ขาตั้งอะคริลิค',
          icon: Layers,
        },
      ],
    },
    {
      title: 'การขาย & จัดส่ง',
      items: [
        {
          href: '/campaigns',
          label: 'จัดชุดขาย & Ads',
          mobileLabel: 'ชุดขาย/Ads',
          sublabel: 'แยกกลุ่มถ่าย & คละค่า Ads',
          icon: Megaphone,
        },
        {
          href: '/orders',
          label: 'เปิดบิล & บัญชี',
          mobileLabel: 'เปิดบิล',
          sublabel: 'FlowAccount Orders',
          icon: ShoppingBag,
        },
        {
          href: '/packing',
          label: 'อัดคลิปแพ็กของ',
          mobileLabel: 'แพ็กของ',
          sublabel: 'สแกนใบปะหน้า & เช็กของ',
          icon: Video,
        },
      ],
    },
    {
      title: 'ต้นทุน & บัญชีรายจ่าย',
      items: [
        {
          href: '/expenses',
          label: 'ค่าใช้จ่าย & ล็อต',
          mobileLabel: 'รายจ่าย',
          sublabel: 'Expenses & Lots',
          icon: Receipt,
        },
        {
          href: '/expenses/intake',
          label: 'สแกนบิลเข้าสต็อก',
          mobileLabel: 'สแกนบิล',
          sublabel: 'OCR ใบเสร็จ & รับของรายชิ้น',
          icon: ScanLine,
          isSubItem: true,
        },
      ],
    },
  ];

  const visibleNavSections = rawNavSections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        if (item.superAdminOnly && !isSuperAdmin) {
          return false;
        }
        if (isSuperAdmin) {
          return true;
        }
        if (role && role !== 'owner') {
          if (item.href === '/expenses' || item.href === '/expenses/intake') {
            return false;
          }
          if (
            role === 'packer' &&
            (item.href === '/products/new' || item.href === '/campaigns')
          ) {
            return false;
          }
        }
        return true;
      }),
    }))
    .filter((section) => section.items.length > 0);

  const navSections = visibleNavSections;
  const canExportSheets = isSuperAdmin || !role || role === 'owner';

  // Mobile bottom bar: keep <= 4 core destinations + 1 "เมนู" drawer trigger
  const mobileBottomItems = [
    { href: '/', label: 'ภาพรวม', icon: LayoutDashboard },
    { href: '/products', label: 'คลังหิน', icon: PackageCheck },
    { href: '/orders', label: 'เปิดบิล', icon: ShoppingBag },
    { href: '/packing', label: 'แพ็กของ', icon: Video },
  ];

  // Client-safe check based on NEXT_PUBLIC_ variables
  const isCloudConnected = Boolean(
    isSupabaseConfigured &&
    process.env.NEXT_PUBLIC_R2_PUBLIC_URL &&
    !process.env.NEXT_PUBLIC_R2_PUBLIC_URL.includes('pub-xxxx')
  );

  return (
    <>
      {/* ========================================================= */}
      {/* 1. DESKTOP LEFT SIDEBAR (md:fixed md:w-64)                */}
      {/* ========================================================= */}
      <aside className="hidden md:flex md:flex-col md:fixed md:inset-y-0 md:left-0 md:w-64 bg-white border-r border-zinc-200 z-40 select-none">
        {/* Brand Header */}
        <div className="px-5 py-5 border-b border-zinc-100">
          <Link href="/" className="flex items-center gap-3 group">
            {shop?.logo_url ? (
              <img
                src={shop.logo_url}
                alt={shopName}
                className="w-9 h-9 rounded-xl object-cover border border-zinc-200 shrink-0 bg-white"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-zinc-900 text-white flex items-center justify-center shrink-0">
                <Gem className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <h1 className="text-sm font-semibold tracking-tight text-zinc-900 truncate">
                  {shopName}
                </h1>
                {isSuperAdmin && (
                  <span className="text-[9px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-zinc-900 text-white shrink-0">
                    Admin
                  </span>
                )}
              </div>
              <p className="text-[11px] text-zinc-400 truncate">
                {userEmail || 'คลังหิน & บัญชี'}
              </p>
            </div>
          </Link>
          {shops.length > 1 && shop && (
            <select
              value={shop.id}
              onChange={(e) => switchShop(e.target.value)}
              aria-label="สลับร้านค้า"
              className="mt-2.5 w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-800 outline-none focus:ring-2 focus:ring-zinc-900"
            >
              {shops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Navigation Links (Grouped Sections) */}
        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto">
          {navSections.map((section, sIdx) => (
            <div key={sIdx} className="space-y-1">
              {section.title && (
                <div className="px-3 pb-1 text-[10px] font-medium tracking-wider text-zinc-400 uppercase">
                  {section.title}
                </div>
              )}
              <div className="space-y-0.5">
                {section.items.map((link) => {
                  const Icon = link.icon;
                  const isActive = pathname === link.href;
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs sm:text-[13px] transition group ${
                        link.isSubItem ? 'ml-4 pl-2.5' : ''
                      } ${
                        isActive
                          ? 'bg-zinc-900 text-white font-medium'
                          : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100/80 font-normal'
                      }`}
                    >
                      {link.isSubItem && (
                        <CornerDownRight
                          className={`w-3.5 h-3.5 shrink-0 -mr-0.5 ${
                            isActive
                              ? 'text-zinc-400'
                              : 'text-zinc-400 group-hover:text-zinc-700'
                          }`}
                        />
                      )}
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive
                            ? 'text-white'
                            : 'text-zinc-400 group-hover:text-zinc-700'
                        }`}
                      />
                      <div className="flex flex-col min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate leading-tight">{link.label}</span>
                          {link.badge && (
                            <span
                              className={`text-[9px] font-medium px-1.5 py-0.2 rounded shrink-0 ${
                                isActive
                                  ? 'bg-white/15 text-white'
                                  : 'bg-zinc-100 text-zinc-600'
                              }`}
                            >
                              {link.badge}
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Sidebar Footer Utilities */}
        <div className="p-4 border-t border-zinc-100 space-y-2">
          {/* Unified Settings Link */}
          <Link
            href="/settings"
            className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl border font-medium text-xs transition ${
              pathname === '/settings'
                ? 'bg-zinc-900 text-white border-zinc-900'
                : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50'
            }`}
          >
            <Settings
              className={`w-3.5 h-3.5 shrink-0 ${
                pathname === '/settings' ? 'text-white' : 'text-zinc-500'
              }`}
            />
            <span>Setting</span>
          </Link>

          {/* Google Sheets Sync Button (Owner / SuperAdmin only) */}
          {canExportSheets && (
            <button
              type="button"
              onClick={() => setShowSheetsModal(true)}
              className="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-white text-zinc-700 border border-zinc-200 hover:bg-zinc-50 font-medium text-xs transition"
              title="เชื่อมต่อ Google Sheets ดึงข้อมูลสด"
            >
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                <span>Google Sheets</span>
              </div>
              <span className="text-[10px] text-zinc-400 font-mono">SYNC</span>
            </button>
          )}

          {/* Cloud Status Badge & Plan Link */}
          {mounted && (
            <Link
              href="/pricing"
              className="flex items-center justify-between px-3 py-1.5 rounded-xl text-[11px] text-zinc-600 hover:text-zinc-900 border border-zinc-200/80 bg-zinc-50/70 hover:bg-zinc-100 transition"
            >
              <div className="flex items-center gap-1.5 truncate">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    isCloudConnected ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
                <span className="truncate">
                  {(() => {
                    const st = getShopPlanStatus(shop);
                    if (st.plan === 'trial' && st.daysLeft !== null) {
                      return st.isExpired
                        ? 'หมดอายุทดลองใช้'
                        : `ทดลองใช้ (${st.daysLeft} วัน)`;
                    }
                    return `แพ็กเกจ ${st.planLabel}`;
                  })()}
                </span>
              </div>
              <span className="text-[10px] font-semibold text-zinc-500 shrink-0">
                อัปเกรด
              </span>
            </Link>
          )}

          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 border border-zinc-200/80 transition cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
            <span>ออกจากระบบ</span>
          </button>
        </div>
      </aside>

      {/* ========================================================= */}
      {/* 2. MOBILE TOP BAR (md:hidden)                             */}
      {/* ========================================================= */}
      <header className="md:hidden fixed top-0 left-0 right-0 h-[calc(4rem+env(safe-area-inset-top))] pt-[env(safe-area-inset-top)] bg-white/95 backdrop-blur border-b border-zinc-200 z-40 px-4 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-2.5">
          {shop?.logo_url ? (
            <img
              src={shop.logo_url}
              alt={shopName}
              className="w-8 h-8 rounded-xl object-cover border border-zinc-200 shrink-0 bg-white"
            />
          ) : (
            <div className="w-8 h-8 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
              <Gem className="w-4 h-4" />
            </div>
          )}
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-sm font-semibold text-zinc-900 truncate max-w-[140px]">
                {shopName}
              </h1>
              {mounted && (
                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-700 border border-zinc-200 shrink-0">
                  {getShopPlanStatus(shop).planLabel}
                </span>
              )}
            </div>
            <p className="text-[10px] text-zinc-400 leading-tight truncate max-w-[170px]">
              {userEmail || 'คลังหิน & บัญชี'}
            </p>
          </div>
        </Link>

        <div className="flex items-center gap-2">
          {canExportSheets && (
            <button
              type="button"
              onClick={() => setShowSheetsModal(true)}
              className="p-2 rounded-xl bg-zinc-100 text-zinc-700 border border-zinc-200 hover:bg-zinc-200 transition"
              title="Google Sheets"
              aria-label="Google Sheets"
            >
              <FileSpreadsheet className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 rounded-xl bg-zinc-100 text-zinc-700 hover:bg-zinc-200 transition"
            aria-label="เปิดเมนู"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {/* ========================================================= */}
      {/* 3. MOBILE DRAWER OVERLAY (md:hidden)                      */}
      {/* ========================================================= */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="md:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-72 max-w-[85%] bg-white h-full shadow-2xl flex flex-col p-5 space-y-4 animate-in slide-in-from-left duration-200"
          >
            <div className="pb-3 border-b border-zinc-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5 min-w-0">
                  {shop?.logo_url ? (
                    <img
                      src={shop.logo_url}
                      alt={shopName}
                      className="w-8 h-8 rounded-xl object-cover border border-zinc-200 shrink-0 bg-white"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-xl bg-zinc-900 text-white flex items-center justify-center shrink-0">
                      <Gem className="w-4 h-4" />
                    </div>
                  )}
                  <span className="font-semibold text-zinc-900 truncate">{shopName}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="ปิดเมนู"
                  className="p-1.5 rounded-full hover:bg-zinc-100 text-zinc-400"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              {shops.length > 1 && shop && (
                <select
                  value={shop.id}
                  onChange={(e) => switchShop(e.target.value)}
                  aria-label="สลับร้านค้า"
                  className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-xs font-medium text-zinc-800 outline-none focus:ring-2 focus:ring-zinc-900"
                >
                  {shops.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <nav className="flex-1 space-y-4 overflow-y-auto">
              {navSections.map((section, sIdx) => (
                <div key={sIdx} className="space-y-1">
                  {section.title && (
                    <div className="px-2 pt-1 pb-1 text-[10px] font-medium tracking-wider text-zinc-400 uppercase">
                      {section.title}
                    </div>
                  )}
                  <div className="space-y-0.5">
                    {section.items.map((link) => {
                      const Icon = link.icon;
                      const isActive = pathname === link.href;
                      return (
                        <Link
                          key={link.href}
                          href={link.href}
                          onClick={() => setMobileMenuOpen(false)}
                          className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs sm:text-sm transition ${
                            link.isSubItem ? 'ml-4 pl-2.5' : ''
                          } ${
                            isActive
                              ? 'bg-zinc-900 text-white font-medium'
                              : 'text-zinc-700 hover:bg-zinc-100'
                          }`}
                        >
                          {link.isSubItem && (
                            <CornerDownRight
                              className={`w-3.5 h-3.5 shrink-0 ${
                                isActive ? 'text-zinc-400' : 'text-zinc-400'
                              }`}
                            />
                          )}
                          <Icon className="w-4 h-4 shrink-0" />
                          <div className="flex flex-col min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate">{link.label}</span>
                              {link.badge && (
                                <span
                                  className={`text-[9px] font-medium px-1.5 py-0.2 rounded shrink-0 ${
                                    isActive
                                      ? 'bg-white/15 text-white'
                                      : 'bg-zinc-100 text-zinc-600'
                                  }`}
                                >
                                  {link.badge}
                                </span>
                              )}
                            </div>
                            <span
                              className={`text-[10px] font-normal truncate ${
                                isActive ? 'text-zinc-300' : 'text-zinc-400'
                              }`}
                            >
                              {link.sublabel}
                            </span>
                          </div>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>

            <div className="pt-3 border-t border-zinc-100 space-y-2">
              <Link
                href="/settings"
                onClick={() => setMobileMenuOpen(false)}
                className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-zinc-900 text-white text-xs font-medium"
              >
                <Settings className="w-4 h-4" />
                <span>ตั้งค่าร้าน</span>
              </Link>
              {canExportSheets && (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setShowSheetsModal(true);
                  }}
                  className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-white text-zinc-700 border border-zinc-200 text-xs font-medium"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Google Sheets Sync</span>
                </button>
              )}
              {mounted && (
                <Link
                  href="/pricing"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex items-center justify-between px-3 py-2 rounded-xl text-[11px] text-zinc-600 border border-zinc-200 bg-zinc-50"
                >
                  <span className="truncate">
                    แพ็กเกจ {getShopPlanStatus(shop).planLabel}
                  </span>
                  <span className="font-semibold text-zinc-900">อัปเกรด</span>
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  logout();
                }}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-zinc-600 hover:bg-zinc-100 border border-zinc-200"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>ออกจากระบบ</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* 4. MOBILE BOTTOM NAVIGATION (md:hidden) — <= 5 items      */}
      {/* ========================================================= */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur border-t border-zinc-200 pb-safe">
        <div className="grid grid-cols-5 h-16 px-1">
          {mobileBottomItems.map((link) => {
            const Icon = link.icon;
            const isActive = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                className={`flex flex-col items-center justify-center gap-0.5 min-w-0 px-1 transition ${
                  isActive
                    ? 'text-zinc-900 font-semibold'
                    : 'text-zinc-400 hover:text-zinc-700'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="text-[10px] leading-tight text-center truncate w-full">
                  {link.label}
                </span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="flex flex-col items-center justify-center gap-0.5 min-w-0 px-1 text-zinc-400 hover:text-zinc-700 transition"
          >
            <Menu className="w-4 h-4 shrink-0" />
            <span className="text-[10px] leading-tight text-center truncate w-full">
              เมนูทั้งหมด
            </span>
          </button>
        </div>
      </nav>

      {/* Google Sheets Integration Modal */}
      <GoogleSheetsModal
        isOpen={showSheetsModal}
        onClose={() => setShowSheetsModal(false)}
      />
    </>
  );
}
