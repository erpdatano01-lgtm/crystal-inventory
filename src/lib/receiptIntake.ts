import { z } from 'zod';
import type { ExpenseCategory, Product } from '@/types';
import type { WarehouseCategory } from '@/lib/inventoryService';

export type IntakeItemMode = 'CREATE' | 'RESTOCK' | 'EXPENSE_ONLY';
export type RestockCostStrategy = 'WEIGHTED_AVG' | 'LATEST_COST' | 'KEEP_OLD';

export interface WarehousePreset {
  warehouse: WarehouseCategory;
  label: string;
  shortLabel: string;
  route: string;
  defaultExpenseCategory: ExpenseCategory;
  defaultSkuPrefix: string;
  subCategories: { label: string; skuPrefix: string }[];
}

export const WAREHOUSE_PRESETS: WarehousePreset[] = [
  {
    warehouse: 'PACKAGING',
    label: 'คลังแพ็คเกจจิ้ง (/packaging)',
    shortLabel: 'แพ็คเกจจิ้ง',
    route: '/packaging',
    defaultExpenseCategory: 'PACKAGING',
    defaultSkuPrefix: 'PKG-BOX-',
    subCategories: [
      { label: 'กล่องพัสดุ', skuPrefix: 'PKG-BOX-' },
      { label: 'ถุงซิปล็อค', skuPrefix: 'PKG-ZIP-' },
      { label: 'ถุงซีล & ถุงฝากาว', skuPrefix: 'PKG-BAG-' },
      { label: 'การ์ดขอบคุณ', skuPrefix: 'PKG-CARD-' },
    ],
  },
  {
    warehouse: 'GIFT_NON_STONE',
    label: 'คลังของแถม (/freebies)',
    shortLabel: 'ของแถม',
    route: '/freebies',
    defaultExpenseCategory: 'FREEBIE_GIFT',
    defaultSkuPrefix: 'GIFT-GIFT-',
    subCategories: [
      { label: 'โมเดล & ฟิกเกอร์', skuPrefix: 'GIFT-CAT-' },
      { label: 'แม่เหล็กติดตู้เย็น', skuPrefix: 'GIFT-MAG-' },
      { label: 'ของตกแต่งเทศกาล', skuPrefix: 'GIFT-SANTA-' },
      { label: 'Accessory', skuPrefix: 'GIFT-GIFT-' },
    ],
  },
  {
    warehouse: 'STAND',
    label: 'คลังขาตั้ง & ฐานวาง (/stands)',
    shortLabel: 'ขาตั้ง/ฐานวาง',
    route: '/stands',
    defaultExpenseCategory: 'OTHER',
    defaultSkuPrefix: 'STN-',
    subCategories: [
      { label: 'ขาตั้งอะคริลิค', skuPrefix: 'STN-ACR-' },
      { label: 'ฐานแก้วลูกแก้ว', skuPrefix: 'STN-GLS-' },
      { label: 'ฐานอะคริลิคลูกแก้ว', skuPrefix: 'STN-SPH-' },
      { label: 'แท่นวางมินิมอล', skuPrefix: 'STN-MIN-' },
      { label: 'พร็อพแท่นวาง', skuPrefix: 'STN-PRP-' },
      { label: 'ขาตั้งคริสตัล Love Chip', skuPrefix: 'STN-LVC-' },
      { label: 'ฐานหินอ่อน & หินแกรนิต', skuPrefix: 'STN-MRB-' },
      { label: 'แท่นอะคริลิคก้อน', skuPrefix: 'STN-BLK-' },
    ],
  },
  {
    warehouse: 'STONE_FREEBIE',
    label: 'คลังหินของแถม (/stone-freebies)',
    shortLabel: 'หินของแถม',
    route: '/stone-freebies',
    defaultExpenseCategory: 'FREEBIE_GIFT',
    defaultSkuPrefix: 'GIFT-STN-',
    subCategories: [
      { label: 'หินกลิ้ง', skuPrefix: 'GIFT-STN-' },
      { label: 'หินดิบ', skuPrefix: 'GIFT-RAW-' },
      { label: 'คริสตัลของแถม', skuPrefix: 'GIFT-CRY-' },
    ],
  },
  {
    warehouse: 'STONE_SALE',
    label: 'คลังหินขายแบบนับชิ้น (/products)',
    shortLabel: 'หินขาย (Bulk)',
    route: '/products',
    defaultExpenseCategory: 'STOCK_LOT',
    defaultSkuPrefix: 'BULK-',
    subCategories: [
      { label: 'Amethyst', skuPrefix: 'BULK-AME-' },
      { label: 'Quartz', skuPrefix: 'BULK-QTZ-' },
      { label: 'Citrine', skuPrefix: 'BULK-CIT-' },
      { label: 'Rose Quartz', skuPrefix: 'BULK-RSQ-' },
      { label: 'Fluorite', skuPrefix: 'BULK-FLU-' },
      { label: 'หินอื่นๆ', skuPrefix: 'BULK-STN-' },
    ],
  },
];

