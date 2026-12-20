import { NextRequest, NextResponse } from 'next/server';
import { deleteFromR2, isR2Configured } from '@/lib/r2';
import { getErrorMessage } from '@/lib/errorUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * DELETE /api/packing/video
 * Deletes an actual packing video object from Cloudflare R2 to free storage quota.
 * Strictly restricted to keys under `packing/` so no product images or receipts can be deleted.
 */
export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const videoUrl = typeof body?.videoUrl === 'string' ? body.videoUrl.trim() : '';

    if (!videoUrl || !videoUrl.startsWith('http')) {
      return NextResponse.json({ success: true, deletedFromR2: false });
    }

    // Ensure the URL path strictly belongs to the `packing/` folder before deleting
    let pathName = '';
    try {
      pathName = new URL(videoUrl).pathname.replace(/^\/+/, '');
    } catch {
      return NextResponse.json({ error: 'Invalid videoUrl' }, { status: 400 });
    }

    if (!pathName.startsWith('packing/') && !/^shops\/[^/]+\/packing\//.test(pathName)) {
      return NextResponse.json(
        { error: 'Only packing/ video objects can be deleted through this endpoint' },
        { status: 400 }
      );
    }

    if (!isR2Configured) {
      return NextResponse.json({ success: true, deletedFromR2: false });
    }

    const deleted = await deleteFromR2(videoUrl);
    return NextResponse.json({ success: true, deletedFromR2: deleted });
  } catch (err: unknown) {
    console.error('DELETE /api/packing/video error:', err);
    return NextResponse.json(
      { error: getErrorMessage(err, 'Failed to delete packing video from R2') },
      { status: 500 }
    );
  }
}
