import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ParsedReceiptSchema,
  inferWarehouseAndCategory,
  getWarehousePreset,
  type ParsedReceiptResult,
} from '@/lib/receiptIntake';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ParseRequestSchema = z.object({
  images: z
    .array(
      z.object({
        base64: z.string().min(20).max(8_000_000),
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
      })
    )
    .min(1)
    .max(5),
});

const EXTRACTION_PROMPT = `คุณคือผู้เชี่ยวชาญอ่านใบเสร็จและหน้าจอคำสั่งซื้อ (Shopee, Lazada, ใบเสร็จร้านค้าไทย, ใบกำกับภาษี) เพื่อนำไปลงบัญชีค่าใช้จ่ายและสต็อกสินค้าแบบนับเป็นชิ้น

จงอ่านรูปใบเสร็จทั้งหมดที่แนบมา (อาจเป็นใบเสร็จหลายหน้าของบิลเดียวกัน) แล้วตอบกลับเป็น JSON เท่านั้น ตามโครงสร้างนี้:
{
  "vendor_name": "ชื่อร้านค้า เช่น Shopee (NPP BOX) หรือ ร้าน LP หรือ null",
  "expense_date": "YYYY-MM-DD (แปลง พ.ศ. เป็น ค.ศ. แล้ว) หรือ null",
  "title": "ชื่อสรุปบิลสั้นๆ ภาษาไทย",
  "expense_category": "PACKAGING | FREEBIE_GIFT | STOCK_LOT | SHIPPING | BOOTH_MARKETING | OTHER",
  "subtotal_amount": ตัวเลขยอดรวมสินค้าก่อนลด/ค่าส่ง หรือ null,
  "shipping_fee": ตัวเลขค่าจัดส่ง หรือ null,
  "discount_amount": ตัวเลขส่วนลด/โค้ด/Coins รวมเป็นค่าบวก หรือ null,
  "total_amount": ตัวเลขยอดชำระสุทธิจริง (ยอดคำสั่งซื้อทั้งหมด) หรือ null,
  "payment_method": "วิธีชำระเงิน เช่น ShopeePay / โอนเงิน / บัตรเครดิต",
  "notes": "หมายเหตุสั้นๆ เช่น เลขคำสั่งซื้อ หรือ null",
  "items": [
    {
      "name": "ชื่อสินค้า + ตัวเลือก/ขนาด",
      "pack_qty": จำนวนแพ็คหรือจำนวนที่กดสั่ง (จำนวนเต็ม >= 1),
      "pieces_per_pack": จำนวนชิ้นต่อ 1 แพ็ค (เช่น แพ็ค 20 ใบ -> 20, แพ็ค 100 ใบ -> 100, ถ้าขายรายชิ้นใส่ 1),
      "line_subtotal": ยอดรวมก่อนลดของรายการนี้ (ราคาต่อหน่วย x pack_qty),
      "suggested_warehouse": "PACKAGING | GIFT_NON_STONE | STAND | STONE_FREEBIE | STONE_SALE",
      "suggested_category": "หมวดย่อย เช่น กล่องพัสดุ, ถุงซิปล็อค, ถุงซีล & ถุงฝากาว, การ์ดขอบคุณ, โมเดล & ฟิกเกอร์, แม่เหล็กติดตู้เย็น, ขาตั้งอะคริลิค, ฐานอะคริลิคลูกแก้ว, หินกลิ้ง",
      "confidence": 0.0 ถึง 1.0
    }
  ]
}

กฎสำคัญ:
- ห้ามเดาข้อมูลที่ไม่มีในรูป ถ้าไม่เห็นให้ใส่ null
- ห้ามนับรายการซ้ำหากรูปหลายหน้ามีส่วนที่แคปซ้อนทับกัน
- ตอบเป็น JSON บริสุทธิ์เท่านั้น ไม่มี markdown code fence`;

function extractJsonObject(raw: string): unknown {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    throw new Error('AI response did not contain a valid JSON object');
  }
  return JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
}

