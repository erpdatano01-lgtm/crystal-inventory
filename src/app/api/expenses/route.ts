import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';
import { requireShopSession } from '@/lib/authContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

// GET all expenses
export async function GET() {
  const auth = await requireShopSession();
  if (auth.errorResponse) return auth.errorResponse;
  const { shopId, role } = auth.session;

  if (role !== 'owner') {
    return NextResponse.json(
      { error: 'เฉพาะเจ้าของร้านเท่านั้นที่ดูข้อมูลค่าใช้จ่ายได้' },
      { status: 403 }
    );
  }

  if (!isSupabaseAdminConfigured || !supabaseAdmin) {
    return NextResponse.json({ error: 'Supabase not configured' }, { status: 503 });
  }

  const { data, error } = await supabaseAdmin
    .from('expenses')
    .select('*')
    .eq('shop_id', shopId)
    .order('expense_date', { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const normalized = (data || []).map((e: any) => ({
    ...e,
    category:
      e.category === 'FREEBIE_GIFT' ||
      (typeof e.title === 'string' && (e.title.includes('[ของแถม]') || e.title.includes('[Freebie]')))
        ? 'FREEBIE_GIFT'
        : e.category,
  }));

  return NextResponse.json(normalized);
}

// POST: create expense with optional stock_lot
export async function POST(request: NextRequest) {
  try {
    const auth = await requireShopSession({ requireActivePlan: true });
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, role } = auth.session;

    if (role !== 'owner') {
      return NextResponse.json({ error: 'เฉพาะเจ้าของร้านเท่านั้น' }, { status: 403 });
    }

    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
    }

    const { expense, createLot } = await request.json();
    if (!expense || !expense.title || !expense.total_amount) {
      return NextResponse.json({ error: 'Invalid expense data' }, { status: 400 });
    }

    const expensePayload = { ...expense, shop_id: shopId };

    // 1. Insert expense (with fallback for check constraint if FREEBIE_GIFT not yet in DB enum)
    let savedExpense = null;
    let { data: expData, error: expErr } = await supabaseAdmin
      .from('expenses')
      .insert([expensePayload])
      .select()
      .single();

    if (expErr && expensePayload.category === 'FREEBIE_GIFT' && (expErr.code === '23514' || expErr.message?.includes('category'))) {
      const fallbackExpense = {
        ...expensePayload,
        category: 'PACKAGING',
        title: expensePayload.title.startsWith('[ของแถม]') ? expensePayload.title : `[ของแถม] ${expensePayload.title}`,
      };
      const retryRes = await supabaseAdmin
        .from('expenses')
        .insert([fallbackExpense])
        .select()
        .single();
      expData = retryRes.data;
      expErr = retryRes.error;
    }

    if (expErr) {
      return NextResponse.json({ error: expErr.message }, { status: 400 });
    }
    savedExpense = expData;

    // 2. Insert stock_lot if requested
    let savedLot = null;
    if (createLot && createLot.lot_code) {
      const lotPayload = {
        shop_id: shopId,
        lot_code: createLot.lot_code,
        expense_id: savedExpense.id,
        total_cost: savedExpense.total_amount,
        total_weight_grams: createLot.total_weight_grams || null,
        item_count: createLot.item_count || 0,
        drive_lot_folder_url: createLot.drive_lot_folder_url || null,
        notes: createLot.notes || null,
      };

      const { data: lotData, error: lotErr } = await supabaseAdmin
        .from('stock_lots')
        .insert([lotPayload])
        .select()
        .single();

      if (!lotErr) {
        savedLot = lotData;
      } else {
        console.warn('Create lot warning:', lotErr);
      }
    }

    return NextResponse.json({ expense: savedExpense, lot: savedLot });
  } catch (err: any) {
    console.error('Create expense error:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}

// PATCH: update expense by id
export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, role } = auth.session;

    if (role !== 'owner') {
      return NextResponse.json({ error: 'เฉพาะเจ้าของร้านเท่านั้น' }, { status: 403 });
    }

    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');
    const body = await request.json();

    if (!id) {
      return NextResponse.json({ error: 'Missing expense ID' }, { status: 400 });
    }

    const allowedFields = [
      'expense_date',
      'category',
      'title',
      'vendor_name',
      'total_amount',
      'payment_method',
      'r2_receipt_url',
      'drive_doc_url',
      'notes',
    ];

    const updatePayload: Record<string, any> = {};
    for (const key of allowedFields) {
      if (key in body) updatePayload[key] = body[key];
    }

    const { data: updated, error } = await supabaseAdmin
      .from('expenses')
      .update(updatePayload)
      .eq('id', id)
      .eq('shop_id', shopId)
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json(updated);
  } catch (err: any) {
    console.error('Update expense error:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}

// DELETE: delete expense by id
export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, role } = auth.session;

    if (role !== 'owner') {
      return NextResponse.json({ error: 'เฉพาะเจ้าของร้านเท่านั้น' }, { status: 403 });
    }

    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json({ error: 'Missing expense ID' }, { status: 400 });
    }

    // 1. Check if any stock_lot is linked to this expense (scoped to shop)
    await supabaseAdmin
      .from('stock_lots')
      .update({ expense_id: null })
      .eq('expense_id', id)
      .eq('shop_id', shopId);

    // 2. Delete expense (scoped to shop)
    const { error } = await supabaseAdmin
      .from('expenses')
      .delete()
      .eq('id', id)
      .eq('shop_id', shopId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, deletedId: id });
  } catch (err: any) {
    console.error('Delete expense error:', err);
    return NextResponse.json({ error: err.message || 'Internal server error' }, { status: 500 });
  }
}
