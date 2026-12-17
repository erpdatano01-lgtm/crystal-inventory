import { supabase, isSupabaseConfigured } from './supabase';
import {
  Expense,
  StockLot,
  Product,
  StockMovement,
  ProductStatus,
  STONE_TYPES,
  STONE_SHAPES,
} from '@/types';
import {
  StoneShapeItem,
  StoneTypeItem,
  getStoneShapes,
  getStoneTypes,
  suggestAbbreviation,
} from './settingsService';

const LS_EXPENSES = 'crystal_expenses_v2';
const LS_LOTS = 'crystal_stock_lots_v2';
const LS_PRODUCTS = 'crystal_products_v2';
const LS_MOVEMENTS = 'crystal_movements_v2';
const LS_PENDING_PRODUCTS = 'crystal_pending_products_v1';

// Local storage fallback helper
function getLocal<T>(key: string, seed: T): T {
  if (typeof window === 'undefined') return seed;
  const val = localStorage.getItem(key);
  if (!val) {
    localStorage.setItem(key, JSON.stringify(seed));
    return seed;
  }
  try {
    return JSON.parse(val);
  } catch {
    return seed;
  }
}

function setLocal<T>(key: string, data: T) {
  if (typeof window === 'undefined') return;
  localStorage.setItem(key, JSON.stringify(data));
}

// ------------------- EXPENSES & LOTS -------------------

export async function fetchExpenses(): Promise<Expense[]> {
  let list: Expense[] | null = null;

  // If in browser, fetch through server API route (bypasses RLS using supabaseAdmin)
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch('/api/expenses');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) list = data as Expense[];
      }
    } catch (e) {
      console.warn('API /api/expenses error, falling back:', e);
    }
  }

  // Fallback to direct client supabase if configured
  if (list === null && isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('expenses')
        .select('*')
        .order('expense_date', { ascending: false });
      if (!error && data) list = data as Expense[];
    } catch (e) {
      console.warn('Supabase fetch expenses error:', e);
    }
  }

  const localList = getLocal<Expense[]>(LS_EXPENSES, []);
  if (list !== null) {
    const offlineOnly = localList.filter((e) => e.id.startsWith('exp_'));
    const merged = [...offlineOnly, ...list];
    if (typeof window !== 'undefined') {
      setLocal(LS_EXPENSES, merged);
    }
    return merged;
  }

  return localList;
}

export async function fetchStockLots(): Promise<StockLot[]> {
  let list: StockLot[] | null = null;

  if (typeof window !== 'undefined') {
    try {
      const res = await fetch('/api/lots');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) list = data as StockLot[];
      }
    } catch (e) {
      console.warn('API /api/lots error, falling back:', e);
    }
  }

  if (list === null && isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('stock_lots')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && data) list = data as StockLot[];
    } catch (e) {
      console.warn('Supabase fetch stock_lots error:', e);
    }
  }

  const localList = getLocal<StockLot[]>(LS_LOTS, []);
  if (list !== null) {
    const offlineOnly = localList.filter((l) => l.id.startsWith('lot_'));
    const merged = [...offlineOnly, ...list];
    if (typeof window !== 'undefined') {
      setLocal(LS_LOTS, merged);
    }
    return merged;
  }

  return localList;
}

export interface CreateExpenseParams {
  expense: Omit<Expense, 'id' | 'created_at'>;
  createLot?: {
    lot_code: string;
    total_weight_grams?: number;
    drive_lot_folder_url?: string;
    notes?: string;
  };
}

