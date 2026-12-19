import { GetObjectCommand } from '@aws-sdk/client-s3';
import { r2Client, bucketName, isR2Configured } from '@/lib/r2';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';
import { DEFAULT_SHOP_ID } from '@/lib/shopConstants';
import { AdCampaign } from '@/types';

const LEGACY_CAMPAIGNS_KEY = 'config/campaigns.json';

export interface CampaignStoreData {
  campaigns: AdCampaign[];
  assignments: Record<string, string>; // product_id -> campaign_id
  updatedAt: string;
}

const cachedByShop = new Map<string, CampaignStoreData>();

async function buildInitialCampaignStore(shopId: string): Promise<CampaignStoreData> {
  const now = new Date().toISOString();
  const initialCampaign: AdCampaign = {
    id: 'ADS-01',
    name: 'ชุดที่ 1 (ตั้งราคาแล้ว)',
    color: 'purple',
    ads_budget: 1000,
    target_ads_pct: 20,
    packaging_cost_per_item: 25,
    notes: 'ชุดแรกที่เลือกและตั้งราคาขายไว้แล้ว (ระบบจัดกลุ่มให้อัตโนมัติ)',
    created_at: now,
  };

  const assignments: Record<string, string> = {};

  if (isSupabaseAdminConfigured && supabaseAdmin) {
    try {
      const { data: pricedProducts } = await supabaseAdmin
        .from('products')
        .select('id, sku, selling_price')
        .eq('shop_id', shopId)
        .gt('selling_price', 0);

      for (const p of pricedProducts || []) {
        const sku = String(p.sku || '');
        if (!sku.startsWith('PKG-') && !sku.startsWith('GIFT-')) {
          assignments[p.id] = 'ADS-01';
        }
      }
    } catch (err) {
      console.warn('Failed to query initial priced products for ADS-01:', err);
    }
  }

  return {
    campaigns: [initialCampaign],
    assignments,
    updatedAt: now,
  };
}

async function loadLegacyR2Campaigns(): Promise<CampaignStoreData | null> {
  if (!isR2Configured || !r2Client) return null;
  try {
    const res = await r2Client.send(
      new GetObjectCommand({ Bucket: bucketName, Key: LEGACY_CAMPAIGNS_KEY })
    );
    const bodyStr = await res.Body?.transformToString();
    if (!bodyStr) return null;
    const parsed = JSON.parse(bodyStr);
    if (Array.isArray(parsed.campaigns)) {
      return {
        campaigns: parsed.campaigns,
        assignments:
          parsed.assignments && typeof parsed.assignments === 'object'
            ? parsed.assignments
            : {},
        updatedAt: parsed.updatedAt || new Date().toISOString(),
      };
    }
  } catch (err: any) {
    if (err?.name !== 'NoSuchKey' && err?.$metadata?.httpStatusCode !== 404) {
      console.warn('Failed to load legacy campaigns from R2:', err?.message);
    }
  }
  return null;
}

export async function loadCampaignStore(
  shopId: string = DEFAULT_SHOP_ID
): Promise<CampaignStoreData> {
  const cached = cachedByShop.get(shopId);
  if (cached) return cached;

  if (isSupabaseAdminConfigured && supabaseAdmin) {
    const { data } = await supabaseAdmin
      .from('shop_settings')
      .select('campaigns, updated_at')
      .eq('shop_id', shopId)
      .maybeSingle();

    // Support both { campaigns: [...], assignments: {...} } object and legacy [] array
    const raw = data?.campaigns;
    if (raw && !Array.isArray(raw) && typeof raw === 'object') {
      const obj = raw as { campaigns?: AdCampaign[]; assignments?: Record<string, string> };
      if (Array.isArray(obj.campaigns) && obj.campaigns.length > 0) {
        const store: CampaignStoreData = {
          campaigns: obj.campaigns,
          assignments: obj.assignments || {},
          updatedAt: data?.updated_at || new Date().toISOString(),
        };
        cachedByShop.set(shopId, store);
        return store;
      }
    }

    if (shopId === DEFAULT_SHOP_ID) {
      const legacy = await loadLegacyR2Campaigns();
      if (legacy) {
        await saveCampaignStore(legacy, shopId);
        return legacy;
      }
    }
  }

  const initial = await buildInitialCampaignStore(shopId);
  await saveCampaignStore(initial, shopId);
  return initial;
}

export async function saveCampaignStore(
  store: CampaignStoreData,
  shopId: string = DEFAULT_SHOP_ID
): Promise<CampaignStoreData> {
  const nextStore: CampaignStoreData = {
    campaigns: store.campaigns,
    assignments: store.assignments,
    updatedAt: new Date().toISOString(),
  };

  cachedByShop.set(shopId, nextStore);

  if (isSupabaseAdminConfigured && supabaseAdmin) {
    await supabaseAdmin.from('shop_settings').upsert({
      shop_id: shopId,
      campaigns: {
        campaigns: nextStore.campaigns,
        assignments: nextStore.assignments,
      },
      updated_at: nextStore.updatedAt,
    });
  }

  return nextStore;
}

export async function setProductCampaignAssignment(
  productIds: string[],
  campaignId: string | null,
  shopId: string = DEFAULT_SHOP_ID
): Promise<CampaignStoreData> {
  const store = await loadCampaignStore(shopId);
  const nextAssignments = { ...store.assignments };

  for (const pid of productIds) {
    if (!pid) continue;
    if (campaignId) {
      nextAssignments[pid] = campaignId;
    } else {
      delete nextAssignments[pid];
    }
  }

  return saveCampaignStore(
    {
      ...store,
      assignments: nextAssignments,
    },
    shopId
  );
}
