import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';
import {
  ReceiptIntakeRequestSchema,
  calculateRestockUnitCost,
  round2,
} from '@/lib/receiptIntake';
import { getErrorMessage } from '@/lib/errorUtils';
import { requireShopSession } from '@/lib/authContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function POST(request: NextRequest) {
  try {
    const auth = await requireShopSession({ requireActivePlan: true });
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, role } = auth.session;

    if (role !== 'owner') {
      return NextResponse.json({ error: 'เฉพาะเจ้าของร้านเท่านั้น' }, { status: 403 });
    }

    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json(
        { error: 'Supabase admin not configured' },
        { status: 503 }
      );
    }

    const rawBody = await request.json();
    const parsed = ReceiptIntakeRequestSchema.safeParse(rawBody);

    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      return NextResponse.json(
        {
          error: firstIssue?.message || 'ข้อมูลแบบฟอร์มไม่ถูกต้อง กรุณาตรวจสอบอีกครั้ง',
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const { expense, createLot, items } = parsed.data;

    // ------------------------------------------------------------------
    // 1. Pre-flight validation BEFORE inserting anything (prevent partial writes)
    // ------------------------------------------------------------------
    const createItems = items.filter((it) => it.mode === 'CREATE');
    const restockItems = items.filter((it) => it.mode === 'RESTOCK');
    const expenseOnlyCount = items.filter((it) => it.mode === 'EXPENSE_ONLY').length;

    // 1a. Check duplicate SKUs within the payload itself
    const seenSkus = new Set<string>();
    for (const item of createItems) {
      const upperSku = item.sku.trim().toUpperCase();
      if (seenSkus.has(upperSku)) {
        return NextResponse.json(
          { error: `รหัส SKU "${item.sku}" ซ้ำกันในรายการบิลเดียวกัน กรุณาแก้ให้ไม่ซ้ำกัน` },
          { status: 400 }
        );
      }
      seenSkus.add(upperSku);
    }

    // 1b. Check duplicate SKUs against existing DB products in this shop
    if (createItems.length > 0) {
      const { data: existingProducts, error: skuCheckErr } = await supabaseAdmin
        .from('products')
        .select('id, sku, name')
        .eq('shop_id', shopId);

      if (skuCheckErr) {
        return NextResponse.json({ error: skuCheckErr.message }, { status: 500 });
      }

      const existingMap = new Map<string, string>();
      for (const p of existingProducts || []) {
        if (p.sku) existingMap.set(String(p.sku).toUpperCase(), String(p.name || p.sku));
      }

      for (const item of createItems) {
        const dupName = existingMap.get(item.sku.trim().toUpperCase());
        if (dupName) {
          return NextResponse.json(
            {
              error: `รหัส SKU "${item.sku}" ซ้ำกับสินค้า "${dupName}" ที่มีอยู่ในคลังแล้ว (หากซื้อซ้ำให้สลับเป็นโหมด "เติมสต็อก SKU เดิม")`,
            },
            { status: 400 }
          );
        }
      }
    }

    // 1c. Verify all RESTOCK product IDs exist and fetch current qty/cost
    const restockTargetMap = new Map<
      string,
      { id: string; sku: string; name: string; qty_on_hand: number; cost_price: number; status: string }
    >();

    if (restockItems.length > 0) {
      const targetIds = Array.from(
        new Set(restockItems.map((it) => it.existing_product_id!).filter(Boolean))
      );

      const { data: foundTargets, error: targetErr } = await supabaseAdmin
        .from('products')
        .select('id, sku, name, qty_on_hand, cost_price, status')
        .eq('shop_id', shopId)
        .in('id', targetIds);

      if (targetErr) {
        return NextResponse.json({ error: targetErr.message }, { status: 500 });
      }

      for (const row of foundTargets || []) {
        restockTargetMap.set(row.id, {
          id: row.id,
          sku: row.sku,
          name: row.name,
          qty_on_hand: Number(row.qty_on_hand) || 0,
          cost_price: Number(row.cost_price) || 0,
          status: row.status || 'AVAILABLE',
        });
      }

      for (const item of restockItems) {
        if (!item.existing_product_id || !restockTargetMap.has(item.existing_product_id)) {
          return NextResponse.json(
            { error: `ไม่พบสินค้าเดิมในคลังสำหรับรายการ "${item.name}"` },
            { status: 400 }
          );
        }
      }
    }

    // ------------------------------------------------------------------
    // 2. Insert Expense record (with FREEBIE_GIFT constraint fallback)
    // ------------------------------------------------------------------
    const receiptSummaryNote = items.length > 0
      ? `รับเข้าสต็อก ${createItems.length} รายการใหม่, เติมสต็อก ${restockItems.length} รายการ`
      : null;

    const mergedNotes = [expense.notes?.trim(), receiptSummaryNote]
      .filter(Boolean)
      .join(' | ') || null;

    const expensePayload = {
      shop_id: shopId,
      expense_date: expense.expense_date,
      category: expense.category,
      title: expense.title,
      vendor_name: expense.vendor_name || null,
      total_amount: round2(expense.total_amount),
      payment_method: expense.payment_method || null,
      r2_receipt_url:
        expense.receipt_urls.length > 0 ? expense.receipt_urls.join(',') : null,
      drive_doc_url: expense.drive_doc_url || null,
      notes: mergedNotes,
    };

    let { data: expData, error: expErr } = await supabaseAdmin
      .from('expenses')
      .insert([expensePayload])
      .select()
      .single();

    if (
      expErr &&
      expensePayload.category === 'FREEBIE_GIFT' &&
      (expErr.code === '23514' || expErr.message?.includes('category'))
    ) {
      const fallbackExpense = {
        ...expensePayload,
        category: 'PACKAGING',
        title: expensePayload.title.startsWith('[ของแถม]')
          ? expensePayload.title
          : `[ของแถม] ${expensePayload.title}`,
      };
      const retryRes = await supabaseAdmin
        .from('expenses')
        .insert([fallbackExpense])
        .select()
        .single();
      expData = retryRes.data;
      expErr = retryRes.error;
    }

    if (expErr || !expData) {
      return NextResponse.json(
        { error: expErr?.message || 'ไม่สามารถบันทึกค่าใช้จ่ายได้' },
        { status: 400 }
      );
    }
    const savedExpense: Record<string, unknown> = expData;

    // ------------------------------------------------------------------
    // 3. Optional Stock Lot creation (for STOCK_LOT category)
    // ------------------------------------------------------------------
    let savedLot: Record<string, unknown> | null = null;
    const warnings: string[] = [];

    if (expense.category === 'STOCK_LOT' && createLot?.lot_code) {
      const totalPiecesInLot = items
        .filter((it) => it.mode !== 'EXPENSE_ONLY')
        .reduce((s, it) => s + it.pack_qty * it.pieces_per_pack, 0);

      const { data: lotData, error: lotErr } = await supabaseAdmin
        .from('stock_lots')
        .insert([
          {
            shop_id: shopId,
            lot_code: createLot.lot_code,
            expense_id: savedExpense.id,
            total_cost: round2(expense.total_amount),
            total_weight_grams: createLot.total_weight_grams ?? null,
            item_count: totalPiecesInLot,
            notes: createLot.notes || null,
          },
        ])
        .select()
        .single();

      if (lotErr) {
        warnings.push(`ไม่สามารถสร้าง Lot "${createLot.lot_code}": ${lotErr.message}`);
      } else {
        savedLot = lotData;
      }
    }

    // ------------------------------------------------------------------
    // 4. Create new countable products
    // ------------------------------------------------------------------
    const createdProducts: Record<string, unknown>[] = [];
    const receiptRefLabel = [
      expense.vendor_name || 'บิลซื้อเข้า',
      expense.expense_date,
    ]
      .filter(Boolean)
      .join(' • ');

    for (const item of createItems) {
      const totalPieces = Math.max(1, item.pack_qty * item.pieces_per_pack);
      const cleanSku = item.sku.trim().toUpperCase();
      const isFreebie =
        item.warehouse === 'GIFT_NON_STONE' ||
        item.warehouse === 'STONE_FREEBIE' ||
        cleanSku.startsWith('GIFT');

      const gradeOrigin = [
        item.grade_origin?.trim(),
        receiptRefLabel ? `บิล: ${receiptRefLabel}` : null,
      ]
        .filter(Boolean)
        .join(' | ');

      const productPayload: Record<string, unknown> = {
        shop_id: shopId,
        sku: cleanSku,
        lot_id: savedLot ? savedLot.id : null,
        name: item.name.trim(),
        stone_type: item.stone_type.trim(),
        item_type: 'BULK',
        is_freebie: isFreebie,
        weight_grams: null,
        dimensions:
          item.pieces_per_pack > 1
            ? `${item.pack_qty} แพ็ค × ${item.pieces_per_pack} ชิ้น`
            : null,
        grade_origin: gradeOrigin || null,
        cost_price: round2(item.net_unit_cost),
        selling_price: isFreebie ? 0 : round2(item.selling_price || 0),
        min_price: null,
        qty_on_hand: totalPieces,
        status: 'AVAILABLE',
        r2_thumbnail_url: item.r2_thumbnail_url || null,
        r2_gallery_urls: expense.receipt_urls,
        drive_media_folder_url: null,
        drive_video_url: null,
        storage_location: item.storage_location || null,
      };

      let insertedProduct: Record<string, unknown> | null = null;
      const { data: prodData, error: prodErr } = await supabaseAdmin
        .from('products')
        .insert([productPayload])
        .select()
        .single();

      if (prodErr) {
        if (prodErr.code === '42703' || prodErr.message?.includes('is_freebie')) {
          delete productPayload.is_freebie;
          if (
            isFreebie &&
            !String(productPayload.grade_origin || '').includes('[FREEBIE]')
          ) {
            productPayload.grade_origin = [productPayload.grade_origin, '[FREEBIE]']
              .filter(Boolean)
              .join(' ');
          }
          const retryRes = await supabaseAdmin
            .from('products')
            .insert([productPayload])
            .select()
            .single();

          if (retryRes.error || !retryRes.data) {
            warnings.push(`เพิ่ม SKU "${cleanSku}" ไม่สำเร็จ: ${retryRes.error?.message}`);
            continue;
          }
          insertedProduct = retryRes.data;
        } else {
          warnings.push(`เพิ่ม SKU "${cleanSku}" ไม่สำเร็จ: ${prodErr.message}`);
          continue;
        }
      } else {
        insertedProduct = prodData;
      }

      if (insertedProduct) {
        createdProducts.push(insertedProduct);

        const { error: movErr } = await supabaseAdmin.from('stock_movements').insert([
          {
            shop_id: shopId,
            product_id: insertedProduct.id,
            change_qty: totalPieces,
            reason: 'INITIAL_STOCK',
            note: `รับเข้าจากบิล "${expense.title}" (+${totalPieces} ชิ้น @ ฿${round2(item.net_unit_cost)})`,
          },
        ]);
        if (movErr) {
          warnings.push(`บันทึก stock_movement ของ ${cleanSku} ไม่สำเร็จ: ${movErr.message}`);
        }
      }
    }

    // ------------------------------------------------------------------
    // 5. Restock existing countable products (with weighted avg cost)
    // ------------------------------------------------------------------
    const restockedProducts: Array<{
      id: string;
      sku: string;
      name: string;
      previous_qty: number;
      added_qty: number;
      new_qty: number;
      previous_cost: number;
      new_cost: number;
    }> = [];

    for (const item of restockItems) {
      const target = restockTargetMap.get(item.existing_product_id!);
      if (!target) continue;

      const prevQty = target.qty_on_hand;
      const prevCost = target.cost_price;
      const addedPieces = Math.max(1, item.pack_qty * item.pieces_per_pack);
      const newQty = prevQty + addedPieces;
      const newCost = calculateRestockUnitCost(
        prevQty,
        prevCost,
        addedPieces,
        item.net_unit_cost,
        item.restock_cost_strategy || 'WEIGHTED_AVG'
      );
      const nextStatus =
        target.status === 'SOLD' && newQty > 0 ? 'AVAILABLE' : target.status;

      const { error: updErr } = await supabaseAdmin
        .from('products')
        .update({
          qty_on_hand: newQty,
          cost_price: newCost,
          status: nextStatus,
          updated_at: new Date().toISOString(),
        })
        .eq('id', target.id)
        .eq('shop_id', shopId);

      if (updErr) {
        warnings.push(`เติมสต็อก "${target.sku}" ไม่สำเร็จ: ${updErr.message}`);
        continue;
      }

      // Keep local snapshot synced in case same SKU appears twice in one bill
      target.qty_on_hand = newQty;
      target.cost_price = newCost;
      target.status = nextStatus;

      await supabaseAdmin.from('stock_movements').insert([
        {
          shop_id: shopId,
          product_id: target.id,
          change_qty: addedPieces,
          reason: 'INITIAL_STOCK',
          note: `เติมสต็อกจากบิล "${expense.title}" (+${addedPieces} ชิ้น @ ฿${round2(item.net_unit_cost)} → ทุนใหม่ ฿${newCost})`,
        },
      ]);

      restockedProducts.push({
        id: target.id,
        sku: target.sku,
        name: target.name,
        previous_qty: prevQty,
        added_qty: addedPieces,
        new_qty: newQty,
        previous_cost: prevCost,
        new_cost: newCost,
      });
    }

    return NextResponse.json({
      expense: savedExpense,
      lot: savedLot,
      createdProducts,
      restockedProducts,
      expenseOnlyCount,
      warnings,
    });
  } catch (err: unknown) {
    console.error('Receipt intake error:', err);
    return NextResponse.json(
      { error: getErrorMessage(err, 'Internal server error') },
      { status: 500 }
    );
  }
}
