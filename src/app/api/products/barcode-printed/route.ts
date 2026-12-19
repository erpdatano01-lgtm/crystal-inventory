import { NextRequest, NextResponse } from 'next/server';
import {
  loadBarcodePrintStore,
  markProductsBarcodePrinted,
} from '@/lib/barcodePrintStore';
import { requireShopSession } from '@/lib/authContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId } = auth.session;

    const store = await loadBarcodePrintStore(shopId);
    return NextResponse.json({
      printed: store.printed,
      updatedAt: store.updatedAt,
    });
  } catch (err: any) {
    console.error('GET /api/products/barcode-printed error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to load barcode print status' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId } = auth.session;

    const body = await request.json();
    const productIds = Array.isArray(body?.productIds)
      ? body.productIds.filter((id: unknown): id is string => typeof id === 'string' && id.length > 0)
      : [];

    if (productIds.length === 0) {
      return NextResponse.json(
        { error: 'productIds array is required' },
        { status: 400 }
      );
    }

    const printed = body?.printed !== false;
    const saved = await markProductsBarcodePrinted(productIds, printed, shopId);

    return NextResponse.json({
      success: true,
      printed: saved.printed,
      updatedAt: saved.updatedAt,
    });
  } catch (err: any) {
    console.error('POST /api/products/barcode-printed error:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to update barcode print status' },
      { status: 500 }
    );
  }
}
