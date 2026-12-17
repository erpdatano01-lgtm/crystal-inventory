import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';

function isAllowedImageHost(targetUrl: URL): boolean {
  if (targetUrl.protocol !== 'https:' && targetUrl.protocol !== 'http:') {
    return false;
  }

  const host = targetUrl.hostname.toLowerCase();
  const configuredR2 = process.env.NEXT_PUBLIC_R2_PUBLIC_URL;
  if (configuredR2) {
    try {
      const r2Host = new URL(configuredR2).hostname.toLowerCase();
      if (host === r2Host) return true;
    } catch {
      // Ignore invalid env URL
    }
  }

  return (
    host.endsWith('.r2.dev') ||
    host.endsWith('.supabase.co') ||
    host.endsWith('.supabase.in')
  );
}

export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get('url');
  if (!rawUrl) {
    return NextResponse.json({ error: 'Missing url parameter' }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: 'Invalid url parameter' }, { status: 400 });
  }

  if (!isAllowedImageHost(parsed)) {
    return NextResponse.json({ error: 'Host not allowed' }, { status: 403 });
  }

  try {
    const upstream = await fetch(parsed.toString(), { cache: 'no-store' });
    if (!upstream.ok) {
      return NextResponse.json(
        { error: `Failed to fetch image (${upstream.status})` },
        { status: upstream.status }
      );
    }

    const contentType = upstream.headers.get('content-type') || 'image/webp';
    if (!contentType.startsWith('image/')) {
      return NextResponse.json({ error: 'Upstream is not an image' }, { status: 400 });
    }

    const buffer = await upstream.arrayBuffer();
    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=300',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Failed to load remote image' }, { status: 502 });
  }
}
