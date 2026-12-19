import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';
import { requireShopSession } from '@/lib/authContext';

export const runtime = 'nodejs';

export async function POST(request: NextRequest) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, role } = auth.session;

    if (role !== 'owner') {
      return NextResponse.json({ error: 'เฉพาะเจ้าของร้านเท่านั้นที่ล้างข้อมูลได้' }, { status: 403 });
    }

    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
    }

    const { target } = await request.json().catch(() => ({ target: 'all' }));

    if (target === 'products' || target === 'all') {
      // Delete stock_movements then products for this shop only
      await supabaseAdmin.from('stock_movements').delete().eq('shop_id', shopId);
      await supabaseAdmin.from('products').delete().eq('shop_id', shopId);
    }

    if (target === 'expenses' || target === 'all') {
      await supabaseAdmin.from('stock_lots').delete().eq('shop_id', shopId);
      await supabaseAdmin.from('expenses').delete().eq('shop_id', shopId);
    }

    return NextResponse.json({
      success: true,
      message: target === 'all'
        ? 'ล้างข้อมูลทดสอบทั้งหมดเรียบร้อยแล้ว'
        : `ล้างข้อมูล ${target} เรียบร้อยแล้ว`,
    });
  } catch (err: any) {
    console.error('Reset data error:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
