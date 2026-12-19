import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabaseServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { AUTH_COOKIE_NAME, verifyAuthToken } from '@/lib/passcodeAuth';
import {
  DEFAULT_OWNER_EMAIL,
  DEFAULT_SHOP_ID,
  DEFAULT_SHOP_NAME,
  DEFAULT_SHOP_SLUG,
  isSuperAdminEmail,
} from '@/lib/shopConstants';
import { Shop, ShopRole } from '@/types';
import { getShopPlanStatus } from '@/lib/planConfig';

export const ACTIVE_SHOP_COOKIE_NAME = 'crystal_active_shop';

export interface ActiveShopContext {
  authMode: 'supabase' | 'passcode';
  userId: string | null;
  userEmail: string | null;
  isSuperAdmin: boolean;
  shop: Shop | null;
  shopId: string | null;
  role: ShopRole | null;
  shops: Array<Shop & { role: ShopRole }>;
}

const FALLBACK_DEFAULT_SHOP: Shop = {
  id: DEFAULT_SHOP_ID,
  name: DEFAULT_SHOP_NAME,
  slug: DEFAULT_SHOP_SLUG,
  plan: 'pro',
  is_active: true,
  created_at: new Date(0).toISOString(),
};

/**
 * Auto-link the primary Vivida Crystal owner email to the existing default shop
 * on first sign-in so all existing inventory, lots, and expenses stay attached.
 */
export async function ensureDefaultOwnerMembership(
  userId: string,
  userEmail?: string | null
): Promise<boolean> {
  if (!supabaseAdmin || !userEmail) return false;
  const normalized = userEmail.trim().toLowerCase();
  if (normalized !== DEFAULT_OWNER_EMAIL && !isSuperAdminEmail(normalized)) {
    return false;
  }

  const { data: existing } = await supabaseAdmin
    .from('shop_members')
    .select('id')
    .eq('shop_id', DEFAULT_SHOP_ID)
    .eq('user_id', userId)
    .limit(1);

  if (existing && existing.length > 0) return true;

  const { error } = await supabaseAdmin.from('shop_members').upsert(
    {
      shop_id: DEFAULT_SHOP_ID,
      user_id: userId,
      role: 'owner',
      invited_email: userEmail.trim().toLowerCase(),
    },
    { onConflict: 'shop_id,user_id' }
  );

  return !error;
}

/**
 * Resolve the current authenticated user and active shop on the server.
 * Supports both Supabase Auth (multi-tenant) and legacy passcode cookie during rollout.
 */
export async function getActiveShopContext(): Promise<ActiveShopContext | null> {
  const cookieStore = cookies();
  const preferredShopId = cookieStore.get(ACTIVE_SHOP_COOKIE_NAME)?.value;

  // 1. Check Supabase Auth session
  try {
    const supabase = createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (user && supabaseAdmin) {
      const isSuperAdmin = isSuperAdminEmail(user.email);
      await ensureDefaultOwnerMembership(user.id, user.email);

      let shops: Array<Shop & { role: ShopRole }> = [];

      if (isSuperAdmin) {
        const { data: allShops } = await supabaseAdmin
          .from('shops')
          .select('*')
          .order('created_at', { ascending: true });

        shops = ((allShops || []) as Shop[]).map((s) => ({
          ...s,
          role: 'owner' as ShopRole,
        }));
      } else {
        const { data: memberships } = await supabaseAdmin
          .from('shop_members')
          .select('role, shop:shops(*)')
          .eq('user_id', user.id);

        shops = (memberships || [])
          .map((m: Record<string, unknown>) => {
            const shopObj = m.shop as Shop | null;
            const roleVal = m.role as ShopRole;
            if (!shopObj) return null;
            return { ...shopObj, role: roleVal };
          })
          .filter((item): item is Shop & { role: ShopRole } => item !== null);
      }

      const active =
        shops.find((s) => s.id === preferredShopId) ?? shops[0] ?? null;

      return {
        authMode: 'supabase',
        userId: user.id,
        userEmail: user.email ?? null,
        isSuperAdmin,
        shop: active,
        shopId: active?.id ?? null,
        role: active?.role ?? null,
        shops,
      };
    }
  } catch {
    // Fall through to legacy passcode check
  }

  // 2. Legacy passcode fallback for seamless transition
  const passcodeToken = cookieStore.get(AUTH_COOKIE_NAME)?.value;
  if (await verifyAuthToken(passcodeToken)) {
    let defaultShop = FALLBACK_DEFAULT_SHOP;
    if (supabaseAdmin) {
      const { data } = await supabaseAdmin
        .from('shops')
        .select('*')
        .eq('id', DEFAULT_SHOP_ID)
        .maybeSingle();
      if (data) defaultShop = data as Shop;
    }
    return {
      authMode: 'passcode',
      userId: null,
      userEmail: null,
      isSuperAdmin: false,
      shop: defaultShop,
      shopId: defaultShop.id,
      role: 'owner',
      shops: [{ ...defaultShop, role: 'owner' }],
    };
  }

  return null;
}

export interface ShopSessionResult {
  ctx: ActiveShopContext;
  shopId: string;
  role: ShopRole;
}

export function canViewFinancials(role: ShopRole | null | undefined): boolean {
  return role === 'owner';
}

export function canManageCatalog(role: ShopRole | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

/**
 * Require a valid authenticated session with an active shop for API routes.
 * Optionally enforces active (non-expired) plan for write/create operations.
 */
export async function requireShopSession(options?: {
  requireActivePlan?: boolean;
}): Promise<
  | { session: ShopSessionResult; errorResponse?: never }
  | { session?: never; errorResponse: NextResponse }
> {
  const ctx = await getActiveShopContext();
  if (!ctx) {
    return {
      errorResponse: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }),
    };
  }
  if (!ctx.shopId || !ctx.role) {
    return {
      errorResponse: NextResponse.json(
        { error: 'กรุณาสร้างร้านค้าก่อนใช้งาน (Onboarding required)' },
        { status: 403 }
      ),
    };
  }
  if (options?.requireActivePlan && !ctx.isSuperAdmin) {
    const planStatus = getShopPlanStatus(ctx.shop);
    if (planStatus.isExpired) {
      return {
        errorResponse: NextResponse.json(
          {
            error:
              'แพ็กเกจทดลองใช้หรือสมาชิกของร้านหมดอายุแล้ว กรุณาต่ออายุที่หน้า /pricing เพื่อเพิ่มรายการใหม่',
            code: 'PLAN_EXPIRED',
          },
          { status: 402 }
        ),
      };
    }
  }
  return {
    session: {
      ctx,
      shopId: ctx.shopId,
      role: ctx.role,
    },
  };
}
