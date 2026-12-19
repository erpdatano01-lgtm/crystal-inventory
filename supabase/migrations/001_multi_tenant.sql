-- ====================================================================
-- Phase 1 Migration: Multi-Tenant Core (shops, shop_members, shop_settings)
-- Safe & Idempotent: Preserves all existing Vivida Crystal data under
-- the default shop UUID: 00000000-0000-4000-8000-000000000001
-- ====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. SHOPS (Tenants)
CREATE TABLE IF NOT EXISTS shops (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  logo_url TEXT,
  plan TEXT NOT NULL DEFAULT 'trial' CHECK (plan IN ('trial', 'starter', 'pro', 'enterprise')),
  trial_ends_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '14 days'),
  subscription_ends_at TIMESTAMPTZ,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed default shop for existing Vivida Crystal data
INSERT INTO shops (id, name, slug, plan, is_active)
VALUES (
  '00000000-0000-4000-8000-000000000001',
  'Vivida Crystal',
  'vivida-crystal',
  'pro',
  TRUE
)
ON CONFLICT (id) DO NOTHING;

-- 2. SHOP MEMBERS (User <-> Shop mapping with Roles)
CREATE TABLE IF NOT EXISTS shop_members (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'owner' CHECK (role IN ('owner', 'admin', 'packer')),
  invited_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shop_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_shop_members_user ON shop_members(user_id);
CREATE INDEX IF NOT EXISTS idx_shop_members_shop ON shop_members(shop_id);

-- 3. SHOP SETTINGS (Per-shop stone types, shapes, rules, printed flags, campaigns)
CREATE TABLE IF NOT EXISTS shop_settings (
  shop_id UUID PRIMARY KEY REFERENCES shops(id) ON DELETE CASCADE,
  shapes JSONB NOT NULL DEFAULT '[]'::jsonb,
  stones JSONB NOT NULL DEFAULT '[]'::jsonb,
  hide_cost BOOLEAN NOT NULL DEFAULT FALSE,
  low_stock_rules JSONB NOT NULL DEFAULT '{}'::jsonb,
  barcode_printed JSONB NOT NULL DEFAULT '{}'::jsonb,
  campaigns JSONB NOT NULL DEFAULT '[]'::jsonb,
  preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO shop_settings (shop_id)
VALUES ('00000000-0000-4000-8000-000000000001')
ON CONFLICT (shop_id) DO NOTHING;

-- 4. ADD shop_id TO EXISTING TABLES + BACKFILL TO DEFAULT SHOP
DO $$
DECLARE
  default_shop UUID := '00000000-0000-4000-8000-000000000001';
BEGIN
  -- expenses
  ALTER TABLE expenses ADD COLUMN IF NOT EXISTS shop_id UUID REFERENCES shops(id) ON DELETE CASCADE;
  UPDATE expenses SET shop_id = default_shop WHERE shop_id IS NULL;
  ALTER TABLE expenses ALTER COLUMN shop_id SET DEFAULT '00000000-0000-4000-8000-000000000001';
  ALTER TABLE expenses ALTER COLUMN shop_id SET NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_expenses_shop ON expenses(shop_id);

  -- stock_lots
  ALTER TABLE stock_lots ADD COLUMN IF NOT EXISTS shop_id UUID REFERENCES shops(id) ON DELETE CASCADE;
  UPDATE stock_lots SET shop_id = default_shop WHERE shop_id IS NULL;
  ALTER TABLE stock_lots ALTER COLUMN shop_id SET DEFAULT '00000000-0000-4000-8000-000000000001';
  ALTER TABLE stock_lots ALTER COLUMN shop_id SET NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_stock_lots_shop ON stock_lots(shop_id);

  -- Replace global UNIQUE(lot_code) with per-shop UNIQUE(shop_id, lot_code)
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'public' AND table_name = 'stock_lots' AND constraint_name = 'stock_lots_lot_code_key'
  ) THEN
    ALTER TABLE stock_lots DROP CONSTRAINT stock_lots_lot_code_key;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'public' AND table_name = 'stock_lots' AND constraint_name = 'stock_lots_shop_lot_code_unique'
  ) THEN
    ALTER TABLE stock_lots ADD CONSTRAINT stock_lots_shop_lot_code_unique UNIQUE (shop_id, lot_code);
  END IF;

  -- products
  ALTER TABLE products ADD COLUMN IF NOT EXISTS shop_id UUID REFERENCES shops(id) ON DELETE CASCADE;
  UPDATE products SET shop_id = default_shop WHERE shop_id IS NULL;
  ALTER TABLE products ALTER COLUMN shop_id SET DEFAULT '00000000-0000-4000-8000-000000000001';
  ALTER TABLE products ALTER COLUMN shop_id SET NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_products_shop ON products(shop_id);

  -- Replace global UNIQUE(sku) with per-shop UNIQUE(shop_id, sku)
  IF EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'public' AND table_name = 'products' AND constraint_name = 'products_sku_key'
  ) THEN
    ALTER TABLE products DROP CONSTRAINT products_sku_key;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.table_constraints
    WHERE table_schema = 'public' AND table_name = 'products' AND constraint_name = 'products_shop_sku_unique'
  ) THEN
    ALTER TABLE products ADD CONSTRAINT products_shop_sku_unique UNIQUE (shop_id, sku);
  END IF;

  -- stock_movements
  ALTER TABLE stock_movements ADD COLUMN IF NOT EXISTS shop_id UUID REFERENCES shops(id) ON DELETE CASCADE;
  UPDATE stock_movements SET shop_id = default_shop WHERE shop_id IS NULL;
  ALTER TABLE stock_movements ALTER COLUMN shop_id SET DEFAULT '00000000-0000-4000-8000-000000000001';
  ALTER TABLE stock_movements ALTER COLUMN shop_id SET NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_stock_movements_shop ON stock_movements(shop_id);

  -- orders (if orders table exists in this Supabase project)
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'orders'
  ) THEN
    ALTER TABLE orders ADD COLUMN IF NOT EXISTS shop_id UUID REFERENCES shops(id) ON DELETE CASCADE;
    UPDATE orders SET shop_id = default_shop WHERE shop_id IS NULL;
    ALTER TABLE orders ALTER COLUMN shop_id SET DEFAULT '00000000-0000-4000-8000-000000000001';
    ALTER TABLE orders ALTER COLUMN shop_id SET NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_orders_shop ON orders(shop_id);
  END IF;