export async function createExpenseWithOptionalLot(
  params: CreateExpenseParams
): Promise<{ expense: Expense; lot?: StockLot }> {
  try {
    const res = await fetch('/api/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });

    if (res.ok) {
      const result = await res.json();
      return result;
    }
  } catch (apiErr) {
    console.warn('API route /api/expenses call error, fallback:', apiErr);
  }

  // Fallback to local
  const expenseId = `exp_${Date.now()}`;
  const newExpense: Expense = {
    ...params.expense,
    id: expenseId,
    created_at: new Date().toISOString(),
  };

  let newLot: StockLot | undefined;
  if (params.createLot) {
    newLot = {
      id: `lot_${Date.now()}`,
      lot_code: params.createLot.lot_code,
      expense_id: expenseId,
      total_cost: params.expense.total_amount,
      total_weight_grams: params.createLot.total_weight_grams || null,
      item_count: 0,
      drive_lot_folder_url: params.createLot.drive_lot_folder_url || null,
      notes: params.createLot.notes || null,
      created_at: new Date().toISOString(),
    };
  }

  const currentExpenses = getLocal<Expense[]>(LS_EXPENSES, []);
  setLocal(LS_EXPENSES, [newExpense, ...currentExpenses]);

  if (newLot) {
    const currentLots = getLocal<StockLot[]>(LS_LOTS, []);
    setLocal(LS_LOTS, [newLot, ...currentLots]);
  }

  return { expense: newExpense, lot: newLot };
}

// ------------------- PRODUCTS -------------------

/**
 * Infer a stone shape ID from storage location, SKU prefix (including GIFT-*), or product name.
 */
export function inferShapeFromSkuOrName(
  sku?: string | null,
  name?: string | null,
  storageLocation?: string | null,
  customShapes?: StoneShapeItem[]
): string {
  const shapesList = customShapes && customShapes.length > 0 ? customShapes : getStoneShapes();
  const loc = (storageLocation || '').trim();
  if (loc) {
    const byLoc = shapesList.find((s) => s.id.toLowerCase() === loc.toLowerCase());
    if (byLoc) return byLoc.id;
  }

  const upperSku = (sku || '').trim().toUpperCase();
  const cleanSku = upperSku.startsWith('GIFT-') ? upperSku.slice(5) : upperSku;
  const skuPrefix = cleanSku.split('-')[0];
  if (skuPrefix && skuPrefix !== 'DRAFT') {
    const byCode = shapesList.find((s) => s.code.toUpperCase() === skuPrefix);
    if (byCode) return byCode.id;
  }

  const n = (name || '').toLowerCase();
  if (n) {
    const byShapeId = shapesList.find((s) => n.includes(s.id.toLowerCase()));
    if (byShapeId) return byShapeId.id;
    if (n.includes('หลังเบี้ย')) return 'Cabochon';
    if (n.includes('specimen') || n.includes('ดิบ')) return 'Raw';
    if (n.includes('กลม')) return 'Sphere';
    if (n.includes('tumble') || n.includes('ทัมเบิล')) return 'Tumbled';
    if (n.includes('แท่ง') || n.includes('เสา')) return 'Tower';
    if (n.includes('แกะสลัก')) return 'Carved';
    if (n.includes('เหลี่ยม')) return 'Faceted';
    if (n.includes('ปาล์ม')) return 'Palm';
  }

  return shapesList[0]?.id || 'Cabochon';
}

// Auto-clean legacy default placeholders (e.g. '5A High Grade / บราซิล', 'ตู้โชว์ A-01', 'A-01')
export function normalizeLegacyProduct(p: Product): Product {
  let changed = false;
  let grade = p.grade_origin;
  let loc = p.storage_location;

  if (grade === '5A High Grade / บราซิล' || grade === '') {
    grade = null;
    changed = true;
  }

  if (loc === 'ตู้โชว์ A-01' || loc === 'A-01' || !loc) {
    loc = inferShapeFromSkuOrName(p.sku, p.name);
    changed = true;
  }

  if (!changed) return p;
  return {
    ...p,
    grade_origin: grade,
    storage_location: loc,
  };
}

export async function fetchProducts(): Promise<Product[]> {
  let list: Product[] | null = null;

  // If in browser, fetch through server API route (bypasses RLS with supabaseAdmin)
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch('/api/products');
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data)) list = data as Product[];
      }
    } catch (e) {
      console.warn('API /api/products error, falling back:', e);
    }
  }

  if (list === null && isSupabaseConfigured && supabase) {
    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .order('created_at', { ascending: false });
      if (!error && data) list = data as Product[];
    } catch (e) {
      console.warn('Supabase fetch products error:', e);
    }
  }

  const localProds = getLocal<Product[]>(LS_PRODUCTS, []);
  if (list !== null) {
    const pendingIds = new Set(getLocal<string[]>(LS_PENDING_PRODUCTS, []));
    const localMap = new Map(localProds.map((p) => [p.id, p]));
    const offlineNew = localProds.filter((p) => p.id.startsWith('prod_') || pendingIds.has(p.id));
    const offlineNewIds = new Set(offlineNew.map((p) => p.id));

    const mergedRemote = list.map((remote) => {
      if (pendingIds.has(remote.id) && localMap.has(remote.id)) {
        return localMap.get(remote.id)!;
      }
      return remote;
    });
    const combined = [
      ...offlineNew.filter((p) => !mergedRemote.some((r) => r.id === p.id) || offlineNewIds.has(p.id)),
      ...mergedRemote.filter((r) => !offlineNewIds.has(r.id)),
    ];

    const normalized = combined.map(normalizeLegacyProduct);
    if (typeof window !== 'undefined') {
      setLocal(LS_PRODUCTS, normalized);
    }
    return normalized;
  }

  return localProds.map(normalizeLegacyProduct);
}

