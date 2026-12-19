import { NextRequest, NextResponse } from 'next/server';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { r2Client, bucketName, isR2Configured } from '@/lib/r2';
import { requireShopSession } from '@/lib/authContext';
import { getErrorMessage } from '@/lib/errorUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface BillingRequestItem {
  id: string;
  shopId: string;
  shopName: string;
  userEmail: string | null;
  plan: string;
  billingCycle: 'monthly' | 'yearly';
  amount: number;
  slipUrl: string | null;
  note: string;
  status: 'PENDING_REVIEW' | 'APPROVED';
  createdAt: string;
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { ctx, shopId } = auth.session;

    const body = await request.json();
    const plan = String(body?.plan || 'pro').trim();
    const billingCycle = body?.billingCycle === 'yearly' ? 'yearly' : 'monthly';
    const amount = Number(body?.amount) || 0;
    const slipUrl = body?.slipUrl ? String(body.slipUrl).trim() : null;
    const note = body?.note ? String(body.note).trim() : '';

    if (amount <= 0) {
      return NextResponse.json({ error: 'ยอดชำระไม่ถูกต้อง' }, { status: 400 });
    }

    const item: BillingRequestItem = {
      id: `BILL-${Date.now().toString(36).toUpperCase()}`,
      shopId,
      shopName: ctx.shop?.name || shopId,
      userEmail: ctx.userEmail,
      plan,
      billingCycle,
      amount,
      slipUrl,
      note,
      status: 'PENDING_REVIEW',
      createdAt: new Date().toISOString(),
    };

    if (isR2Configured && r2Client) {
      const key = `shops/${shopId}/billing-requests.json`;
      let existing: BillingRequestItem[] = [];
      try {
        const res = await r2Client.send(
          new GetObjectCommand({ Bucket: bucketName, Key: key })
        );
        const raw = await res.Body?.transformToString();
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) existing = parsed;
        }
      } catch {
        // First billing request for this shop
      }

      await r2Client.send(
        new PutObjectCommand({
          Bucket: bucketName,
          Key: key,
          Body: JSON.stringify([item, ...existing], null, 2),
          ContentType: 'application/json',
        })
      );
    }

    return NextResponse.json({
      success: true,
      request: item,
      message: 'ส่งหลักฐานแจ้งโอนเรียบร้อยแล้ว ทีมงานจะตรวจสอบและเปิดใช้งานแพ็กเกจให้ภายใน 15 นาที',
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, 'ไม่สามารถส่งคำขออัปเกรดแพ็กเกจได้') },
      { status: 500 }
    );
  }
}
