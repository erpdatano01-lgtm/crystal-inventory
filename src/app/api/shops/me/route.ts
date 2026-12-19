import { NextRequest, NextResponse } from 'next/server';
import {
  ACTIVE_SHOP_COOKIE_NAME,
  getActiveShopContext,
} from '@/lib/authContext';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const ctx = await getActiveShopContext();
  if (!ctx) {
    return NextResponse.json({ authenticated: false }, { status: 401 });
  }
  return NextResponse.json({
    authenticated: true,
    ...ctx,
  });
}

export async function POST(request: NextRequest) {
  const ctx = await getActiveShopContext();
  if (!ctx) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const targetShopId = String(body?.shopId || '').trim();
  const matched = ctx.shops.find((s) => s.id === targetShopId);
  if (!matched) {
    return NextResponse.json({ error: 'ไม่พบสิทธิ์ในร้านค้านี้' }, { status: 403 });
  }

  const res = NextResponse.json({ shop: matched, role: matched.role });
  res.cookies.set(ACTIVE_SHOP_COOKIE_NAME, matched.id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}

export async function PATCH(request: NextRequest) {
  const ctx = await getActiveShopContext();
  if (!ctx || !ctx.shopId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (ctx.role !== 'owner') {
    return NextResponse.json({ error: 'เฉพาะเจ้าของร้านเท่านั้นที่แก้ไขข้อมูลร้านได้' }, { status: 403 });
  }
  if (!isSupabaseAdminConfigured || !supabaseAdmin) {
    return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
  }

  const body = await request.json().catch(() => ({}));
  const updatePayload: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
  };

  if (body?.name !== undefined) {
    const name = String(body.name || '').trim();
    if (name.length < 2 || name.length > 80) {
      return NextResponse.json({ error: 'ชื่อร้านต้องมีความยาว 2–80 ตัวอักษร' }, { status: 400 });
    }
    updatePayload.name = name;
  }

  if (body?.logoUrl !== undefined) {
    updatePayload.logo_url = body.logoUrl ? String(body.logoUrl).trim() : null;
  }

  const { data, error } = await supabaseAdmin
    .from('shops')
    .update(updatePayload)
    .eq('id', ctx.shopId)
    .select('*')
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
  return NextResponse.json({ shop: data });
}
