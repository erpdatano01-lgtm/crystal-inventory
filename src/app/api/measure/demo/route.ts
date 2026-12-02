import { NextRequest, NextResponse } from 'next/server';

const CV_SERVICE_URL = (process.env.CV_SERVICE_URL || 'http://127.0.0.1:8765').replace(/\/$/, '');

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const markerSizeMm = searchParams.get('marker_size_mm') || '30';
    const dictionary = searchParams.get('dictionary') || 'DICT_4X4_50';

    const upstreamUrl = `${CV_SERVICE_URL}/demo-sample?marker_size_mm=${encodeURIComponent(
      markerSizeMm
    )}&dictionary=${encodeURIComponent(dictionary)}`;

    const upstreamRes = await fetch(upstreamUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });

    if (!upstreamRes.ok) {
      return NextResponse.json({ error: 'ไม่สามารถสร้างภาพตัวอย่างได้' }, { status: upstreamRes.status });
    }

    const bytes = await upstreamRes.arrayBuffer();
    return new NextResponse(bytes, {
      status: 200,
      headers: {
        'Content-Type': 'image/jpeg',
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'CV Engine ไม่พร้อมใช้งาน' }, { status: 503 });
  }
}
