import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { r2Client, bucketName, isR2Configured } from '@/lib/r2';

const BARCODE_PRINTED_KEY = 'config/barcode-printed.json';

export interface BarcodePrintStoreData {
  printed: Record<string, string>; // product_id -> ISO timestamp
  updatedAt: string;
}

let cachedStore: BarcodePrintStoreData | null = null;

export async function loadBarcodePrintStore(): Promise<BarcodePrintStoreData> {
  if (cachedStore) {
    return cachedStore;
  }

  if (isR2Configured && r2Client) {
    try {
      const cmd = new GetObjectCommand({
        Bucket: bucketName,
        Key: BARCODE_PRINTED_KEY,
      });
      const res = await r2Client.send(cmd);
      const bodyStr = await res.Body?.transformToString();
      if (bodyStr) {
        const parsed = JSON.parse(bodyStr);
        cachedStore = {
          printed:
            parsed.printed && typeof parsed.printed === 'object' ? parsed.printed : {},
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
        return cachedStore;
      }
    } catch (err: any) {
      if (err?.name !== 'NoSuchKey' && err?.$metadata?.httpStatusCode !== 404) {
        console.warn('Failed to load barcode-printed from R2:', err?.message);
      }
    }
  }

  cachedStore = {
    printed: {},
    updatedAt: new Date().toISOString(),
  };
  return cachedStore;
}

export async function saveBarcodePrintStore(
  store: BarcodePrintStoreData
): Promise<BarcodePrintStoreData> {
  const nextStore: BarcodePrintStoreData = {
    printed: store.printed,
    updatedAt: new Date().toISOString(),
  };

  cachedStore = nextStore;

  if (isR2Configured && r2Client) {
    await r2Client.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: BARCODE_PRINTED_KEY,
        Body: JSON.stringify(nextStore, null, 2),
        ContentType: 'application/json',
      })
    );
  }

  return nextStore;
}

export async function markProductsBarcodePrinted(
  productIds: string[],
  printed = true
): Promise<BarcodePrintStoreData> {
  const store = await loadBarcodePrintStore();
  const nextPrinted = { ...store.printed };
  const now = new Date().toISOString();

  for (const pid of productIds) {
    if (!pid) continue;
    if (printed) {
      nextPrinted[pid] = now;
    } else {
      delete nextPrinted[pid];
    }
  }

  return saveBarcodePrintStore({
    printed: nextPrinted,
    updatedAt: now,
  });
}
