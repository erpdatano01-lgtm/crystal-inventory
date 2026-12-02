import { NextRequest, NextResponse } from 'next/server';

const CV_SERVICE_URL = (process.env.CV_SERVICE_URL || 'http://127.0.0.1:8765').replace(/\/$/, '');

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();
    const upstreamRes = await fetch(`${CV_SERVICE_URL}/segment-point`, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(30000),
    });
    const data = await upstreamRes.json();
    return NextResponse.json(data, { status: upstreamRes.status });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json(
      { found: false, error: `ไม่สามารถเชื่อมต่อ CV Engine ได้ (${message})` },
      { status: 503 }
    );
  }
}