END $$;

-- 5. ROW LEVEL SECURITY (RLS) HELPER & POLICIES
CREATE OR REPLACE FUNCTION public.get_my_shop_ids()
RETURNS SETOF UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT shop_id FROM public.shop_members WHERE user_id = auth.uid();
$$;

ALTER TABLE shops ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE shop_settings ENABLE ROW LEVEL SECURITY;

-- Shops: members can view their own shops; owners can update their shop
DROP POLICY IF EXISTS "Members can view own shops" ON shops;
CREATE POLICY "Members can view own shops" ON shops
  FOR SELECT USING (id IN (SELECT public.get_my_shop_ids()));

DROP POLICY IF EXISTS "Owners can update own shops" ON shops;
CREATE POLICY "Owners can update own shops" ON shops
  FOR UPDATE USING (
    id IN (SELECT shop_id FROM public.shop_members WHERE user_id = auth.uid() AND role = 'owner')
  );

DROP POLICY IF EXISTS "Authenticated users can create shops" ON shops;
CREATE POLICY "Authenticated users can create shops" ON shops
  FOR INSERT WITH CHECK (auth.uid() IS NOT NULL);

-- Shop members: members can view team; owners can manage team
DROP POLICY IF EXISTS "Members can view shop team" ON shop_members;
CREATE POLICY "Members can view shop team" ON shop_members
  FOR SELECT USING (shop_id IN (SELECT public.get_my_shop_ids()));

DROP POLICY IF EXISTS "Owners can manage shop team" ON shop_members;
CREATE POLICY "Owners can manage shop team" ON shop_members
  FOR ALL USING (
    shop_id IN (SELECT shop_id FROM public.shop_members WHERE user_id = auth.uid() AND role = 'owner')
  )
  WITH CHECK (
    shop_id IN (SELECT shop_id FROM public.shop_members WHERE user_id = auth.uid() AND role = 'owner')
  );

-- Shop settings: members can access their shop settings
DROP POLICY IF EXISTS "Members can manage shop settings" ON shop_settings;
CREATE POLICY "Members can manage shop settings" ON shop_settings
  FOR ALL USING (shop_id IN (SELECT public.get_my_shop_ids()))
  WITH CHECK (shop_id IN (SELECT public.get_my_shop_ids()));

-- Note: Core data tables (expenses, stock_lots, products, stock_movements) are accessed
-- via server-side API routes using supabaseAdmin (with explicit shop_id filtering)
-- and/or authenticated Supabase client. Replace old open policies once Phase 2 Auth is live:
--   DROP POLICY IF EXISTS "Allow public all products" ON products;
--   CREATE POLICY "Tenant isolation products" ON products
--     FOR ALL USING (shop_id IN (SELECT public.get_my_shop_ids()))
--     WITH CHECK (shop_id IN (SELECT public.get_my_shop_ids()));