export function getWarehousePreset(warehouse: WarehouseCategory): WarehousePreset {
  return (
    WAREHOUSE_PRESETS.find((w) => w.warehouse === warehouse) || WAREHOUSE_PRESETS[0]
  );
}

// ====================================================================
// Strict Zod Schemas (Pattern from sarmakska/receipt-scanner & Digitizer)
// ====================================================================

export const ExpenseCategorySchema = z.enum([
  'STOCK_LOT',
  'PACKAGING',
  'SHIPPING',
  'BOOTH_MARKETING',
  'FREEBIE_GIFT',
  'OTHER',
]);

export const WarehouseCategorySchema = z.enum([
  'PACKAGING',
  'GIFT_NON_STONE',
  'STAND',
  'STONE_FREEBIE',
  'STONE_SALE',
]);

export const ParsedReceiptItemSchema = z.object({
  name: z.string().trim().min(1).max(200),
  pack_qty: z.number().int().min(1).max(100000).default(1),
  pieces_per_pack: z.number().int().min(1).max(100000).default(1),
  line_subtotal: z.number().min(0).max(10_000_000).default(0),
  suggested_warehouse: WarehouseCategorySchema.default('PACKAGING'),
  suggested_category: z.string().trim().max(80).optional(),
  confidence: z.number().min(0).max(1).optional(),
});

export const ParsedReceiptSchema = z.object({
  vendor_name: z.string().trim().max(150).nullable().optional(),
  expense_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable()
    .optional(),
  title: z.string().trim().max(200).nullable().optional(),
  expense_category: ExpenseCategorySchema.optional(),
  subtotal_amount: z.number().min(0).nullable().optional(),
  shipping_fee: z.number().min(0).nullable().optional(),
  discount_amount: z.number().min(0).nullable().optional(),
  total_amount: z.number().min(0).nullable().optional(),
  payment_method: z.string().trim().max(100).nullable().optional(),
  notes: z.string().trim().max(500).nullable().optional(),
  items: z.array(ParsedReceiptItemSchema).default([]),
});

export type ParsedReceiptResult = z.infer<typeof ParsedReceiptSchema>;

export const IntakeLineItemSchema = z
  .object({
    mode: z.enum(['CREATE', 'RESTOCK', 'EXPENSE_ONLY']),
    existing_product_id: z.string().trim().min(1).nullable().optional(),
    sku: z.string().trim().max(64).optional().default(''),
    name: z.string().trim().min(1, 'กรุณาระบุชื่อสินค้า').max(200),
    warehouse: WarehouseCategorySchema.default('PACKAGING'),
    stone_type: z.string().trim().min(1).max(80).default('กล่องพัสดุ'),
    pack_qty: z.number().int().min(1).max(100000),
    pieces_per_pack: z.number().int().min(1).max(100000),
    line_subtotal: z.number().min(0).max(10_000_000),
    net_unit_cost: z.number().min(0).max(10_000_000),
    selling_price: z.number().min(0).max(10_000_000).optional().default(0),
    restock_cost_strategy: z
      .enum(['WEIGHTED_AVG', 'LATEST_COST', 'KEEP_OLD'])
      .optional()
      .default('WEIGHTED_AVG'),
    storage_location: z.string().trim().max(100).nullable().optional(),
    r2_thumbnail_url: z.string().trim().max(2000).nullable().optional(),
    grade_origin: z.string().trim().max(200).nullable().optional(),
  })
  .superRefine((item, ctx) => {
    if (item.mode === 'CREATE' && !item.sku.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'กรุณาระบุรหัส SKU สำหรับสินค้าใหม่',
        path: ['sku'],
      });
    }
    if (item.mode === 'RESTOCK' && !item.existing_product_id) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'กรุณาเลือก SKU เดิมที่ต้องการเติมสต็อก',
        path: ['existing_product_id'],
      });
    }
  });

