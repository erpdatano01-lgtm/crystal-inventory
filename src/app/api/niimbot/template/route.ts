import { NextRequest, NextResponse } from 'next/server';
import { getErrorMessage } from '@/lib/errorUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface CloudTemplateResult {
  found: boolean;
  oneCode: string;
  widthMm?: number;
  heightMm?: number;
  paperType?: 1 | 2 | 3;
  paperBackground?: 'white' | 'transparent';
  description?: string;
}

function extractDimensionMm(raw: unknown): number | undefined {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  // NIIMBOT cloud API normally returns mm (10..150); ignore dot/px values > 200 unless valid
  if (n >= 10 && n <= 150) return Math.round(n * 10) / 10;
  return undefined;
}

function parsePaperType(raw: unknown): 1 | 2 | 3 | undefined {
  const n = Number(raw);
  if (n === 1 || n === 2 || n === 3) return n;
  return undefined;
}

export async function GET(request: NextRequest) {
  try {
    const oneCode = request.nextUrl.searchParams.get('oneCode')?.trim() || '';
    if (!oneCode || oneCode.length > 64) {
      return NextResponse.json({ found: false, error: 'Invalid oneCode' }, { status: 400 });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);

    try {
      const res = await fetch('https://print.niimbot.com/api/template/getCloudTemplateByOneCode', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'niimbot-user-agent': 'AppVersionName/999.0.0',
        },
        body: JSON.stringify({ oneCode }),
        signal: controller.signal,
        cache: 'no-store',
      });

      if (!res.ok) {
        return NextResponse.json({ found: false, oneCode } satisfies CloudTemplateResult);
      }

      const json = (await res.json()) as Record<string, unknown>;
      const dataObj = (
        json?.data && typeof json.data === 'object' ? json.data : json
      ) as Record<string, unknown>;

      const widthMm = extractDimensionMm(dataObj.width ?? dataObj.labelWidth ?? dataObj.paperWidth);
      const heightMm = extractDimensionMm(dataObj.height ?? dataObj.labelHeight ?? dataObj.paperHeight);
      const paperType = parsePaperType(dataObj.paperType ?? dataObj.type ?? dataObj.labelType);

      const rawName = [dataObj.name, dataObj.templateName, dataObj.title, dataObj.remark]
        .find((v) => typeof v === 'string' && v.trim().length > 0) as string | undefined;

      const lowerDesc = `${rawName || ''} ${String(dataObj.color || '')}`.toLowerCase();
      const paperBackground: 'white' | 'transparent' | undefined =
        lowerDesc.includes('transparent') || lowerDesc.includes('clear') || lowerDesc.includes('ใส')
          ? 'transparent'
          : rawName
          ? 'white'
          : undefined;

      if (!widthMm && !heightMm && !rawName) {
        return NextResponse.json({ found: false, oneCode } satisfies CloudTemplateResult);
      }

      const result: CloudTemplateResult = {
        found: true,
        oneCode,
        widthMm,
        heightMm,
        paperType,
        paperBackground,
        description: rawName?.trim(),
      };
      return NextResponse.json(result);
    } finally {
      clearTimeout(timer);
    }
  } catch (err: unknown) {
    return NextResponse.json(
      { found: false, error: getErrorMessage(err, 'Lookup failed') },
      { status: 200 }
    );
  }
}