export async function createProduct(
  productData: Omit<Product, 'id' | 'created_at' | 'updated_at'>
): Promise<Product> {
  let validationError: Error | null = null;
  try {
    const res = await fetch('/api/products', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(productData),
    });

    if (res.ok) {
      const data = await res.json();
      return data as Product;
    }
    if (res.status === 400 || res.status === 409) {
      const errBody = await res.json().catch(() => ({}));
      validationError = new Error(errBody.error || 'ไม่สามารถบันทึกสินค้าได้ (รหัส SKU อาจซ้ำ)');
    }
  } catch (apiErr) {
    console.warn('API /api/products POST error, fallback:', apiErr);
  }
  if (validationError) {
    throw validationError;
  }

  // Fallback to local
  const prodId = `prod_${Date.now()}`;
  const now = new Date().toISOString();
  const newProduct: Product = {
    ...productData,
    id: prodId,
    created_at: now,
    updated_at: now,
  };

  const initialMovement: StockMovement = {
    id: `mov_${Date.now()}`,
    product_id: prodId,
    change_qty: newProduct.qty_on_hand,
    reason: 'INITIAL_STOCK',
    note: 'บันทึกรับเข้าสต็อกครั้งแรก',
    created_at: now,
  };

  const currentProds = getLocal<Product[]>(LS_PRODUCTS, []);
  setLocal(LS_PRODUCTS, [newProduct, ...currentProds]);

  const pendingIds = getLocal<string[]>(LS_PENDING_PRODUCTS, []);
  if (!pendingIds.includes(prodId)) {
    setLocal(LS_PENDING_PRODUCTS, [prodId, ...pendingIds]);
  }

  const currentMovs = getLocal<StockMovement[]>(LS_MOVEMENTS, []);
  setLocal(LS_MOVEMENTS, [initialMovement, ...currentMovs]);

  return newProduct;
}

