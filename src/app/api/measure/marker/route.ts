import { NextRequest, NextResponse } from 'next/server';

const CV_SERVICE_URL = (process.env.CV_SERVICE_URL || 'http://127.0.0.1:8765').replace(/\/$/, '');

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const markerId = searchParams.get('marker_id') || '0';
    const dictionary = searchParams.get('dictionary') || 'DICT_4X4_50';
    const sizeMm = searchParams.get('size_mm') || '30';
    const download = searchParams.get('download') === '1';

    const upstreamUrl = `${CV_SERVICE_URL}/marker/png?marker_id=${encodeURIComponent(
      markerId
    )}&dictionary=${encodeURIComponent(dictionary)}&size_mm=${encodeURIComponent(sizeMm)}`;

    const upstreamRes = await fetch(upstreamUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    });

    if (!upstreamRes.ok) {
      return NextResponse.json({ error: 'ไม่สามารถสร้างภาพ ArUco Marker ได้' }, { status: upstreamRes.status });
    }

    const bytes = await upstreamRes.arrayBuffer();
    const filename = `crystal-aruco-${dictionary.toLowerCase()}-id${markerId}-${sizeMm}mm.png`;

    const headers: Record<string, string> = {
      'Content-Type': 'image/png',
      'Cache-Control': 'no-store',
    };
    if (download) {
      headers['Content-Disposition'] = `attachment; filename="${filename}"`;
    }

    return new NextResponse(bytes, { status: 200, headers });
  } catch {
    return NextResponse.json({ error: 'CV Engine ไม่พร้อมใช้งาน' }, { status: 503 });
  }
}
