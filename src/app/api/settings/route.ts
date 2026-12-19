import { NextResponse } from 'next/server';
import { GetObjectCommand } from '@aws-sdk/client-s3';
import { r2Client, bucketName, isR2Configured } from '@/lib/r2';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';
import { requireShopSession } from '@/lib/authContext';
import { DEFAULT_SHOP_ID } from '@/lib/shopConstants';
import {
  DEFAULT_STONE_SHAPES,
  DEFAULT_STONE_TYPES,
  StoneShapeItem,
  StoneTypeItem,
  sortAlphabetically,
} from '@/lib/stoneConstants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

const LEGACY_SETTINGS_KEY = 'config/settings.json';

interface CachedShopSettings {
  shapes: StoneShapeItem[];
  stones: StoneTypeItem[];
  hideCost: boolean;
  lowStockRules: Record<string, number>;
  updatedAt: string;
}

const cachedByShop = new Map<string, CachedShopSettings>();

function sanitizeLowStockRules(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    const num = Number(v);
    if (k && Number.isFinite(num) && num >= 0) {
      result[k] = Math.round(num);
    }
  }
  return result;
}

function sanitizeShapes(shapes: StoneShapeItem[]): StoneShapeItem[] {
  return shapes.map((s) => {
    if (
      s.id.toLowerCase() === 'tumble' ||
      (s.label.toLowerCase().includes('tumble') && !s.label.toLowerCase().includes('tumbled'))
    ) {
      return {
        ...s,
        id: 'Tumbled',
        label: s.label.replace(/tumble(?!d)/gi, 'Tumbled'),
      };
    }
    return s;
  });
}

function sanitizeStones(stones: StoneTypeItem[]): StoneTypeItem[] {
  return stones.map((s) => {
    if (
      s.id.toLowerCase() === 'bloodston' ||
      s.label.toLowerCase().includes('bloodston')
    ) {
      return {
        id: 'Bloodstone',
        code: s.code || 'BLO',
        label: 'Bloodstone (บลัดสโตน)',
        isDefault: s.isDefault ?? false,
      };
    }
    if (
      s.id.toLowerCase() === 'chinese alphabet stone' ||
      s.code === 'CAS' ||
      s.label.toLowerCase().includes('chinese alphabet stone')
    ) {
      return {
        id: 'Chinese Writing Stone',
        code: 'CWS',
        label: 'Chinese Writing Stone (หินอักษรจีน / หินตัวหนังสือจีน)',
        isDefault: false,
      };
    }
    return s;
  });
}

