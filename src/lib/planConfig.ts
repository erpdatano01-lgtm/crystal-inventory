import { Shop, ShopPlan } from '@/types';

export interface PlanDefinition {
  id: ShopPlan;
  name: string;
  priceMonthly: number;
  priceYearly: number;
  storageQuotaMb: number;
  storageLabel: string;
  packingRetentionDays: number;
  tagline: string;
  badge?: string;
  features: string[];
}

export const SAAS_PLANS: PlanDefinition[] = [
  {
    id: 'trial',
    name: 'ทดลองใช้ฟรี 14 วัน',
    priceMonthly: 0,
    priceYearly: 0,
    storageQuotaMb: 500,
    storageLabel: '500 MB',
    packingRetentionDays: 14,
    tagline: 'ลองใช้งานจริงครบทุกฟีเจอร์ก่อนตัดสินใจ',
    features: [
      'พื้นที่เก็บรูป & วิดีโอ 500 MB',
      'คลังสินค้า + ตารางกรอกด่วน + SKU อัตโนมัติ',
      'เปิดบิลขาย + ใบปะหน้า + ป้าย QR',
      'ทดลองพิมพ์ NIIMBOT B2 Pro ได้ทันที',
      'ใช้งานได้สูงสุด 14 วัน (ลบคลิปแพ็กเก่าอัตโนมัติ 14 วัน)',
    ],
  },
  {
    id: 'starter',
    name: 'Starter',
    priceMonthly: 590,
    priceYearly: 5900,
    storageQuotaMb: 5120,
    storageLabel: '5 GB',
    packingRetentionDays: 30,
    tagline: 'เหมาะสำหรับร้านหินเริ่มต้นที่ต้องการคุมสต็อกแม่นยำ',
    features: [
      'พื้นที่เก็บรูปสินค้า 5 GB',
      'สินค้าในคลังสูงสุด 500 ชิ้น / เดือน',
      'ระบบ SKU อัตโนมัติตามทรง & ชนิดหิน',
      'เปิดบิลขาย + ใบปะหน้า 100×150 / 50×50',
      'บัญชีรายรับ-รายจ่าย & หารต้นทุนล็อต',
      'บัญชีเจ้าของร้าน 1 บัญชี',
    ],
  },
  {
    id: 'pro',
    name: 'Pro (แนะนำ)',
    priceMonthly: 1290,
    priceYearly: 12900,
    storageQuotaMb: 25600,
    storageLabel: '25 GB',
    packingRetentionDays: 60,
    tagline: 'ครบเครื่องสำหรับร้านไลฟ์สดและร้านที่มีทีมงานแพ็คของ',
    badge: 'ยอดนิยม',
    features: [
      'พื้นที่เก็บรูป & คลิปแพ็กของ 25 GB',
      'ลบคลิปแพ็กของเก่าอัตโนมัติ (ตั้งค่าได้ 30 / 60 / 90 วัน)',
      'สินค้าและบิลขายไม่จำกัดจำนวน',
      'พิมพ์ป้าย QR ตรงเข้า NIIMBOT B2 Pro (Bluetooth/USB)',
      'บันทึกวิดีโอแพ็กของ + จัดชุดขาย/ค่า Ads',
      'เพิ่มทีมงาน Admin / Packer แยกสิทธิ์ซ่อนราคาทุน',
      'Export CSV สต็อก & รายจ่ายลง Google Sheets',
    ],
  },
];

export function getPlanStorageQuota(plan?: ShopPlan | null): {
  quotaMb: number;
  label: string;
  defaultRetentionDays: number;
} {
  const found = SAAS_PLANS.find((p) => p.id === plan) || SAAS_PLANS[0];
  return {
    quotaMb: found.storageQuotaMb,
    label: found.storageLabel,
    defaultRetentionDays: found.packingRetentionDays,
  };
}

export interface ShopPlanStatus {
  plan: ShopPlan;
  planLabel: string;
  isExpired: boolean;
  daysLeft: number | null;
  canWrite: boolean;
}

export function getShopPlanStatus(shop: Shop | null): ShopPlanStatus {
  if (!shop) {
    return {
      plan: 'trial',
      planLabel: 'Trial',
      isExpired: false,
      daysLeft: null,
      canWrite: true,
    };
  }

  const now = Date.now();

  if (shop.plan !== 'trial') {
    const subEnd = shop.subscription_ends_at ? Date.parse(shop.subscription_ends_at) : null;
    if (subEnd && !Number.isNaN(subEnd)) {
      const daysLeft = Math.ceil((subEnd - now) / (1000 * 60 * 60 * 24));
      const isExpired = daysLeft <= 0 || !shop.is_active;
      return {
        plan: shop.plan,
        planLabel: shop.plan.toUpperCase(),
        isExpired,
        daysLeft: Math.max(0, daysLeft),
        canWrite: !isExpired,
      };
    }
    return {
      plan: shop.plan,
      planLabel: shop.plan.toUpperCase(),
      isExpired: !shop.is_active,
      daysLeft: null,
      canWrite: shop.is_active,
    };
  }

  const trialEnd = shop.trial_ends_at ? Date.parse(shop.trial_ends_at) : null;
  if (!trialEnd || Number.isNaN(trialEnd)) {
    return {
      plan: 'trial',
      planLabel: 'TRIAL',
      isExpired: !shop.is_active,
      daysLeft: 14,
      canWrite: shop.is_active,
    };
  }

  const daysLeft = Math.ceil((trialEnd - now) / (1000 * 60 * 60 * 24));
  const isExpired = daysLeft <= 0 || !shop.is_active;
  return {
    plan: 'trial',
    planLabel: 'TRIAL',
    isExpired,
    daysLeft: Math.max(0, daysLeft),
    canWrite: !isExpired,
  };
}