export const ReceiptIntakeRequestSchema = z.object({
  expense: z.object({
    expense_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)'),
    category: ExpenseCategorySchema,
    title: z.string().trim().min(1, 'กรุณาระบุชื่อบิล/รายการค่าใช้จ่าย').max(220),
    vendor_name: z.string().trim().max(150).nullable().optional(),
    total_amount: z.number().positive('ยอดเงินสุทธิต้องมากกว่า 0').max(100_000_000),
    payment_method: z.string().trim().max(100).nullable().optional(),
    receipt_urls: z.array(z.string().trim().min(1).max(2000)).max(10).default([]),
    drive_doc_url: z.string().trim().max(2000).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  }),
  createLot: z
    .object({
      lot_code: z.string().trim().min(1).max(60),
      total_weight_grams: z.number().min(0).optional(),
      notes: z.string().trim().max(500).optional(),
    })
    .nullable()
    .optional(),
  items: z.array(IntakeLineItemSchema).max(100).default([]),
});

export type ReceiptIntakePayload = z.infer<typeof ReceiptIntakeRequestSchema>;
export type IntakeLineItemPayload = z.infer<typeof IntakeLineItemSchema>;

// ====================================================================
// Grocy Pack-to-Piece & Shopee Net Cost Proration Math
// ====================================================================