async function loadLegacyR2Settings(): Promise<CachedShopSettings | null> {
  if (!isR2Configured || !r2Client) return null;
  try {
    const res = await r2Client.send(
      new GetObjectCommand({ Bucket: bucketName, Key: LEGACY_SETTINGS_KEY })
    );
    if (!res.Body) return null;
    const parsed = JSON.parse(await res.Body.transformToString());
    return {
      shapes:
        Array.isArray(parsed.shapes) && parsed.shapes.length > 0
          ? sortAlphabetically(sanitizeShapes(parsed.shapes as StoneShapeItem[]))
          : sortAlphabetically(DEFAULT_STONE_SHAPES),
      stones:
        Array.isArray(parsed.stones) && parsed.stones.length > 0
          ? sortAlphabetically(sanitizeStones(parsed.stones as StoneTypeItem[]))
          : sortAlphabetically(DEFAULT_STONE_TYPES),
      hideCost: typeof parsed.hideCost === 'boolean' ? parsed.hideCost : true,
      lowStockRules: sanitizeLowStockRules(parsed.lowStockRules),
      updatedAt: parsed.updatedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

async function loadShopSettings(shopId: string): Promise<{ settings: CachedShopSettings; source: string }> {
  const cached = cachedByShop.get(shopId);
  if (cached) return { settings: cached, source: 'memory' };

  if (isSupabaseAdminConfigured && supabaseAdmin) {
    const { data } = await supabaseAdmin
      .from('shop_settings')
      .select('shapes, stones, hide_cost, low_stock_rules, updated_at')
      .eq('shop_id', shopId)
      .maybeSingle();

    const hasDbData =
      data &&
      ((Array.isArray(data.shapes) && data.shapes.length > 0) ||
        (Array.isArray(data.stones) && data.stones.length > 0));

    if (hasDbData && data) {
      const resolved: CachedShopSettings = {
        shapes:
          Array.isArray(data.shapes) && data.shapes.length > 0
            ? sortAlphabetically(sanitizeShapes(data.shapes as StoneShapeItem[]))
            : sortAlphabetically(DEFAULT_STONE_SHAPES),
        stones:
          Array.isArray(data.stones) && data.stones.length > 0
            ? sortAlphabetically(sanitizeStones(data.stones as StoneTypeItem[]))
            : sortAlphabetically(DEFAULT_STONE_TYPES),
        hideCost: typeof data.hide_cost === 'boolean' ? data.hide_cost : false,
        lowStockRules: sanitizeLowStockRules(data.low_stock_rules),
        updatedAt: data.updated_at || new Date().toISOString(),
      };
      cachedByShop.set(shopId, resolved);
      return { settings: resolved, source: 'supabase' };
    }

    // One-time migration from legacy R2 config/settings.json for Vivida Crystal
    if (shopId === DEFAULT_SHOP_ID) {
      const legacy = await loadLegacyR2Settings();
      if (legacy) {
        await supabaseAdmin.from('shop_settings').upsert({
          shop_id: shopId,
          shapes: legacy.shapes,
          stones: legacy.stones,
          hide_cost: legacy.hideCost,
          low_stock_rules: legacy.lowStockRules,
          updated_at: legacy.updatedAt,
        });
        cachedByShop.set(shopId, legacy);
        return { settings: legacy, source: 'r2-migrated' };
      }
    }
  }

  const defaults: CachedShopSettings = {
    shapes: sortAlphabetically(DEFAULT_STONE_SHAPES),
    stones: sortAlphabetically(DEFAULT_STONE_TYPES),
    hideCost: false,
    lowStockRules: {},
    updatedAt: new Date().toISOString(),
  };
  cachedByShop.set(shopId, defaults);
  return { settings: defaults, source: 'defaults' };
}

export async function GET() {
  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0',
    Pragma: 'no-cache',
    Expires: '0',
  };

  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId } = auth.session;

    const { settings, source } = await loadShopSettings(shopId);
    return NextResponse.json(
      {
        success: true,
        source,
        ...settings,
      },
      { headers }
    );
  } catch (error) {
    console.error('Failed to load settings:', error);
    return NextResponse.json(
      {
        success: true,
        source: 'error-fallback',
        shapes: sortAlphabetically(DEFAULT_STONE_SHAPES),
        stones: sortAlphabetically(DEFAULT_STONE_TYPES),
        hideCost: false,
        lowStockRules: {},
      },
      { status: 200, headers }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId } = auth.session;

    const body = await request.json();
    const { shapes, stones, hideCost, lowStockRules } = body;

    const { settings: existing } = await loadShopSettings(shopId);

    const cleanShapes =
      Array.isArray(shapes) && shapes.length > 0
        ? sortAlphabetically(sanitizeShapes(shapes as StoneShapeItem[]))
        : existing.shapes;

    const cleanStones =
      Array.isArray(stones) && stones.length > 0
        ? sortAlphabetically(sanitizeStones(stones as StoneTypeItem[]))
        : existing.stones;

    const cleanHideCost = typeof hideCost === 'boolean' ? hideCost : existing.hideCost;
    const cleanLowStockRules =
      lowStockRules !== undefined
        ? sanitizeLowStockRules(lowStockRules)
        : existing.lowStockRules;
    const updatedAt = new Date().toISOString();

    const payload: CachedShopSettings = {
      shapes: cleanShapes,
      stones: cleanStones,
      hideCost: cleanHideCost,
      lowStockRules: cleanLowStockRules,
      updatedAt,
    };

    cachedByShop.set(shopId, payload);

    if (isSupabaseAdminConfigured && supabaseAdmin) {
      await supabaseAdmin.from('shop_settings').upsert({
        shop_id: shopId,
        shapes: payload.shapes,
        stones: payload.stones,
        hide_cost: payload.hideCost,
        low_stock_rules: payload.lowStockRules,
        updated_at: payload.updatedAt,
      });
    }

    return NextResponse.json({
      success: true,
      ...payload,
    });
  } catch (error) {
    console.error('Failed to save settings:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to persist settings' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId } = auth.session;

    const body = await request.json();
    const cleanLowStockRules = sanitizeLowStockRules(body?.lowStockRules);
    const { settings: base } = await loadShopSettings(shopId);

    const updatedAt = new Date().toISOString();
    const payload: CachedShopSettings = {
      shapes: base.shapes,
      stones: base.stones,
      hideCost: base.hideCost,
      lowStockRules: cleanLowStockRules,
      updatedAt,
    };

    cachedByShop.set(shopId, payload);

    if (isSupabaseAdminConfigured && supabaseAdmin) {
      await supabaseAdmin.from('shop_settings').upsert({
        shop_id: shopId,
        shapes: payload.shapes,
        stones: payload.stones,
        hide_cost: payload.hideCost,
        low_stock_rules: payload.lowStockRules,
        updated_at: payload.updatedAt,
      });
    }

    return NextResponse.json({
      success: true,
      ...payload,
    });
  } catch (error) {
    console.error('Failed to patch settings:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update low stock rules' },
      { status: 500 }
    );
  }
}