export async function updateProductStatus(
  id: string,
  newStatus: ProductStatus,
  note?: string
): Promise<Product | null> {
  try {
    const res = await fetch('/api/products', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, status: newStatus, note }),
    });

    if (res.ok) {
      const data = await res.json();
      return data as Product;
    }
  } catch (apiErr) {
    console.warn('API /api/products PATCH error, fallback:', apiErr);
  }

  // Fallback to local
  const prods = getLocal<Product[]>(LS_PRODUCTS, []);
  const idx = prods.findIndex((p) => p.id === id);
  if (idx !== -1) {
    const p = prods[idx];
    const isSold = newStatus === 'SOLD';
    const newQty = isSold ? Math.max(0, p.qty_on_hand - 1) : p.qty_on_hand;
    p.status = newStatus;
    p.qty_on_hand = newQty;
    p.updated_at = new Date().toISOString();
    prods[idx] = p;
    setLocal(LS_PRODUCTS, prods);

    const pendingIds = getLocal<string[]>(LS_PENDING_PRODUCTS, []);
    if (!pendingIds.includes(id)) {
      setLocal(LS_PENDING_PRODUCTS, [id, ...pendingIds]);
    }

    if (isSold) {
      const movs = getLocal<StockMovement[]>(LS_MOVEMENTS, []);
      movs.unshift({
        id: `mov_${Date.now()}`,
        product_id: id,
        change_qty: -1,
        reason: 'SOLD',
        note: note || 'ขายหน้าร้าน (เปลี่ยนสถานะเป็น SOLD)',
        created_at: new Date().toISOString(),
      });
      setLocal(LS_MOVEMENTS, movs);
    }
    return p;
  }

  return null;
}

function resolveStoneAndShapeCodes(
  stoneType: string,
  shapeId: string,
  customShapes?: StoneShapeItem[],
  customStones?: StoneTypeItem[],
  fallbackShapeCode = 'RAW'
): { stoneCode: string; shapeCode: string } {
  const shapesList = customShapes && customShapes.length > 0 ? customShapes : getStoneShapes();
  const stonesList = customStones && customStones.length > 0 ? customStones : getStoneTypes();

  const normStone = stoneType.trim().toLowerCase();
  const matchedStone =
    stonesList.find((s) => s.id.trim().toLowerCase() === normStone) ??
    stonesList.find((s) => s.code.trim().toLowerCase() === normStone) ??
    stonesList.find((s) => {
      const lbl = s.label.trim().toLowerCase();
      return lbl === normStone || lbl.startsWith(`${normStone} (`);
    });
  const stoneCode = matchedStone ? matchedStone.code : suggestAbbreviation(stoneType) || 'CRY';

  const normShape = shapeId.trim().toLowerCase();
  const matchedShape =
    shapesList.find((sh) => sh.id.trim().toLowerCase() === normShape) ??
    shapesList.find((sh) => sh.code.trim().toLowerCase() === normShape) ??
    shapesList.find((sh) => {
      const lbl = sh.label.trim().toLowerCase();
      return lbl === normShape || lbl.startsWith(`${normShape} (`);
    });
  const shapeCode = matchedShape
    ? matchedShape.code
    : suggestAbbreviation(shapeId) || fallbackShapeCode;

  return { stoneCode, shapeCode };
}

// Smart SKU Generator: [SHAPE_CODE]-[STONE_CODE]-[001] (e.g., SPH-AME-001)
export function generateSmartSku(
  stoneType: string,
  existingSkus: string[],
  shapeId: string = 'Raw',
  customShapes?: StoneShapeItem[],
  customStones?: StoneTypeItem[]
): string {
  const { stoneCode, shapeCode } = resolveStoneAndShapeCodes(
    stoneType,
    shapeId,
    customShapes,
    customStones,
    'RAW'
  );

  const prefix = `${shapeCode.toUpperCase()}-${stoneCode.toUpperCase()}-`;
  const upperSet = new Set(existingSkus.map((s) => s.trim().toUpperCase()));

  const numbers = existingSkus
    .map((s) => s.trim().toUpperCase())
    .filter((s) => s.startsWith(prefix))
    .map((s) => {
      const parts = s.split('-');
      const numStr = parts[parts.length - 1];
      return parseInt(numStr, 10);
    })
    .filter((n) => !isNaN(n));

  let nextNum = numbers.length > 0 ? Math.max(...numbers) + 1 : 1;
  let candidate = `${prefix}${String(nextNum).padStart(3, '0')}`;
  while (upperSet.has(candidate.toUpperCase())) {
    nextNum += 1;
    candidate = `${prefix}${String(nextNum).padStart(3, '0')}`;
  }
  return candidate;
}

