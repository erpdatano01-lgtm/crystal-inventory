import { NextRequest, NextResponse } from 'next/server';
import { buildArucoSvgString, PrintableArucoDict } from '@/lib/arucoMarker';

const CV_SERVICE_URL = (process.env.CV_SERVICE_URL || 'http://127.0.0.1:8765').replace(/\/$/, '');

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const markerId = Math.max(0, Math.min(49, parseInt(searchParams.get('marker_id') || '0', 10) || 0));
  const rawDict = searchParams.get('dictionary') || 'DICT_4X4_50';
  const dictionary: PrintableArucoDict = rawDict === 'DICT_5X5_50' ? 'DICT_5X5_50' : 'DICT_4X4_50';
  const sizeMm = Math.max(10, Math.min(200, Number(searchParams.get('size_mm') || '30') || 30));
  const download = searchParams.get('download') === '1';

  try {
    const upstreamUrl = `${CV_SERVICE_URL}/marker/png?marker_id=${markerId}&dictionary=${dictionary}&size_mm=${sizeMm}`;
    const upstreamRes = await fetch(upstreamUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });

    if (upstreamRes.ok) {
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
    }
  } catch {
    // Fall through to self-contained SVG marker fallback (works on Vercel / offline)
  }

  const svg = buildArucoSvgString(dictionary, markerId, sizeMm);
  const filename = `crystal-aruco-${dictionary.toLowerCase()}-id${markerId}-${sizeMm}mm.svg`;
  const headers: Record<string, string> = {
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Cache-Control': 'public, max-age=3600',
  };
  if (download) {
    headers['Content-Disposition'] = `attachment; filename="${filename}"`;
  }
  return new NextResponse(svg, { status: 200, headers });
}
