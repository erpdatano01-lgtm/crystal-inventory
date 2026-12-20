import { NextRequest, NextResponse } from 'next/server';
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { requireShopSession } from '@/lib/authContext';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';
import { r2Client, bucketName, isR2Configured, deleteFromR2 } from '@/lib/r2';
import { DEFAULT_SHOP_ID, DEFAULT_SHOP_PREFERENCES } from '@/lib/shopConstants';
import { getPlanStorageQuota } from '@/lib/planConfig';
import { getErrorMessage } from '@/lib/errorUtils';
import { Shop } from '@/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function isPackingVideoUrl(videoUrl: string): boolean {
  try {
    const pathName = new URL(videoUrl).pathname.replace(/^\/+/, '');
    return pathName.startsWith('packing/') || /^shops\/[^/]+\/packing\//.test(pathName);
  } catch {
    return false;
  }
}

async function computeShopR2UsageBytes(shopId: string): Promise<number> {
  if (!isR2Configured || !r2Client) return 0;

  const prefixes =
    shopId === DEFAULT_SHOP_ID
      ? [`shops/${shopId}/`, 'products/', 'packing/', 'receipts/']
      : [`shops/${shopId}/`];

  let totalBytes = 0;

  for (const Prefix of prefixes) {
    let continuationToken: string | undefined;
    do {
      const res = await r2Client.send(
        new ListObjectsV2Command({
          Bucket: bucketName,
          Prefix,
          ContinuationToken: continuationToken,
          MaxKeys: 1000,
        })
      );
      for (const obj of res.Contents || []) {
        totalBytes += obj.Size || 0;
      }
      continuationToken = res.IsTruncated ? res.NextContinuationToken : undefined;
    } while (continuationToken);
  }

  return totalBytes;
}

async function resolveShopRetentionDays(shopId: string, fallbackDays: number): Promise<number> {
  if (!isSupabaseAdminConfigured || !supabaseAdmin) return fallbackDays;
  const { data } = await supabaseAdmin
    .from('shop_settings')
    .select('preferences')
    .eq('shop_id', shopId)
    .maybeSingle();

  const raw = (data?.preferences as Record<string, unknown> | null)?.packingVideoRetentionDays;
  if (raw !== undefined && Number.isFinite(Number(raw))) {
    return Math.max(0, Math.min(365, Math.round(Number(raw))));
  }
  return fallbackDays;
}

async function cleanupExpiredPackingClipsForShop(
  shopId: string,
  retentionDays: number
): Promise<{ deletedCount: number; skippedCount: number }> {
  if (retentionDays <= 0 || !isSupabaseAdminConfigured || !supabaseAdmin) {
    return { deletedCount: 0, skippedCount: 0 };
  }

  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;

  const { data: ordersWithClips, error } = await supabaseAdmin
    .from('orders')
    .select('id, packing_video_url, packed_at, created_at')
    .eq('shop_id', shopId)
    .not('packing_video_url', 'is', null)
    .limit(1000);

  if (error || !ordersWithClips) {
    return { deletedCount: 0, skippedCount: 0 };
  }

  const expiredIds: string[] = [];
  let skippedCount = 0;

  for (const row of ordersWithClips) {
    const url = typeof row.packing_video_url === 'string' ? row.packing_video_url.trim() : '';
    if (!url || !url.startsWith('http')) continue;

    const timestampStr = row.packed_at || row.created_at;
    const ts = timestampStr ? Date.parse(timestampStr) : NaN;
    if (Number.isNaN(ts) || ts >= cutoffMs) continue;

    if (!isPackingVideoUrl(url)) {
      skippedCount++;
      continue;
    }

    if (isR2Configured) {
      await deleteFromR2(url).catch((e) => {
        console.warn('Auto-cleanup R2 delete failed:', url, e);
      });
    }
    expiredIds.push(row.id);
  }

  if (expiredIds.length > 0) {
    await supabaseAdmin
      .from('orders')
      .update({ packing_video_url: null })
      .eq('shop_id', shopId)
      .in('id', expiredIds);
  }

  return { deletedCount: expiredIds.length, skippedCount };
}