// Gift SKU Generator:
// 1. Crystal gift: GIFT-[SHAPE]-[STONE]-[001] (e.g., GIFT-TUM-ROQ-001)
// 2. Accessory gift: GIFT-[CATEGORY]-[001] (e.g., GIFT-POUCH-001, GIFT-STAND-001)
export function generateGiftSku(
  existingSkus: string[],
  options: {
    isStone?: boolean;
    stoneType?: string;
    shapeId?: string;
    categoryCode?: string;
    customShapes?: StoneShapeItem[];
    customStones?: StoneTypeItem[];
  }
): string {
  const {
    isStone = false,
    stoneType = 'Rose Quartz',
    shapeId = 'Tumbled',
    categoryCode = 'GIFT',
    customShapes,
    customStones,
  } = options;

  let prefix = '';
  if (isStone) {
    const { stoneCode, shapeCode } = resolveStoneAndShapeCodes(
      stoneType,
      shapeId,
      customShapes,
      customStones,
      'TUM'
    );
    prefix = `GIFT-${shapeCode.toUpperCase()}-${stoneCode.toUpperCase()}-`;
  } else {
    const cat = (categoryCode || 'GIFT').toUpperCase().replace(/[^A-Z0-9]/g, '');
    prefix = `GIFT-${cat}-`;
  }

  const upperSet = new Set(existingSkus.map((s) => s.trim().toUpperCase()));

  const numbers = existingSkus
    .map((s) => s.trim().toUpperCase())
    .filter((s) => s.startsWith(prefix))
    .map((s) => {
      const parts = s.split('-');
      const numStr = parts[parts.length - 1];
      return parseInt(numStr, 10);
    })
    .filter((n) => !isNaN(n));

  let nextNum = numbers.length > 0 ? Math.max(...numbers) + 1 : 1;
  let candidate = `${prefix}${String(nextNum).padStart(3, '0')}`;
  while (upperSet.has(candidate.toUpperCase())) {
    nextNum += 1;
    candidate = `${prefix}${String(nextNum).padStart(3, '0')}`;
  }
  return candidate;
}

/**
 * Generate the next sequential Lot code (LOT-YYYYMM-NN) without resetting to 01 on a new month.
 */
export function generateNextLotCode(
  lots: Array<{ lot_code?: string | null }>
): string {
  const now = new Date();
  const yyyymm = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prefix = `LOT-${yyyymm}-`;

  const existingNums = lots
    .map((l) => {
      const code = (l.lot_code || '').trim().toUpperCase();
      const match = code.match(/^LOT-\d{6}-(\d+)$/);
      if (match) return parseInt(match[1], 10);
      const fallback = code.match(/^LOT-.*-(\d+)$/);
      return fallback ? parseInt(fallback[1], 10) : NaN;
    })
    .filter((n) => !Number.isNaN(n));

  const nextNum = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
  return `${prefix}${String(nextNum).padStart(2, '0')}`;
}

/**
 * Build the default product name from stone type, shape, and freebie flag.
 */
export function buildAutoProductName(
  stoneType: string,
  shapeId: string,
  isFreebie = false
): string {
  const stone = stoneType.trim();
  const shape = shapeId.trim();
  const base = [stone, shape].filter(Boolean).join(' ');
  return isFreebie ? `${base} (ของแถม)` : base;
}

/**
 * Generate N non-colliding sequential SKUs starting from baseSku.
 */
