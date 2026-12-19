import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin, isSupabaseAdminConfigured } from '@/lib/supabaseAdmin';
import { requireShopSession } from '@/lib/authContext';
import { isSuperAdminEmail } from '@/lib/shopConstants';
import { ShopRole } from '@/types';
import { getErrorMessage } from '@/lib/errorUtils';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const VALID_ROLES: readonly ShopRole[] = ['owner', 'admin', 'packer'];

export async function GET() {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, role } = auth.session;

    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
    }

    const { data, error } = await supabaseAdmin
      .from('shop_members')
      .select('id, shop_id, user_id, role, invited_email, created_at')
      .eq('shop_id', shopId)
      .order('created_at', { ascending: true });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const visibleMembers = (data || []).filter(
      (m) => !isSuperAdminEmail(m.invited_email)
    );

    return NextResponse.json({
      members: visibleMembers,
      currentRole: role,
    });
  } catch (err: unknown) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, role } = auth.session;

    if (role !== 'owner') {
      return NextResponse.json(
        { error: 'เฉพาะเจ้าของร้านเท่านั้นที่เชิญทีมงานได้' },
        { status: 403 }
      );
    }

    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
    }

    const body = await request.json();
    const email = String(body?.email || '').trim().toLowerCase();
    const targetRole = (body?.role || 'admin') as ShopRole;

    if (!email || !email.includes('@')) {
      return NextResponse.json({ error: 'กรุณากรอกอีเมลให้ถูกต้อง' }, { status: 400 });
    }

    if (!VALID_ROLES.includes(targetRole)) {
      return NextResponse.json({ error: 'สิทธิ์ไม่ถูกต้อง' }, { status: 400 });
    }

    // Check if already a member in this shop
    const { data: existingMembers } = await supabaseAdmin
      .from('shop_members')
      .select('id, invited_email')
      .eq('shop_id', shopId)
      .ilike('invited_email', email)
      .limit(1);

    if (existingMembers && existingMembers.length > 0) {
      return NextResponse.json(
        { error: `อีเมล ${email} อยู่ในทีมร้านนี้แล้ว` },
        { status: 400 }
      );
    }

    // Find existing Auth user or invite by email
    let targetUserId: string | null = null;
    const { data: usersList } = await supabaseAdmin.auth.admin.listUsers({
      page: 1,
      perPage: 1000,
    });
    const foundUser = usersList?.users?.find(
      (u) => (u.email || '').toLowerCase() === email
    );

    if (foundUser) {
      targetUserId = foundUser.id;
    } else {
      const origin = request.nextUrl.origin;
      const { data: invited, error: invErr } =
        await supabaseAdmin.auth.admin.inviteUserByEmail(email, {
          redirectTo: `${origin}/auth/callback?next=/products`,
        });

      if (invErr || !invited?.user) {
        return NextResponse.json(
          { error: invErr?.message || 'ไม่สามารถส่งคำเชิญไปยังอีเมลนี้ได้' },
          { status: 400 }
        );
      }
      targetUserId = invited.user.id;
    }

    const { data: inserted, error: insErr } = await supabaseAdmin
      .from('shop_members')
      .insert({
        shop_id: shopId,
        user_id: targetUserId,
        role: targetRole,
        invited_email: email,
      })
      .select('*')
      .single();

    if (insErr) {
      return NextResponse.json({ error: insErr.message }, { status: 400 });
    }

    return NextResponse.json({ member: inserted }, { status: 201 });
  } catch (err: unknown) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, role } = auth.session;

    if (role !== 'owner') {
      return NextResponse.json(
        { error: 'เฉพาะเจ้าของร้านเท่านั้นที่เปลี่ยนสิทธิ์ทีมงานได้' },
        { status: 403 }
      );
    }

    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
    }

    const body = await request.json();
    const memberId = String(body?.id || '').trim();
    const nextRole = body?.role as ShopRole;

    if (!memberId || !VALID_ROLES.includes(nextRole)) {
      return NextResponse.json({ error: 'ข้อมูลไม่ถูกต้อง' }, { status: 400 });
    }

    const { data: allMembers } = await supabaseAdmin
      .from('shop_members')
      .select('id, user_id, role')
      .eq('shop_id', shopId);

    const target = (allMembers || []).find((m) => m.id === memberId);
    if (!target) {
      return NextResponse.json({ error: 'ไม่พบสมาชิกในร้านนี้' }, { status: 404 });
    }

    if (auth.session.ctx.userId && target.user_id === auth.session.ctx.userId) {
      return NextResponse.json(
        { error: 'ไม่สามารถเปลี่ยนสิทธิ์ของบัญชีตัวเองได้' },
        { status: 400 }
      );
    }

    const ownerCount = (allMembers || []).filter((m) => m.role === 'owner').length;
    if (target.role === 'owner' && nextRole !== 'owner' && ownerCount <= 1) {
      return NextResponse.json(
        { error: 'ต้องมีเจ้าของร้าน (Owner) อย่างน้อย 1 คนเสมอ' },
        { status: 400 }
      );
    }

    const { data: updated, error } = await supabaseAdmin
      .from('shop_members')
      .update({ role: nextRole })
      .eq('id', memberId)
      .eq('shop_id', shopId)
      .select('*')
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ member: updated });
  } catch (err: unknown) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireShopSession();
    if (auth.errorResponse) return auth.errorResponse;
    const { shopId, role } = auth.session;

    if (role !== 'owner') {
      return NextResponse.json(
        { error: 'เฉพาะเจ้าของร้านเท่านั้นที่ลบสมาชิกได้' },
        { status: 403 }
      );
    }

    if (!isSupabaseAdminConfigured || !supabaseAdmin) {
      return NextResponse.json({ error: 'Supabase admin not configured' }, { status: 503 });
    }

    const { searchParams } = new URL(request.url);
    const memberId = searchParams.get('id');
    if (!memberId) {
      return NextResponse.json({ error: 'Missing member id' }, { status: 400 });
    }

    const { data: allMembers } = await supabaseAdmin
      .from('shop_members')
      .select('id, user_id, role')
      .eq('shop_id', shopId);

    const target = (allMembers || []).find((m) => m.id === memberId);
    if (!target) {
      return NextResponse.json({ error: 'ไม่พบสมาชิกในร้านนี้' }, { status: 404 });
    }

    if (auth.session.ctx.userId && target.user_id === auth.session.ctx.userId) {
      return NextResponse.json(
        { error: 'ไม่สามารถลบบัญชีตัวเองออกจากร้านได้' },
        { status: 400 }
      );
    }

    const ownerCount = (allMembers || []).filter((m) => m.role === 'owner').length;
    if (target.role === 'owner' && ownerCount <= 1) {
      return NextResponse.json(
        { error: 'ไม่สามารถลบเจ้าของร้านคนสุดท้ายออกได้' },
        { status: 400 }
      );
    }

    const { error } = await supabaseAdmin
      .from('shop_members')
      .delete()
      .eq('id', memberId)
      .eq('shop_id', shopId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ success: true, deletedId: memberId });
  } catch (err: unknown) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 500 });
  }
}
