import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabaseServer';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { ensureDefaultOwnerMembership } from '@/lib/authContext';
import { isSuperAdminEmail } from '@/lib/shopConstants';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get('code');
  const rawNext = searchParams.get('next') || '/products';
  const nextPath = rawNext.startsWith('/') ? rawNext : '/products';

  if (!code) {
    const providerError = searchParams.get('error_description') || searchParams.get('error') || 'missing_code';
    return NextResponse.redirect(
      `${origin}/login?error=missing_code&error_description=${encodeURIComponent(providerError)}`
    );
  }

  const supabase = createSupabaseServerClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error || !data.user) {
    const reason = error?.message || 'exchange_failed';
    return NextResponse.redirect(
      `${origin}/login?error=auth_failed&error_description=${encodeURIComponent(reason)}`
    );
  }

  // Auto-link vividacrystal@gmail.com to existing Vivida Crystal shop if applicable
  if (supabaseAdmin && !isSuperAdminEmail(data.user.email)) {
    await ensureDefaultOwnerMembership(data.user.id, data.user.email);

    const { data: memberships } = await supabaseAdmin
      .from('shop_members')
      .select('shop_id')
      .eq('user_id', data.user.id)
      .limit(1);

    if (!memberships || memberships.length === 0) {
      return NextResponse.redirect(`${origin}/onboarding`);
    }
  }

  return NextResponse.redirect(`${origin}${nextPath}`);
}