export function generateSequentialSkus(
  baseSku: string,
  count: number,
  existingSkus: string[]
): string[] {
  const cleanBase = baseSku.trim().toUpperCase();
  const safeCount = Math.max(1, count);
  if (!cleanBase) return Array.from({ length: safeCount }, () => '');

  const used = new Set(existingSkus.map((s) => s.trim().toUpperCase()));
  const match = cleanBase.match(/^(.*?)(\d+)$/);
  const prefix = match ? match[1] : `${cleanBase}-`;
  const padLen = match ? Math.max(3, match[2].length) : 3;
  let nextNum = match ? parseInt(match[2], 10) : 1;

  const result: string[] = [];
  for (let i = 0; i < safeCount; i++) {
    if (i === 0 && !used.has(cleanBase)) {
      result.push(cleanBase);
      used.add(cleanBase);
      if (match) nextNum = parseInt(match[2], 10) + 1;
      continue;
    }
    let candidate = `${prefix}${String(nextNum).padStart(padLen, '0')}`;
    while (used.has(candidate.toUpperCase())) {
      nextNum += 1;
      candidate = `${prefix}${String(nextNum).padStart(padLen, '0')}`;
    }
    result.push(candidate);
    used.add(candidate.toUpperCase());
    nextNum += 1;
  }
  return result;
}

// Delete product
export async function deleteProduct(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/products?id=${id}`, { method: 'DELETE' });
    if (res.ok) {
      // Also clean up local storage fallback
      const prods = getLocal<Product[]>(LS_PRODUCTS, []).filter((p) => p.id !== id);
      setLocal(LS_PRODUCTS, prods);
      return true;
    }
  } catch (err) {
    console.error('Delete product error:', err);
  }
  return false;
}

// Delete expense
export async function deleteExpense(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/expenses?id=${id}`, { method: 'DELETE' });
    if (res.ok) {
      const exps = getLocal<Expense[]>(LS_EXPENSES, []).filter((e) => e.id !== id);
      setLocal(LS_EXPENSES, exps);
      return true;
    }
  } catch (err) {
    console.error('Delete expense error:', err);
  }
  return false;
}

// Reset / Clear all test data
export async function resetTestData(target: 'all' | 'products' | 'expenses' = 'all'): Promise<boolean> {
  try {
    const res = await fetch('/api/reset-data', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target }),
    });
    if (res.ok) {
      if (target === 'all' || target === 'products') {
        setLocal(LS_PRODUCTS, []);
        setLocal(LS_MOVEMENTS, []);
      }
      if (target === 'all' || target === 'expenses') {
        setLocal(LS_EXPENSES, []);
        setLocal(LS_LOTS, []);
      }
      return true;
    }
  } catch (err) {
    console.error('Reset data error:', err);
  }
  return false;
}

/**
 * Determine whether a product is a non-stone freebie / packaging item / prop
 * (models, magnets, bags, pouches, stands, etc.) that belongs in /freebies
 * rather than the Stone Warehouse (/products).
 */
export type WarehouseCategory =
  | 'STONE_SALE'
  | 'STONE_FREEBIE'
  | 'GIFT_NON_STONE'
  | 'PACKAGING'
  | 'STAND';

const NON_STONE_GIFT_PREFIXES = [
  'GIFT-SANTA-',
  'GIFT-CAT-',
  'GIFT-NEKO-',
  'GIFT-MAG-',
  'GIFT-POUCH-',
  'GIFT-STAND-',
  'GIFT-SAGE-',
  'GIFT-STICKER-',
  'GIFT-GIFT-',
  'PROP-',
];

/**
 * Single deterministic classifier so every product belongs to strictly ONE warehouse:
 * PACKAGING -> STAND -> GIFT_NON_STONE -> STONE_FREEBIE -> STONE_SALE.
 */
