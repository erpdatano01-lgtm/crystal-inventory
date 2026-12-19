import { GetObjectCommand } from '@aws-sdk/client-s3';
import { r2Client, bucketName, isR2Configured } from '@/lib/r2';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';
import { DEFAULT_SHOP_ID } from '@/lib/shopConstants';

const LEGACY_BARCODE_PRINTED_KEY = 'config/barcode-printed.json';

export interface BarcodePrintStoreData {
  printed: Record<string, string>; // product_id -> ISO timestamp
  updatedAt: string;
}

const cachedByShop = new Map<string, BarcodePrintStoreData>();

async function loadLegacyR2Printed(): Promise<Record<string, string> | null> {
  if (!isR2Configured || !r2Client) return null;
  try {
    const res = await r2Client.send(
      new GetObjectCommand({ Bucket: bucketName, Key: LEGACY_BARCODE_PRINTED_KEY })
    );
    const bodyStr = await res.Body?.transformToString();
    if (!bodyStr) return null;
    const parsed = JSON.parse(bodyStr);
    if (parsed?.printed && typeof parsed.printed === 'object') {
      return parsed.printed as Record<string, string>;
    }
  } catch (err: any) {
    if (err?.name !== 'NoSuchKey' && err?.$metadata?.httpStatusCode !== 404) {
      console.warn('Failed to load legacy barcode-printed from R2:', err?.message);
    }
  }
  return null;
}

export async function loadBarcodePrintStore(
  shopId: string = DEFAULT_SHOP_ID
): Promise<BarcodePrintStoreData> {
  const cached = cachedByShop.get(shopId);
  if (cached) return cached;

  if (isSupabaseAdminConfigured && supabaseAdmin) {
    const { data } = await supabaseAdmin
      .from('shop_settings')
      .select('barcode_printed, updated_at')
      .eq('shop_id', shopId)
      .maybeSingle();

    const dbPrinted =
      data?.barcode_printed && typeof data.barcode_printed === 'object'
        ? (data.barcode_printed as Record<string, string>)
        : null;

    if (dbPrinted && Object.keys(dbPrinted).length > 0) {
      const store: BarcodePrintStoreData = {
        printed: dbPrinted,
        updatedAt: data?.updated_at || new Date().toISOString(),
      };
      cachedByShop.set(shopId, store);
      return store;
    }

    // One-time migration from legacy R2 file for default Vivida Crystal shop
    if (shopId === DEFAULT_SHOP_ID) {
      const legacy = await loadLegacyR2Printed();
      if (legacy && Object.keys(legacy).length > 0) {
        const migrated: BarcodePrintStoreData = {
          printed: legacy,
          updatedAt: new Date().toISOString(),
        };
        await saveBarcodePrintStore(migrated, shopId);
        return migrated;
      }
    }
  }

  const empty: BarcodePrintStoreData = {
    printed: {},
    updatedAt: new Date().toISOString(),
  };
  cachedByShop.set(shopId, empty);
  return empty;
}

export async function saveBarcodePrintStore(
  store: BarcodePrintStoreData,
  shopId: string = DEFAULT_SHOP_ID
): Promise<BarcodePrintStoreData> {
  const nextStore: BarcodePrintStoreData = {
    printed: store.printed,
    updatedAt: new Date().toISOString(),
  };

  cachedByShop.set(shopId, nextStore);

  if (isSupabaseAdminConfigured && supabaseAdmin) {
    await supabaseAdmin.from('shop_settings').upsert({
      shop_id: shopId,
      barcode_printed: nextStore.printed,
      updated_at: nextStore.updatedAt,
    });
  }

  return nextStore;
}

export async function markProductsBarcodePrinted(
  productIds: string[],
  printed = true,
  shopId: string = DEFAULT_SHOP_ID
): Promise<BarcodePrintStoreData> {
  const store = await loadBarcodePrintStore(shopId);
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

  return saveBarcodePrintStore(
    {
      printed: nextPrinted,
      updatedAt: now,
    },
    shopId
  );
}
