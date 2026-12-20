// ====================================================================
// EXACT DATABASE SCHEMA TYPES (Supabase tables: shops, shop_members, shop_settings, expenses, stock_lots, products, stock_movements)
// ====================================================================

export type ShopRole = 'owner' | 'admin' | 'packer';
export type ShopPlan = 'trial' | 'starter' | 'pro' | 'enterprise';

export interface Shop {
  id: string;
  name: string;
  slug: string;
  logo_url?: string | null;
  plan: ShopPlan;
  trial_ends_at?: string | null;
  subscription_ends_at?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at?: string;
}

export interface ShopMember {
  id: string;
  shop_id: string;
  user_id: string;
  role: ShopRole;
  invited_email?: string | null;
  created_at: string;
}

export interface ShopPreferences {
  senderPhone: string;
  senderAddress: string;
  receiptFooter: string;
  bankName: string;
  bankAccountNumber: string;
  bankAccountName: string;
  promptpayId: string;
  defaultChannel: string;
  defaultShippingFee: number;
  freeShippingThreshold: number;
  defaultLabelFormat: '100x150' | '50x50' | '50x30';
  defaultQrMode: 'order_no' | 'packing_url';
  markupPresets: number[];
  defaultPackagingCost: number;
  defaultLowStockThreshold: number;
  packingVideoRetentionDays?: number;
}

export interface ShopSettingsRecord {
  shop_id: string;
  shapes: unknown[];
  stones: unknown[];
  hide_cost: boolean;
  low_stock_rules: Record<string, number>;
  barcode_printed: Record<string, unknown>;
  campaigns: unknown[];
  preferences?: Partial<ShopPreferences>;
  updated_at: string;
}

export type ExpenseCategory =
  | 'STOCK_LOT'
  | 'PACKAGING'
  | 'SHIPPING'
  | 'BOOTH_MARKETING'
  | 'FREEBIE_GIFT'
  | 'OTHER';