export function classifyProductWarehouse(
  p: Pick<Product, 'sku' | 'stone_type'> &
    Partial<Pick<Product, 'grade_origin'>> & { is_freebie?: boolean }
): WarehouseCategory {
  const sku = (p.sku || '').toUpperCase();
  const cat = p.stone_type || '';
  const grade = p.grade_origin || '';

  // 1. Packaging (highest priority)
  if (
    sku.startsWith('PKG-') ||
    cat === 'กล่องพัสดุ' ||
    cat === 'ถุงซิปล็อค' ||
    cat === 'ถุงซีล & ถุงฝากาว' ||
    cat === 'การ์ดขอบคุณ'
  ) {
    return 'PACKAGING';
  }

  // 2. Stands & sphere bases (checked before non-stone gifts so 'พร็อพแท่นวาง' stays in STAND)
  if (
    sku.startsWith('STN-') ||
    cat === 'ขาตั้งอะคริลิค' ||
    cat === 'ฐานแก้วลูกแก้ว' ||
    cat === 'ฐานอะคริลิคลูกแก้ว' ||
    cat === 'แท่นวางมินิมอล' ||
    cat === 'พร็อพแท่นวาง' ||
    cat === 'ขาตั้งคริสตัล Love Chip' ||
    cat === 'ฐานหินอ่อน & หินแกรนิต' ||
    cat === 'แท่นอะคริลิคก้อน'
  ) {
    return 'STAND';
  }

  // 3. Non-stone gifts (models, magnets, seasonal props, accessories)
  if (
    NON_STONE_GIFT_PREFIXES.some((prefix) => sku.startsWith(prefix)) ||
    grade === '[PROP]' ||
    cat === 'โมเดล & ฟิกเกอร์' ||
    cat === 'แม่เหล็กติดตู้เย็น' ||
    cat === 'ของตกแต่งเทศกาล' ||
    cat === 'Accessory' ||
    cat.includes('พร็อพ')
  ) {
    return 'GIFT_NON_STONE';
  }

  // 4. Stone freebies (crystal/stone gifts & broken stones converted to freebies)
  if (
    p.is_freebie ||
    sku.startsWith('GIFT-') ||
    grade === '[FREEBIE]' ||
    grade.includes('[ของแถม')
  ) {
    return 'STONE_FREEBIE';
  }

  // 5. Sellable stones
  return 'STONE_SALE';
}

/**
 * Determine whether a product is a non-stone gift (models, magnets, etc.)
 * belonging in /freebies.
 */
export function isNonStoneFreebie(
  p: Pick<Product, 'sku' | 'stone_type'> &
    Partial<Pick<Product, 'grade_origin'>> & { is_freebie?: boolean }
): boolean {
  return classifyProductWarehouse(p) === 'GIFT_NON_STONE';
}

/**
 * Determine whether a product is a stone/crystal freebie
 * belonging in /stone-freebies.
 */
export function isStoneFreebie(
  p: Pick<Product, 'sku' | 'stone_type'> &
    Partial<Pick<Product, 'grade_origin'>> & { is_freebie?: boolean }
): boolean {
  return classifyProductWarehouse(p) === 'STONE_FREEBIE';
}

/**
 * Determine whether a product is a countable packaging item
 * (shipping boxes, zip bags, seal bags, thank-you cards) belonging in /packaging.
 */
export function isPackagingItem(
  p: Pick<Product, 'sku' | 'stone_type'>
): boolean {
  return classifyProductWarehouse(p) === 'PACKAGING';
}

/**
 * Determine whether a product is a crystal stand / display prop (STN-*)
 * belonging in /stands.
 */
export function isStandItem(
  p: Pick<Product, 'sku' | 'stone_type'>
): boolean {
  return classifyProductWarehouse(p) === 'STAND';
}

/**
 * Determine whether a product is a sellable natural crystal / stone item
 * belonging in the Stone Warehouse (/products).
 */
export function isStoneProduct(
  p: Pick<Product, 'sku' | 'stone_type'> &
    Partial<Pick<Product, 'grade_origin'>> & { is_freebie?: boolean }
): boolean {
  return classifyProductWarehouse(p) === 'STONE_SALE';
}

/**
 * Format unit cost cleanly, preserving 2 decimals for sub-baht items (e.g. bags).
 */
export function formatUnitCost(cost: number | string | null | undefined): string {
  const val = Number(cost) || 0;
  if (val > 0 && val < 1) return val.toFixed(2);
  return val.toLocaleString('th-TH', { maximumFractionDigits: 2 });
}
