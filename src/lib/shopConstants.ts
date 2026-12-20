import type { ShopPreferences } from '@/types';

export const DEFAULT_SHOP_ID = '00000000-0000-4000-8000-000000000001';
export const DEFAULT_SHOP_NAME = 'Vivida Crystal';
export const DEFAULT_SHOP_SLUG = 'vivida-crystal';
export const DEFAULT_OWNER_EMAIL = (
  process.env.DEFAULT_SHOP_OWNER_EMAIL || 'vividacrystal@gmail.com'
)
  .trim()
  .toLowerCase();

export const SUPER_ADMIN_EMAILS = (
  process.env.SUPER_ADMIN_EMAILS || 'erpdatano.01@gmail.com'
)
  .split(',')
  .map((e) => e.trim().toLowerCase())
  .filter(Boolean);

export function isSuperAdminEmail(email?: string | null): boolean {
  if (!email) return false;
  return SUPER_ADMIN_EMAILS.includes(email.trim().toLowerCase());
}

export const DEFAULT_SHOP_PREFERENCES: ShopPreferences = {
  senderPhone: '08x-xxx-xxxx',
  senderAddress: '',
  receiptFooter: 'ขอบคุณที่อุดหนุนครับ/ค่ะ • ยินดีให้บริการ',
  bankName: '',
  bankAccountNumber: '',
  bankAccountName: '',
  promptpayId: '',
  defaultChannel: 'FACEBOOK_LIVE',
  defaultShippingFee: 50,
  freeShippingThreshold: 1500,
  defaultLabelFormat: '100x150',
  defaultQrMode: 'order_no',
  markupPresets: [2, 2.5, 3],
  defaultPackagingCost: 25,
  defaultLowStockThreshold: 5,
  packingVideoRetentionDays: 60,
};