function normalizeParsedReceipt(parsed: ParsedReceiptResult): ParsedReceiptResult {
  const normalizedItems = parsed.items.map((item) => {
    const inferred = inferWarehouseAndCategory(item.name);
    return {
      ...item,
      suggested_warehouse: item.suggested_warehouse || inferred.warehouse,
      suggested_category: item.suggested_category || inferred.stone_type,
    };
  });

  const firstWarehouse = normalizedItems[0]?.suggested_warehouse;
  const fallbackCategory = firstWarehouse
    ? getWarehousePreset(firstWarehouse).defaultExpenseCategory
    : 'PACKAGING';

  return {
    ...parsed,
    expense_category: parsed.expense_category || fallbackCategory,
    items: normalizedItems,
  };
}

async function parseWithGemini(
  apiKey: string,
  images: { base64: string; mimeType: string }[]
): Promise<ParsedReceiptResult> {
  const model = process.env.GEMINI_RECEIPT_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts: Array<Record<string, unknown>> = [
    { text: EXTRACTION_PROMPT },
    ...images.map((img) => ({
      inline_data: {
        mime_type: img.mimeType,
        data: img.base64,
      },
    })),
  ];

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ role: 'user', parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('Gemini returned empty response');
  }

  const rawObj = extractJsonObject(text);
  const validated = ParsedReceiptSchema.parse(rawObj);
  return normalizeParsedReceipt(validated);
}

async function parseWithOpenAI(
  apiKey: string,
  images: { base64: string; mimeType: string }[]
): Promise<ParsedReceiptResult> {
  const model = process.env.OPENAI_RECEIPT_MODEL || 'gpt-4o-mini';

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: EXTRACTION_PROMPT },
            ...images.map((img) => ({
              type: 'image_url',
              image_url: {
                url: `data:${img.mimeType};base64,${img.base64}`,
                detail: 'high',
              },
            })),
          ],
        },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  const text = data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) {
    throw new Error('OpenAI returned empty response');
  }

  const rawObj = extractJsonObject(text);
  const validated = ParsedReceiptSchema.parse(rawObj);
  return normalizeParsedReceipt(validated);
}

export async function GET() {
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());
  const hasOpenAI = Boolean(process.env.OPENAI_API_KEY?.trim());

  return NextResponse.json({
    aiAvailable: hasGemini || hasOpenAI,
    provider: hasGemini ? 'gemini' : hasOpenAI ? 'openai' : 'offline_ocr',
  });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const validation = ParseRequestSchema.safeParse(body);
    if (!validation.success) {
      return NextResponse.json(
        {
          error: 'ข้อมูลรูปภาพไม่ถูกต้อง (รองรับสูงสุด 5 รูป JPG/PNG/WebP)',
          issues: validation.error.issues,
        },
        { status: 400 }
      );
    }

    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    const openaiKey = process.env.OPENAI_API_KEY?.trim();

    if (geminiKey) {
      try {
        const parsed = await parseWithGemini(geminiKey, validation.data.images);
        return NextResponse.json({ mode: 'ai_gemini', aiAvailable: true, parsed });
      } catch (err) {
        console.warn('Gemini parse failed, signaling OCR fallback:', err);
        return NextResponse.json({
          mode: 'ocr_fallback',
          aiAvailable: true,
          warning: 'เชื่อมต่อ Gemini Vision ไม่สำเร็จ สลับไปใช้ OCR ออฟไลน์ในเครื่องอัตโนมัติ',
        });
      }
    }

    if (openaiKey) {
      try {
        const parsed = await parseWithOpenAI(openaiKey, validation.data.images);
        return NextResponse.json({ mode: 'ai_openai', aiAvailable: true, parsed });
      } catch (err) {
        console.warn('OpenAI parse failed, signaling OCR fallback:', err);
        return NextResponse.json({
          mode: 'ocr_fallback',
          aiAvailable: true,
          warning: 'เชื่อมต่อ OpenAI Vision ไม่สำเร็จ สลับไปใช้ OCR ออฟไลน์ในเครื่องอัตโนมัติ',
        });
      }
    }

    return NextResponse.json({
      mode: 'ocr_fallback',
      aiAvailable: false,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