export function round2(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export interface ProrationInputRow {
  id: string;
  pack_qty: number;
  pieces_per_pack: number;
  line_subtotal: number;
  manual_unit_cost?: number | null;
}

export interface ProratedRowResult {
  id: string;
  total_pieces: number;
  weight_ratio: number;
  net_line_total: number;
  net_unit_cost: number;
}

export type CostAllocationMode = 'PROPORTIONAL' | 'EQUAL' | 'MANUAL';

/**
 * Distributes the actual net paid bill amount (after Shopee discounts, coins,
 * vouchers, and shipping) across line items:
 * - PROPORTIONAL: weighted by each row's gross line_subtotal
 * - EQUAL: divided equally by total piece count across all rows
 * - MANUAL: uses each row's manual_unit_cost
 */
export function calculateProratedCosts(
  rows: ProrationInputRow[],
  netBillTotal: number,
  allocationMode: CostAllocationMode | boolean
): ProratedRowResult[] {
  const mode: CostAllocationMode =
    typeof allocationMode === 'boolean'
      ? allocationMode
        ? 'PROPORTIONAL'
        : 'MANUAL'
      : allocationMode;

  const safeNetTotal = Math.max(0, Number(netBillTotal) || 0);
  const grossSum = rows.reduce((s, r) => s + Math.max(0, Number(r.line_subtotal) || 0), 0);
  const totalPiecesAll = rows.reduce(
    (s, r) => s + Math.max(1, (Number(r.pack_qty) || 1) * (Number(r.pieces_per_pack) || 1)),
    0
  );

  return rows.map((row) => {
    const totalPieces = Math.max(
      1,
      Math.round((Number(row.pack_qty) || 1) * (Number(row.pieces_per_pack) || 1))
    );
    const lineGross = Math.max(0, Number(row.line_subtotal) || 0);

    if (mode === 'MANUAL' && row.manual_unit_cost != null && Number.isFinite(row.manual_unit_cost)) {
      const unit = Math.max(0, round2(row.manual_unit_cost));
      return {
        id: row.id,
        total_pieces: totalPieces,
        weight_ratio: safeNetTotal > 0 ? (unit * totalPieces) / safeNetTotal : 0,
        net_line_total: round2(unit * totalPieces),
        net_unit_cost: unit,
      };
    }

    if (mode === 'EQUAL') {
      const weight = totalPiecesAll > 0 ? totalPieces / totalPiecesAll : 0;
      const equalUnitCost = totalPiecesAll > 0 ? round2(safeNetTotal / totalPiecesAll) : 0;
      const netLineTotal = round2(equalUnitCost * totalPieces);
      return {
        id: row.id,
        total_pieces: totalPieces,
        weight_ratio: weight,
        net_line_total: netLineTotal,
        net_unit_cost: equalUnitCost,
      };
    }

    let weight = 0;
    if (grossSum > 0) {
      weight = lineGross / grossSum;
    } else if (totalPiecesAll > 0) {
      weight = totalPieces / totalPiecesAll;
    }

    const netLineTotal = round2(safeNetTotal * weight);
    const rawUnitCost = totalPieces > 0 ? netLineTotal / totalPieces : 0;
    const netUnitCost = round2(rawUnitCost);

    return {
      id: row.id,
      total_pieces: totalPieces,
      weight_ratio: weight,
      net_line_total: netLineTotal,
      net_unit_cost: netUnitCost,
    };
  });
}

/**
 * Weighted average unit cost calculation when restocking an existing SKU.
 */
export function calculateRestockUnitCost(
  currentQty: number,
  currentUnitCost: number,
  addedQty: number,
  addedUnitCost: number,
  strategy: RestockCostStrategy
): number {
  const safeOldQty = Math.max(0, Number(currentQty) || 0);
  const safeOldCost = Math.max(0, Number(currentUnitCost) || 0);
  const safeAddQty = Math.max(0, Number(addedQty) || 0);
  const safeAddCost = Math.max(0, Number(addedUnitCost) || 0);

  if (strategy === 'KEEP_OLD') return round2(safeOldCost);
  if (strategy === 'LATEST_COST' || safeOldQty === 0) return round2(safeAddCost);
  const totalQty = safeOldQty + safeAddQty;
  if (totalQty <= 0) return round2(safeAddCost);
  return round2((safeOldQty * safeOldCost + safeAddQty * safeAddCost) / totalQty);
}

// ====================================================================
// Non-Colliding SKU Generator
// ====================================================================

export function suggestNextSku(
  prefix: string,
  existingProducts: Pick<Product, 'sku'>[],
  pendingSkus: string[] = []
): string {
  const cleanPrefix = prefix.toUpperCase().endsWith('-')
    ? prefix.toUpperCase()
    : `${prefix.toUpperCase()}-`;

  const allSkus = [
    ...existingProducts.map((p) => (p.sku || '').toUpperCase()),
    ...pendingSkus.map((s) => (s || '').toUpperCase()),
  ];

  let maxNum = 0;
  for (const sku of allSkus) {
    if (sku.startsWith(cleanPrefix)) {
      const suffix = sku.slice(cleanPrefix.length);
      if (/^\d+$/.test(suffix)) {
        const n = parseInt(suffix, 10);
        if (n > maxNum) maxNum = n;
      }
    }
  }

  return `${cleanPrefix}${String(maxNum + 1).padStart(3, '0')}`;
}

// ====================================================================
// Smart Keyword Classifier for Thai/Shopee Items
// ====================================================================

export function inferWarehouseAndCategory(text: string): {
  warehouse: WarehouseCategory;
  stone_type: string;
  skuPrefix: string;
} {
  const lower = text.toLowerCase();

  if (/(กล่อง|box|พัสดุ|หูช้าง|ไดคัท|ลัง)/.test(lower)) {
    return { warehouse: 'PACKAGING', stone_type: 'กล่องพัสดุ', skuPrefix: 'PKG-BOX-' };
  }
  if (/(ซิปล็อค|ซิปล็อก|zip|ซิปใส)/.test(lower)) {
    return { warehouse: 'PACKAGING', stone_type: 'ถุงซิปล็อค', skuPrefix: 'PKG-ZIP-' };
  }
  if (/(ถุงซีล|ถุงฝากาว|ถุงแก้ว|บับเบิ้ล|bubble|เทป|กันกระแทก)/.test(lower)) {
    return { warehouse: 'PACKAGING', stone_type: 'ถุงซีล & ถุงฝากาว', skuPrefix: 'PKG-BAG-' };
  }
  if (/(การ์ด|thank you|ขอบคุณ|สติ๊กเกอร์|sticker|นามบัตร)/.test(lower)) {
    return { warehouse: 'PACKAGING', stone_type: 'การ์ดขอบคุณ', skuPrefix: 'PKG-CARD-' };
  }
  if (/(ขาตั้ง|ฐานวาง|ฐานลูกแก้ว|แท่นวาง|อะคริลิ[คก]|stand|display|หินอ่อน)/.test(lower)) {
    if (/ลูกแก้ว|sphere|ทรงกลม/.test(lower)) {
      return { warehouse: 'STAND', stone_type: 'ฐานอะคริลิคลูกแก้ว', skuPrefix: 'STN-SPH-' };
    }
    if (/หินอ่อน|แกรนิต/.test(lower)) {
      return { warehouse: 'STAND', stone_type: 'ฐานหินอ่อน & หินแกรนิต', skuPrefix: 'STN-MRB-' };
    }
    if (/ก้อน|บล็อก|block/.test(lower)) {
      return { warehouse: 'STAND', stone_type: 'แท่นอะคริลิคก้อน', skuPrefix: 'STN-BLK-' };
    }
    return { warehouse: 'STAND', stone_type: 'ขาตั้งอะคริลิค', skuPrefix: 'STN-ACR-' };
  }
  if (/(แม่เหล็ก|magnet|ติดตู้เย็น)/.test(lower)) {
    return { warehouse: 'GIFT_NON_STONE', stone_type: 'แม่เหล็กติดตู้เย็น', skuPrefix: 'GIFT-MAG-' };
  }
  if (/(โมเดล|ฟิกเกอร์|แมว|ตุ๊กตา|เรซิ่น|diy|neko|ของแถม|คริสต์มาส|ซานต้า)/.test(lower)) {
    return { warehouse: 'GIFT_NON_STONE', stone_type: 'โมเดล & ฟิกเกอร์', skuPrefix: 'GIFT-CAT-' };
  }
  if (/(หินกลิ้ง|tumble|หินดิบ|อเมทิสต์|ควอตซ์|ซิทริน|ฟลูออไรต์|คริสตัล)/.test(lower)) {
    return { warehouse: 'STONE_FREEBIE', stone_type: 'หินกลิ้ง', skuPrefix: 'GIFT-STN-' };
  }

  return { warehouse: 'PACKAGING', stone_type: 'กล่องพัสดุ', skuPrefix: 'PKG-BOX-' };
}

// ====================================================================
// Offline Thai + Shopee OCR Text Parser (Zero API Key Needed)
// ====================================================================

function parsePriceNumber(raw: string): number | null {
  const cleaned = raw.replace(/[,฿$¥€\s]/g, '').replace(/[^\d.-]/g, '');
  if (!cleaned) return null;
  const num = parseFloat(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function extractPiecesPerPack(text: string): number {
  // Match patterns like "100 ใบ", "แพ็ค 20 ใบ", "(50 ชิ้น)", "100pcs", "20 ชิ้น/แพ็ค"
  const m = text.match(
    /(?:แพ็ค\s*|แพ็ก\s*|ห่อ\s*|ชุด\s*|กล่องละ\s*|\/)?\s*(\d{1,4})\s*(?:ใบ|ชิ้น|อัน|ดวง|แผ่น|คู่|ตัว|เม็ด|pcs|pc)\b/i
  );
  if (m) {
    const n = parseInt(m[1], 10);
    if (n >= 2 && n <= 10000) return n;
  }
  return 1;
}

function extractDateFromText(text: string): string | null {
  // YYYY-MM-DD
  const iso = text.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if (iso) {
    const y = Number(iso[1]);
    const m = String(Number(iso[2])).padStart(2, '0');
    const d = String(Number(iso[3])).padStart(2, '0');
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }
  // DD/MM/YYYY or DD-MM-YYYY (handles Buddhist Era 25xx -> Gregorian)
  const dmy = text.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2}|25\d{2})\b/);
  if (dmy) {
    const d = String(Number(dmy[1])).padStart(2, '0');
    const m = String(Number(dmy[2])).padStart(2, '0');
    let y = Number(dmy[3]);
    if (y >= 2500) y -= 543;
    if (Number(m) >= 1 && Number(m) <= 12 && Number(d) >= 1 && Number(d) <= 31) {
      return `${y}-${m}-${d}`;
    }
  }
  return null;
}

