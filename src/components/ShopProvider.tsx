'use client';

import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Shop, ShopRole } from '@/types';
import { createSupabaseBrowserClient } from '@/lib/supabaseBrowser';
import { DEFAULT_SHOP_NAME } from '@/lib/shopConstants';

export interface ShopWithRole extends Shop {
  role: ShopRole;
}

interface ShopContextValue {
  shop: Shop | null;
  shopName: string;
  role: ShopRole | null;
  shops: ShopWithRole[];
  userEmail: string | null;
  isSuperAdmin: boolean;
  authMode: 'supabase' | 'passcode' | null;
  loading: boolean;
  refreshShop: () => Promise<void>;
  switchShop: (shopId: string) => Promise<void>;
  logout: () => Promise<void>;
}

const ShopContext = createContext<ShopContextValue>({
  shop: null,
  shopName: DEFAULT_SHOP_NAME,
  role: null,
  shops: [],
  userEmail: null,
  isSuperAdmin: false,
  authMode: null,
  loading: true,
  refreshShop: async () => {},
  switchShop: async () => {},
  logout: async () => {},
});

export function ShopProvider({ children }: { children: React.ReactNode }) {
  const [shop, setShop] = useState<Shop | null>(null);
  const [role, setRole] = useState<ShopRole | null>(null);
  const [shops, setShops] = useState<ShopWithRole[]>([]);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [authMode, setAuthMode] = useState<'supabase' | 'passcode' | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshShop = useCallback(async () => {
    try {
      const res = await fetch('/api/shops/me', { cache: 'no-store' });
      if (!res.ok) {
        setShop(null);
        setRole(null);
        setShops([]);
        setUserEmail(null);
        setIsSuperAdmin(false);
        setAuthMode(null);
        return;
      }
      const data = await res.json();
      setShop(data.shop || null);
      setRole(data.role || null);
      setShops(Array.isArray(data.shops) ? data.shops : []);
      setUserEmail(data.userEmail || null);
      setIsSuperAdmin(Boolean(data.isSuperAdmin));
      setAuthMode(data.authMode || null);
    } catch {
      // Ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshShop();
  }, [refreshShop]);

  const switchShop = useCallback(
    async (shopId: string) => {
      const res = await fetch('/api/shops/me', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shopId }),
      });
      if (res.ok) {
        await refreshShop();
        window.location.reload();
      }
    },
    [refreshShop]
  );

  const logout = useCallback(async () => {
    try {
      const supabase = createSupabaseBrowserClient();
      await supabase.auth.signOut();
    } catch {
      // Ignore if not signed in with Supabase
    }
    await fetch('/api/auth/passcode', { method: 'DELETE' }).catch(() => {});
    window.location.href = '/login';
  }, []);

  const shopName = shop?.name || DEFAULT_SHOP_NAME;

  return (
    <ShopContext.Provider
      value={{
        shop,
        shopName,
        role,
        shops,
        userEmail,
        isSuperAdmin,
        authMode,
        loading,
        refreshShop,
        switchShop,
        logout,
      }}
    >
      {children}
    </ShopContext.Provider>
  );
}

export function useShop() {
  return useContext(ShopContext);
}