export interface Expense {
  id: string;
  expense_date: string;
  category: ExpenseCategory;
  title: string;
  vendor_name?: string | null;
  total_amount: number;
  payment_method?: string | null;
  r2_receipt_url?: string | null;
  drive_doc_url?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface StockLot {
  id: string;
  lot_code: string; // e.g. LOT-202611-01
  expense_id?: string | null;
  total_cost: number;
  total_weight_grams?: number | null;
  item_count?: number | null;
  drive_lot_folder_url?: string | null;
  notes?: string | null;
  created_at: string;
}

export type ItemType = 'UNIQUE' | 'BULK';

export type ProductStatus =
  | 'IN_TRANSIT'
  | 'PREP'
  | 'AVAILABLE'
  | 'RESERVED'
  | 'SOLD';

export interface Product {
  id: string;
  sku: string; // e.g. CRYS-AME-001
  lot_id?: string | null;
  name: string;
  stone_type: string;
  item_type: ItemType;
  is_freebie?: boolean;
  weight_grams?: number | null;
  dimensions?: string | null;
  grade_origin?: string | null;
  cost_price: number;
  selling_price: number;
  min_price?: number | null;
  qty_on_hand: number;
  status: ProductStatus;
  r2_thumbnail_url?: string | null;
  r2_gallery_urls?: string[] | null; // jsonb
  drive_media_folder_url?: string | null;
  drive_video_url?: string | null;
  storage_location?: string | null;
  campaign_tag?: string | null;
  created_at: string;
  updated_at?: string;
}

export type CampaignColor = 'purple' | 'pink' | 'blue' | 'emerald' | 'amber' | 'rose';

export interface AdCampaign {
  id: string; // e.g. 'ADS-01'
  name: string; // e.g. 'ชุดที่ 1 (ตั้งราคาแล้ว)'
  color: CampaignColor;
  ads_budget: number; // งบยิง Ads ที่ตั้งไว้สำหรับชุดนี้ (บาท)
  target_ads_pct: number; // % ค่า Ads ที่เผื่อไว้ในราคาขาย (default 20)
  packaging_cost_per_item: number; // ค่าแพ็ก/ของแถมต่อชิ้น (default 25)
  notes?: string;
  created_at: string;
}

export const CAMPAIGN_COLORS_CONFIG: Record<
  CampaignColor,
  { label: string; badgeClass: string; dotClass: string }
> = {
  purple: {
    label: 'ม่วง (Purple)',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
    dotClass: 'bg-purple-500',
  },
  pink: {
    label: 'ชมพู (Pink)',
    badgeClass: 'bg-pink-100 text-pink-800 border-pink-200',
    dotClass: 'bg-pink-500',
  },
  blue: {
    label: 'ฟ้า (Blue)',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
    dotClass: 'bg-blue-500',
  },
  emerald: {
    label: 'เขียว (Emerald)',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    dotClass: 'bg-emerald-500',
  },
  amber: {
    label: 'ส้มทอง (Amber)',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
    dotClass: 'bg-amber-500',
  },
  rose: {
    label: 'แดงกุหลาบ (Rose)',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-200',
    dotClass: 'bg-rose-500',
  },
};

export type MovementReason =
  | 'INITIAL_STOCK'
  | 'SOLD'
  | 'DAMAGED'
  | 'CRAFT_USE';

export interface StockMovement {
  id: string;
  product_id: string;
  change_qty: number;
  reason: MovementReason;
  note?: string | null;
  created_at: string;
}

// ====================================================================
// SALES ORDERS & INVOICES (FlowAccount-style Billing & Accounting)
// ====================================================================

export type OrderStatus =
  | 'PENDING'
  | 'OPEN_BOX'
  | 'PAID'
  | 'WAITING_PAYMENT'
  | 'SHIPPED'
  | 'CANCELLED';

export type SalesChannel =
  | 'WALK_IN'
  | 'FACEBOOK'
  | 'INSTAGRAM'
  | 'TIKTOK'
  | 'LINE'
  | 'SHOPEE'
  | 'OTHER';

export interface OrderItem {
  product_id: string;
  sku: string;
  name: string;
  stone_type: string;
  unit_price: number;
  cost_price: number;
  qty: number;
  is_freebie?: boolean;
  weight_grams?: number | null;
  r2_thumbnail_url?: string | null;
}

export interface PackedItemLogEntry {
  sku: string;
  name?: string;
  verified_at_second: number;
}

export interface OrderPaymentLog {
  date: string;
  amount: number;
  method: string;
  slip_url?: string | null;
  note?: string | null;
}

export interface Order {
  id: string;
  order_no: string; // e.g. INV-202611-001
  order_date: string;
  customer_name: string;
  customer_phone?: string | null;
  customer_address?: string | null;
  channel: SalesChannel;
  items: OrderItem[];
  subtotal: number;
  discount: number;
  shipping_fee: number;
  shipping_cost?: number | null;
  total_amount: number;
  total_cost: number;
  profit: number;
  payment_method: string;
  slip_url?: string | null;
  packing_video_url?: string | null;
  packed_at?: string | null;
  packed_items_log?: PackedItemLogEntry[] | null;
  tracking_no?: string | null;
  notes?: string | null;
  status: OrderStatus;
  is_open_box?: boolean;
  free_shipping_threshold?: number | null;
  payment_logs?: OrderPaymentLog[];
  created_at: string;
}

export interface PackingLog {
  id: string;
  order_id?: string | null;
  order_no?: string | null;
  sku?: string | null;
  product_name?: string | null;
  customer_name?: string | null;
  customer_ig?: string | null;
  video_url: string;
  duration_seconds: number;
  packed_at: string;
  packed_items_log?: PackedItemLogEntry[] | null;
  tracking_no?: string | null;
  notes?: string | null;
}

export const SALES_CHANNELS_CONFIG: Record<
  SalesChannel,
  { label: string; badgeClass: string }
> = {
  WALK_IN: { label: 'หน้าร้าน (Walk-in)', badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  FACEBOOK: { label: 'Facebook Live/Chat', badgeClass: 'bg-blue-50 text-blue-700 border-blue-200' },
  INSTAGRAM: { label: 'Instagram (IG Direct)', badgeClass: 'bg-pink-50 text-pink-700 border-pink-200' },
  TIKTOK: { label: 'TikTok Shop/Live', badgeClass: 'bg-slate-900 text-white border-slate-700' },
  LINE: { label: 'LINE Official/MyShop', badgeClass: 'bg-green-50 text-green-700 border-green-200' },
  SHOPEE: { label: 'Shopee/Lazada', badgeClass: 'bg-orange-50 text-orange-700 border-orange-200' },
  OTHER: { label: 'ช่องทางอื่นๆ', badgeClass: 'bg-gray-50 text-gray-700 border-gray-200' },
};

export const ORDER_STATUS_CONFIG: Record<
  OrderStatus,
  { label: string; badgeClass: string }
> = {
  PENDING: { label: 'รอดำเนินการ (Pending)', badgeClass: 'bg-purple-100 text-purple-800 border-purple-300' },
  OPEN_BOX: { label: 'เปิดกล่องสะสม (Open Box)', badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-300' },
  PAID: { label: 'ชำระเงินแล้ว (Paid)', badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-300' },
  WAITING_PAYMENT: { label: 'รอชำระเงิน (Unpaid)', badgeClass: 'bg-amber-100 text-amber-800 border-amber-300' },
  SHIPPED: { label: 'จัดส่งแล้ว (Shipped)', badgeClass: 'bg-blue-100 text-blue-800 border-blue-300' },
  CANCELLED: { label: 'ยกเลิก (Cancelled)', badgeClass: 'bg-slate-100 text-slate-600 border-slate-300' },
};

// Master metadata helpers
export const STONE_SHAPES = [
  { id: 'Cabochon', code: 'CAB', label: 'Cabochon (หลังเบี้ย / All Shape)', desc: 'หินเจียหลังเบี้ยทุกทรง และเศษเจีย' },
  { id: 'Carved', code: 'CRV', label: 'Carved (หินแกะสลัก)', desc: 'งานแกะสลักรูปทรงต่างๆ' },
  { id: 'Faceted', code: 'FAC', label: 'Faceted (เจียเหลี่ยมเพชรพลอย)', desc: 'หินเจียแบบหน้าตัด เครื่องประดับ เพชรพลอย' },
  { id: 'Palm', code: 'PLM', label: 'Palm / Polished (เจียทรงมน/รี/หัวใจ)', desc: 'หินเจียทรงกลมแบน รี หัวใจ มนๆ ทุกแบบ' },
  { id: 'Raw', code: 'RAW', label: 'Raw / Specimen (หินดิบ)', desc: 'หินดิบ ผลึกธรรมชาติ ก้อนแร่สะสม' },
  { id: 'Sphere', code: 'SPH', label: 'Sphere (ทรงกลม)', desc: 'หินเจียทรงกลม ลูกแก้ว' },
  { id: 'Tower', code: 'TOW', label: 'Tower (แท่ง/เสา)', desc: 'หินทรงแท่งปลายแหลม ตั้งโต๊ะ' },
  { id: 'Tumbled', code: 'TUM', label: 'Tumbled (หินก้อนขัดเงา)', desc: 'หินก้อนกลิ้งขัดมัน พกพา' },
] as const;

export const STONE_TYPES = [
  { id: 'Amazonite', code: 'AMA', label: 'Amazonite (แอมะซอไนต์)' },
  { id: 'Amethyst', code: 'AME', label: 'Amethyst (อเมทิสต์)' },
  { id: 'Aquamarine', code: 'AQU', label: 'Aquamarine (อความารีน)' },
  { id: 'Azurite', code: 'AZU', label: 'Azurite (อะซูไรต์)' },
  { id: 'Black Tourmaline', code: 'TOU', label: 'Black Tourmaline (ทัวร์มาลีนดำ)' },
  { id: 'Bloodstone', code: 'BLO', label: 'Bloodstone (บลัดสโตน)' },
  { id: 'Blue Lace Agate', code: 'BLA', label: 'Blue Lace Agate (บลูเลซอาเกต)' },
  { id: 'Chinese Writing Stone', code: 'CWS', label: 'Chinese Writing Stone (หินอักษรจีน)' },
  { id: 'Citrine', code: 'CIT', label: 'Citrine (ซิทริน)' },
  { id: 'Clear Quartz', code: 'QUA', label: 'Clear Quartz (เขี้ยวหนุมาน/ควอตซ์ใส)' },
  { id: 'Crazy Lace Agate', code: 'CLA', label: 'Crazy Lace Agate (เครซี่เลซอาเกต)' },
  { id: 'Fluorite', code: 'FLU', label: 'Fluorite (ฟลูออไรต์)' },
  { id: 'Green Tourmaline', code: 'GRT', label: 'Green Tourmaline (ทัวร์มาลีนเขียว)' },
  { id: 'Green Zebra Jasper', code: 'GZJ', label: 'Green Zebra Jasper (แจสเปอร์ลายม้าลายเขียว)' },
  { id: 'Jasper', code: 'JAS', label: 'Jasper (แจสเปอร์)' },
  { id: 'Labradorite', code: 'LAB', label: 'Labradorite (ลาบราดอไรต์)' },
  { id: 'Lapis Lazuli', code: 'LAP', label: 'Lapis Lazuli (ลาพิส ลาซูลี)' },
  { id: 'Malachite', code: 'MAL', label: 'Malachite (มาลาไคต์)' },
  { id: 'Moldavite', code: 'MOL', label: 'Moldavite (โมลดาไวต์/สะเก็ดดาวเขียว)' },
  { id: 'Moonstone', code: 'MOO', label: 'Moonstone (มูนสโตน)' },
  { id: 'Ocean Jasper', code: 'OCJ', label: 'Ocean Jasper (โอเชียนแจสเปอร์)' },
  { id: 'Picture Jasper', code: 'PIJ', label: 'Picture Jasper (พิคเจอร์แจสเปอร์)' },
  { id: 'Pyrite', code: 'PYR', label: 'Pyrite (ไพไรต์/แร่ดูดทรัพย์)' },
  { id: 'Red Jasper', code: 'REJ', label: 'Red Jasper (เรดแจสเปอร์)' },
  { id: 'Rose Quartz', code: 'ROQ', label: 'Rose Quartz (โรสควอตซ์)' },
  { id: 'Rutilated Quartz', code: 'RUT', label: 'Rutilated Quartz (ไหมทอง/ไหม 5 สี)' },
  { id: 'Selenite', code: 'SEL', label: 'Selenite (เซเลไนต์)' },
  { id: 'Smoky Quartz', code: 'SMQ', label: 'Smoky Quartz (สโมกกี้ควอตซ์)' },
  { id: 'Snowflake Obsidian', code: 'SNO', label: 'Snowflake Obsidian (สโนว์เฟล็กออบซิเดียน)' },
  { id: 'Other', code: 'CRY', label: 'แร่/หินชนิดอื่นๆ (Other Mineral)' },
] as const;

export const EXPENSE_CATEGORIES_CONFIG: Record<
  ExpenseCategory,
  { label: string; color: string; badgeClass: string }
> = {
  STOCK_LOT: {
    label: 'ซื้อหินเข้าร้าน (Stock Lot)',
    color: '#8b5cf6',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  PACKAGING: {
    label: 'กล่องพัสดุ / บับเบิ้ล (Packaging)',
    color: '#f59e0b',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200',
  },
  SHIPPING: {
    label: 'ค่าขนส่ง / ค่าส่งของ (Shipping)',
    color: '#3b82f6',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  BOOTH_MARKETING: {
    label: 'ออกบูธ / ยิงแอดการตลาด (Marketing)',
    color: '#ec4899',
    badgeClass: 'bg-pink-100 text-pink-800 border-pink-200',
  },
  FREEBIE_GIFT: {
    label: 'ของแถม / ของสมนาคุณ',
    color: '#10b981',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
  OTHER: {
    label: 'ค่าใช้จ่ายอื่นๆ (Other)',
    color: '#6b7280',
    badgeClass: 'bg-gray-100 text-gray-800 border-gray-200',
  },
};

export const STATUS_CONFIG: Record<
  ProductStatus,
  { label: string; badgeClass: string }
> = {
  IN_TRANSIT: {
    label: 'กำลังขนส่ง (In Transit)',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  PREP: {
    label: 'กำลังเตรียมของ/ถ่ายรูป (Prep)',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  AVAILABLE: {
    label: 'พร้อมขาย (Available)',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-300 font-bold',
  },
  RESERVED: {
    label: 'ติดจอง (Reserved)',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  SOLD: {
    label: 'ขายแล้ว (Sold Out)',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-300',
  },
};
