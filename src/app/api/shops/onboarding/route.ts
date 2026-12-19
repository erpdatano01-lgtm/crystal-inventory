import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabaseServer';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';
import { ACTIVE_SHOP_COOKIE_NAME } from '@/lib/authContext';
import { DEFAULT_STONE_SHAPES, DEFAULT_STONE_TYPES, sortAlphabetically } from '@/lib/stoneConstants';
import { getErrorMessage } from '@/lib/errorUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function makeSlug(name: string): string {
  const ascii = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const suffix = Math.random().toString(36).slice(2, 7);
  return ascii ? `${ascii.slice(0, 32)}-${suffix}` : `shop-${suffix}`;
}

export async function POST(request: NextRequest) {
  try {
    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
    }

    const supabase = createSupabaseServerClient();
    const {
      data: { user },
      error: authErr,
    } = await supabase.auth.getUser();

    if (authErr || !user) {
      return NextResponse.json({ error: 'กรุณาเข้าสู่ระบบก่อนสร้างร้านค้า' }, { status: 401 });
    }

    const body = await request.json();
    const shopName = String(body?.name || '').trim();
    const logoUrl = body?.logoUrl ? String(body.logoUrl).trim() : null;

    if (shopName.length < 2 || shopName.length > 80) {
      return NextResponse.json(
        { error: 'กรุณากรอกชื่อร้านความยาว 2–80 ตัวอักษร' },
        { status: 400 }
      );
    }

    const slug = makeSlug(shopName);
    const { data: createdShop, error: shopErr } = await supabaseAdmin
      .from('shops')
      .insert({
        name: shopName,
        slug,
        logo_url: logoUrl,
        plan: 'trial',
        is_active: true,
      })
      .select('*')
      .single();

    if (shopErr || !createdShop) {
      return NextResponse.json(
        { error: shopErr?.message || 'ไม่สามารถสร้างร้านค้าได้' },
        { status: 500 }
      );
    }

    const { error: memberErr } = await supabaseAdmin.from('shop_members').insert({
      shop_id: createdShop.id,
      user_id: user.id,
      role: 'owner',
      invited_email: user.email || null,
    });

    if (memberErr) {
      await supabaseAdmin.from('shops').delete().eq('id', createdShop.id);
      return NextResponse.json(
        { error: memberErr.message || 'ไม่สามารถผูกสิทธิ์เจ้าของร้านได้' },
        { status: 500 }
      );
    }

    await supabaseAdmin.from('shop_settings').upsert({
      shop_id: createdShop.id,
      shapes: sortAlphabetically(DEFAULT_STONE_SHAPES),
      stones: sortAlphabetically(DEFAULT_STONE_TYPES),
      hide_cost: false,
      low_stock_rules: {},
      barcode_printed: {},
      campaigns: [],
    });

    const res = NextResponse.json({ shop: createdShop }, { status: 201 });
    res.cookies.set(ACTIVE_SHOP_COOKIE_NAME, createdShop.id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });
    return res;
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, 'เกิดข้อผิดพลาดในการสร้างร้านค้า') },
      { status: 500 }
    );
  }
}