/**
 * GET /api/packing/cleanup
 * Returns storage usage vs plan quota and count of expired packing clips.
 */
export async function GET() {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, ctx } = auth.session;

    const quota = getPlanStorageQuota(ctx.shop?.plan);
    const defaultRetention =
      DEFAULT_SHOP_PREFERENCES.packingVideoRetentionDays ?? quota.defaultRetentionDays;
    const retentionDays = await resolveShopRetentionDays(shopId, defaultRetention);

    const [storageUsedBytes, clipsRes] = await Promise.all([
      computeShopR2UsageBytes(shopId).catch(() => 0),
      isSupabaseAdminConfigured && supabaseAdmin
        ? supabaseAdmin
            .from('orders')
            .select('id, packing_video_url, packed_at, created_at')
            .eq('shop_id', shopId)
            .not('packing_video_url', 'is', null)
            .limit(1000)
        : Promise.resolve({ data: [] as Array<Record<string, string | null>> }),
    ]);

    const clips = clipsRes.data || [];
    const cutoffMs = retentionDays > 0 ? Date.now() - retentionDays * 24 * 60 * 60 * 1000 : 0;
    let expiredClips = 0;

    if (retentionDays > 0) {
      for (const row of clips) {
        const ts = Date.parse((row.packed_at || row.created_at || '') as string);
        if (!Number.isNaN(ts) && ts < cutoffMs) {
          expiredClips++;
        }
      }
    }

    const storageUsedMb = Math.round((storageUsedBytes / (1024 * 1024)) * 10) / 10;

    return NextResponse.json({
      retentionDays,
      totalClips: clips.length,
      expiredClips,
      storageUsedBytes,
      storageUsedMb,
      quotaMb: quota.quotaMb,
      quotaLabel: quota.label,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, 'Failed to load storage & cleanup status') },
      { status: 500 }
    );
  }
}

/**
 * POST /api/packing/cleanup
 * Deletes expired packing clips from R2 and clears `packing_video_url` on orders.
 * Supports both authenticated shop calls and Vercel Cron (`CRON_SECRET`).
 */
export async function POST(request: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    const authHeader = request.headers.get('authorization');
    const isCron = Boolean(cronSecret && authHeader === `Bearer ${cronSecret}`);

    if (isCron) {
      if (!isSupabaseAdminConfigured || !supabaseAdmin) {
        return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
      }
      const { data: shops } = await supabaseAdmin
        .from('shops')
        .select('id, plan')
        .eq('is_active', true);

      let totalDeleted = 0;
      for (const s of (shops || []) as Pick<Shop, 'id' | 'plan'>[]) {
        const quota = getPlanStorageQuota(s.plan);
        const retentionDays = await resolveShopRetentionDays(
          s.id,
          DEFAULT_SHOP_PREFERENCES.packingVideoRetentionDays ?? quota.defaultRetentionDays
        );
        const result = await cleanupExpiredPackingClipsForShop(s.id, retentionDays);
        totalDeleted += result.deletedCount;
      }
      return NextResponse.json({ mode: 'cron', totalDeleted });
    }

    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, ctx } = auth.session;

    const body = await request.json().catch(() => ({}));
    const quota = getPlanStorageQuota(ctx.shop?.plan);
    const defaultRetention =
      DEFAULT_SHOP_PREFERENCES.packingVideoRetentionDays ?? quota.defaultRetentionDays;

    const retentionDays =
      body?.retentionDays !== undefined && Number.isFinite(Number(body.retentionDays))
        ? Math.max(0, Math.min(365, Math.round(Number(body.retentionDays))))
        : await resolveShopRetentionDays(shopId, defaultRetention);

    const { deletedCount, skippedCount } = await cleanupExpiredPackingClipsForShop(
      shopId,
      retentionDays
    );

    return NextResponse.json({
      success: true,
      deletedCount,
      skippedCount,
      retentionDays,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: getErrorMessage(err, 'Failed to cleanup expired packing clips') },
      { status: 500 }
    );
  }
}