/**
 * Parses raw OCR or pasted text from Shopee / Lazada / Thai store receipts
 * into structured expense & countable item rows for human review.
 */
export function parseThaiReceiptText(rawText: string): ParsedReceiptResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length > 0);

  const fullText = lines.join('\n');
  const isShopee = /shopee|ช้อปปี้|โค้ดส่วนลด|shopee\s*coins|ข้อมูลคำสั่งซื้อ/i.test(fullText);
  const isLazada = /lazada|ลาซาด้า/i.test(fullText);

  let vendorName: string | null = null;
  let totalAmount: number | null = null;
  let shippingFee: number | null = null;
  let discountAmount: number | null = null;

  // Detect vendor
  for (let i = 0; i < Math.min(lines.length, 15); i++) {
    const line = lines[i];
    const shopMatch = line.match(/(?:ร้าน|Shop|Store|Mall|ร้านแนะนำ)\s*[:：]?\s*(.+)/i);
    if (shopMatch && shopMatch[1].trim().length >= 2) {
      const name = shopMatch[1].replace(/[>›|].*$/, '').trim();
      vendorName = isShopee ? `Shopee (${name})` : name;
      break;
    }
  }
  if (!vendorName) {
    if (isShopee) vendorName = 'Shopee';
    else if (isLazada) vendorName = 'Lazada';
  }

  // Detect summary totals (prioritize net order total lines)
  for (const line of lines) {
    if (/(?:ยอดคำสั่งซื้อทั้งหมด|ยอดชำระสุทธิ|ยอดชำระทั้งหมด|ยอดรวมสุทธิ|รวมทั้งหมด|order total|grand total|total payment)/i.test(line)) {
      const nums = line.match(/฿?\s*[\d,]+(?:\.\d{1,2})?/g);
      if (nums && nums.length > 0) {
        const parsed = parsePriceNumber(nums[nums.length - 1]);
        if (parsed !== null && parsed > 0) totalAmount = parsed;
      }
    } else if (/(?:ค่าจัดส่ง|ค่าส่ง|shipping)/i.test(line)) {
      const nums = line.match(/฿?\s*[\d,]+(?:\.\d{1,2})?/g);
      if (nums && nums.length > 0) {
        const parsed = parsePriceNumber(nums[nums.length - 1]);
        if (parsed !== null) shippingFee = parsed;
      }
    } else if (/(?:ส่วนลด|โค้ด|voucher|coins|discount)/i.test(line)) {
      const nums = line.match(/-?\s*฿?\s*[\d,]+(?:\.\d{1,2})?/g);
      if (nums && nums.length > 0) {
        const parsed = parsePriceNumber(nums[nums.length - 1].replace('-', ''));
        if (parsed !== null && parsed > 0) {
          discountAmount = round2((discountAmount || 0) + parsed);
        }
      }
    }
  }

  // Extract candidate product line items
  const skipLinePattern =
    /^(?:ข้อมูล|หมายเหตุ|ที่อยู่|เบอร์โทร|ยอดรวม|ยอดคำสั่งซื้อ|ยอดชำระ|รวมทั้งหมด|ค่าจัดส่ง|ค่าส่ง|ส่วนลด|โค้ด|วิธีชำระ|ช่องทาง|หมายเลขคำสั่งซื้อ|เวลาที่|สถานะ|ผู้รับ|ใบเสร็จ|tax|vat|subtotal|total|shipping|discount|shopee|lazada|สำเร็จ|จัดส่ง)/i;

  const items: ParsedReceiptResult['items'] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (skipLinePattern.test(line) || line.length < 3) continue;

    // Case A: Single line containing name + qty + price e.g. "กล่อง Size 0 (20 ใบ) x2 ฿358"
    const inlineMatch = line.match(
      /^(.{3,}?)\s+(?:[xX×]\s*(\d{1,4})|จำนวน\s*(\d{1,4}))?\s*(?:฿|THB|บาท)?\s*([\d,]+(?:\.\d{1,2})?)\s*(?:฿|บาท)?$/
    );

    if (inlineMatch) {
      const rawName = inlineMatch[1].replace(/[฿|]+$/g, '').trim();
      const qty = parseInt(inlineMatch[2] || inlineMatch[3] || '1', 10) || 1;
      const price = parsePriceNumber(inlineMatch[4]);

      if (rawName.length >= 3 && !skipLinePattern.test(rawName) && price !== null && price > 0) {
        // Avoid accidentally capturing phone numbers or order IDs as prices
        if (price < 500000) {
          const inferred = inferWarehouseAndCategory(rawName);
          const piecesPerPack = extractPiecesPerPack(rawName);
          items.push({
            name: rawName,
            pack_qty: qty,
            pieces_per_pack: piecesPerPack,
            line_subtotal: round2(price),
            suggested_warehouse: inferred.warehouse,
            suggested_category: inferred.stone_type,
            confidence: 0.65,
          });
          continue;
        }
      }
    }

    // Case B: Shopee 2-3 line block:
    // Line i: Product name
    // Line i+1: Variation / x2
    // Line i+2: ฿179
    const nextLine = lines[i + 1] || '';
    const nextNextLine = lines[i + 2] || '';
    const qtyOnlyNext = nextLine.match(/^[xX×]\s*(\d{1,4})$/);
    const priceOnlyNext = nextLine.match(/^฿\s*([\d,]+(?:\.\d{1,2})?)$/);
    const priceOnlyNext2 = nextNextLine.match(/^฿\s*([\d,]+(?:\.\d{1,2})?)$/);

    if (qtyOnlyNext && priceOnlyNext2) {
      const qty = parseInt(qtyOnlyNext[1], 10) || 1;
      const unitOrLinePrice = parsePriceNumber(priceOnlyNext2[1]) || 0;
      const inferred = inferWarehouseAndCategory(line);
      items.push({
        name: line,
        pack_qty: qty,
        pieces_per_pack: extractPiecesPerPack(line),
        line_subtotal: round2(unitOrLinePrice * qty),
        suggested_warehouse: inferred.warehouse,
        suggested_category: inferred.stone_type,
        confidence: 0.72,
      });
      i += 2;
      continue;
    }

    if (priceOnlyNext && !/^฿/.test(line) && !/^\d+$/.test(line)) {
      const price = parsePriceNumber(priceOnlyNext[1]) || 0;
      if (price > 0 && price < 500000) {
        const qtyInLine = line.match(/[xX×]\s*(\d{1,4})/);
        const qty = qtyInLine ? parseInt(qtyInLine[1], 10) || 1 : 1;
        const cleanName = line.replace(/[xX×]\s*\d{1,4}/, '').trim();
        const inferred = inferWarehouseAndCategory(cleanName);
        items.push({
          name: cleanName,
          pack_qty: qty,
          pieces_per_pack: extractPiecesPerPack(cleanName),
          line_subtotal: round2(price * qty),
          suggested_warehouse: inferred.warehouse,
          suggested_category: inferred.stone_type,
          confidence: 0.6,
        });
        i += 1;
      }
    }
  }

  // Fallback totalAmount if not explicitly matched
  if (totalAmount === null && items.length > 0) {
    const sumItems = items.reduce((s, it) => s + it.line_subtotal, 0);
    totalAmount = round2(
      Math.max(0, sumItems + (shippingFee || 0) - (discountAmount || 0))
    );
  }

  // Infer overall expense category from first item
  let expenseCategory: ExpenseCategory = 'PACKAGING';
  if (items.length > 0) {
    expenseCategory = getWarehousePreset(items[0].suggested_warehouse).defaultExpenseCategory;
  }

  const title =
    items.length === 1
      ? items[0].name
      : items.length > 1
        ? `${items[0].name} และอีก ${items.length - 1} รายการ`
        : vendorName
          ? `บิลซื้อของจาก ${vendorName}`
          : null;

  return {
    vendor_name: vendorName,
    expense_date: extractDateFromText(fullText),
    title,
    expense_category: expenseCategory,
    subtotal_amount:
      items.length > 0 ? round2(items.reduce((s, it) => s + it.line_subtotal, 0)) : null,
    shipping_fee: shippingFee,
    discount_amount: discountAmount,
    total_amount: totalAmount,
    payment_method: isShopee ? 'ShopeePay / โอนเงิน' : 'โอนเงิน (Mobile Banking)',
    notes: null,
    items,
  };
}
