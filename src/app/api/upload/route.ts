import { NextRequest, NextResponse } from 'next/server';
import { uploadToR2, isR2Configured, isValidR2Folder } from '@/lib/r2';
import { getErrorMessage } from '@/lib/errorUtils';
import { requireShopSession } from '@/lib/authContext';

export const runtime = 'nodejs';

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_UPLOAD_MIME_TYPES = new Set([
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

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const rawFolder = formData.get('folder');
    const folder = rawFolder ? rawFolder : 'products';
    const sku = (formData.get('sku') as string) || undefined;

    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 });
    }

    if (!isValidR2Folder(folder)) {
      return NextResponse.json({ error: 'Invalid upload folder' }, { status: 400 });
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { error: 'ไฟล์มีขนาดใหญ่เกิน 10 MB' },
        { status: 413 }
      );
    }

    const rawContentType = (file.type || 'image/webp').toLowerCase().trim();
    const contentType = rawContentType.split(';')[0].trim() || 'image/webp';
    if (!ALLOWED_UPLOAD_MIME_TYPES.has(contentType)) {
      return NextResponse.json(
        { error: `ไม่รองรับชนิดไฟล์ ${contentType}` },
        { status: 400 }
      );
    }

    const fileName = file.name || `img_${Date.now()}.webp`;

    // If R2 is not configured, fall back to Data URL for instant local demo mode
    if (!isR2Configured) {
      const bytes = await file.arrayBuffer();
      const base64 = Buffer.from(bytes).toString('base64');
      const dataUrl = `data:${contentType};base64,${base64}`;

      return NextResponse.json({
        url: dataUrl,
        fileName,
        storage: 'local_demo',
        message: 'R2 not configured. Local data URL preview used.',
      });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const publicUrl = await uploadToR2(buffer, fileName, folder, sku, contentType, shopId);

    return NextResponse.json({
      url: publicUrl,
      fileName,
      storage: 'cloudflare_r2',
    });
  } catch (error: unknown) {
    console.error('Upload error:', error);
    return NextResponse.json(
      { error: getErrorMessage(error, 'Failed to upload image') },
      { status: 500 }
    );
  }
}
