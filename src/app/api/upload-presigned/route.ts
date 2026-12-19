import { NextRequest, NextResponse } from 'next/server';
import { getR2PresignedUploadUrl, isR2Configured, isValidR2Folder } from '@/lib/r2';
import { getErrorMessage } from '@/lib/errorUtils';
import { requireShopSession } from '@/lib/authContext';

export const runtime = 'nodejs';

const MAX_PRESIGNED_BYTES = 100 * 1024 * 1024; // 100 MB (covers videos too)
const ALLOWED_PRESIGNED_MIME_TYPES = new Set([
  'image/webp',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/gif',
  'image/heic',
  'image/heif',
  'video/mp4',
  'video/quicktime',
  'video/webm',
]);

export async function POST(request: NextRequest) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId } = auth.session;

    if (!isR2Configured) {
      return NextResponse.json(
        { error: 'Cloudflare R2 is not configured in environment variables' },
        { status: 400 }
      );
    }

    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 });
    }

    const fileName = typeof body?.fileName === 'string' ? body.fileName.trim() : '';
    const folder = body?.folder ?? 'products';
    const sku = typeof body?.sku === 'string' ? body.sku.trim() : undefined;
    const rawContentType =
      typeof body?.contentType === 'string' ? body.contentType.toLowerCase().trim() : 'image/webp';
    // Strip codec parameters like "video/webm;codecs=vp9" -> "video/webm"
    const contentType = rawContentType.split(';')[0].trim() || 'image/webp';
    const fileSize = body?.fileSize !== undefined ? Number(body.fileSize) : undefined;

    if (!fileName) {
      return NextResponse.json({ error: 'fileName is required' }, { status: 400 });
    }

    if (!isValidR2Folder(folder)) {
      return NextResponse.json({ error: 'Invalid upload folder' }, { status: 400 });
    }

    if (!ALLOWED_PRESIGNED_MIME_TYPES.has(contentType)) {
      return NextResponse.json(
        { error: `ไม่รองรับชนิดไฟล์ ${contentType}` },
        { status: 400 }
      );
    }

    if (fileSize !== undefined && (!Number.isFinite(fileSize) || fileSize < 0 || fileSize > MAX_PRESIGNED_BYTES)) {
      return NextResponse.json(
        { error: 'ขนาดไฟล์เกินขีดจำกัดที่อนุญาต (สูงสุด 100 MB)' },
        { status: 413 }
      );
    }

    const result = await getR2PresignedUploadUrl(
      fileName,
      folder,
      sku,
      contentType,
      3600,
      shopId
    );

    return NextResponse.json({
      ...result,
      publicUrl: result.publicFileUrl,
      contentType,
    });
  } catch (error: unknown) {
    console.error('Presigned URL error:', error);
    return NextResponse.json(
      { error: getErrorMessage(error, 'Failed to generate presigned URL') },
      { status: 500 }
    );
  }
}
