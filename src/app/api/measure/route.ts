import { NextRequest, NextResponse } from 'next/server';

const CV_SERVICE_URL = (process.env.CV_SERVICE_URL || 'http://127.0.0.1:8765').replace(/\/$/, '');

export const maxDuration = 60;

export async function GET() {
  try {
    const res = await fetch(`${CV_SERVICE_URL}/health`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      return NextResponse.json({ online: false }, { status: 200 });
    }
    const data = await res.json();
    return NextResponse.json({ online: true, ...data }, { status: 200 });
  } catch {
    return NextResponse.json({ online: false }, { status: 200 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const formData = await request.formData();

    const upstreamRes = await fetch(`${CV_SERVICE_URL}/measure`, {
      method: 'POST',
      body: formData,
      signal: AbortSignal.timeout(55000),
    });

    const contentType = upstreamRes.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payload = await upstreamRes.json();
      return NextResponse.json(payload, { status: upstreamRes.status });
    }

    const text = await upstreamRes.text();
    return NextResponse.json(
      { calibrated: false, error: text || 'CV Service error' },
      { status: upstreamRes.status || 500 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json(
      {
        calibrated: false,
        error: `ไม่สามารถเชื่อมต่อ CV Engine (${CV_SERVICE_URL}) ได้ กรุณาตรวจสอบว่ารัน Python CV Service แล้ว (${message})`,
      },
      { status: 503 }
    );
  }
}
