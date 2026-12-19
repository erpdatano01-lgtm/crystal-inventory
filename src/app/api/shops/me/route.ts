import { NextRequest, NextResponse } from 'next/server';
import {
  ACTIVE_SHOP_COOKIE_NAME,
  getActiveShopContext,
} from '@/lib/authContext';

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
