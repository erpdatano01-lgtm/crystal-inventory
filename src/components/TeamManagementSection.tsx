'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Users,
  UserPlus,
  Trash2,
  Shield,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Mail,
} from 'lucide-react';
import { ShopMember, ShopRole } from '@/types';
import { useShop } from '@/components/ShopProvider';

const ROLE_LABELS: Record<ShopRole, { label: string; desc: string; badgeClass: string }> = {
  owner: {
    label: 'เจ้าของร้าน (Owner)',
    desc: 'ดูทุน-กำไร จัดการค่าใช้จ่าย สินค้า และทีมงานได้ทั้งหมด',
    badgeClass: 'bg-purple-100 text-purple-800 border-purple-200',
  },
  admin: {
    label: 'แอดมินขาย (Admin)',
    desc: 'ลงสินค้า เปิดบิล และจัดการขายได้ (ซ่อนราคาทุน/กำไร/ค่าใช้จ่าย)',
    badgeClass: 'bg-blue-100 text-blue-800 border-blue-200',
  },
  packer: {
    label: 'คนแพ็คของ (Packer)',
    desc: 'ดูสต็อก ปริ้นป้าย QR สแกนบาร์โค้ด และอัดคลิปแพ็กของ (ซ่อนทุนและแก้ไขราคา)',
    badgeClass: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  },
};

export default function TeamManagementSection() {
  const { shopName, role: myRole, authMode, userEmail } = useShop();
  const [members, setMembers] = useState<ShopMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'admin' | 'packer'>('admin');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const isOwner = myRole === 'owner';

  const loadMembers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/shops/members', { cache: 'no-store' });
      const data = await res.json();
      if (res.ok && Array.isArray(data.members)) {
        setMembers(data.members);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!inviteEmail.trim() || !inviteEmail.includes('@')) {
      setErrorMsg('กรุณากรอกอีเมลให้ถูกต้อง');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/shops/members', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'ไม่สามารถเชิญทีมงานได้');
        return;
      }
      setInviteEmail('');
      setSuccessMsg('เพิ่มสมาชิกและส่งคำเชิญเรียบร้อยแล้ว!');
      await loadMembers();
    } catch {
      setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    } finally {
      setSubmitting(false);
    }
  };

  const handleChangeRole = async (memberId: string, nextRole: ShopRole) => {
    if (
      nextRole === 'owner' &&
      !confirm('ยืนยันการมอบสิทธิ์ "เจ้าของร้าน (Owner)" ให้สมาชิกนี้? สิทธิ์นี้สามารถเข้าถึงข้อมูลการเงินและทีมงานทั้งหมดได้')
    ) {
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch('/api/shops/members', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: memberId, role: nextRole }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'ไม่สามารถเปลี่ยนสิทธิ์ได้');
        return;
      }
      setSuccessMsg('อัปเดตสิทธิ์เรียบร้อยแล้ว');
      await loadMembers();
    } catch {
      setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    }
  };

  const handleRemove = async (member: ShopMember) => {
    if (!confirm(`ต้องการลบ ${member.invited_email || 'สมาชิกนี้'} ออกจากร้านใช่หรือไม่?`)) return;
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`/api/shops/members?id=${encodeURIComponent(member.id)}`, {
        method: 'DELETE',
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || 'ไม่สามารถลบสมาชิกได้');
        return;
      }
      setSuccessMsg('ลบสมาชิกออกจากทีมแล้ว');
      await loadMembers();
    } catch {
      setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Role Guide */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                ทีมงานและสิทธิ์การเข้าถึง ({shopName})
              </h2>
              <p className="text-xs text-slate-500">
                แยกสิทธิ์พนักงานเพื่อซ่อนราคาทุน กำไร และข้อมูลค่าใช้จ่ายของร้าน
              </p>
            </div>
          </div>

          {authMode === 'passcode' && (
            <span className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
              ใช้งานผ่าน Passcode เดิม (แนะนำให้ล็อกอิน Google/Email เพื่อผูก Owner)
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {(['owner', 'admin', 'packer'] as const).map((r) => (
            <div
              key={r}
              className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1"
            >
              <span
                className={`inline-block text-[11px] font-bold px-2 py-0.5 rounded-full border ${ROLE_LABELS[r].badgeClass}`}
              >
                {ROLE_LABELS[r].label}
              </span>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                {ROLE_LABELS[r].desc}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Invite Form (Owner only) */}
      {isOwner && (
        <form
          onSubmit={handleInvite}
          className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3"
        >
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
            <UserPlus className="w-4 h-4 text-purple-600" />
            <span>เชิญทีมงานใหม่เข้าร้าน</span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                placeholder="อีเมลพนักงาน (Google หรือ Email ที่ใช้สมัคร)"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </div>

            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as 'admin' | 'packer')}
              className="px-3 py-2 text-xs font-semibold bg-slate-50 border border-slate-200 rounded-xl text-slate-800 outline-none focus:ring-2 focus:ring-purple-500"
            >
              <option value="admin">แอดมินขาย (Admin)</option>
              <option value="packer">คนแพ็คของ (Packer)</option>
            </select>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer transition"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserPlus className="w-4 h-4" />
              )}
              <span>เพิ่มเข้าทีม</span>
            </button>
          </div>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}
        </form>
      )}

      {/* Members List */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
            <Shield className="w-3.5 h-3.5 text-slate-500" />
            <span>สมาชิกในร้าน ({members.length} คน)</span>
          </span>
        </div>

        {loading ? (
          <div className="p-8 flex items-center justify-center text-slate-400 text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            <span>กำลังโหลดรายชื่อทีมงาน...</span>
          </div>
        ) : members.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">
            ยังไม่มีบัญชีที่ผูกกับร้านนี้ (เมื่อล็อกอินด้วย Google/Email และสร้างร้านหรือเพิ่มสมาชิก รายชื่อจะแสดงที่นี่)
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {members.map((m) => {
              const isSelf = Boolean(
                userEmail &&
                  m.invited_email &&
                  m.invited_email.trim().toLowerCase() === userEmail.trim().toLowerCase()
              );
              return (
              <div
                key={m.id}
                className="px-5 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">
                    {m.invited_email || m.user_id}
                    {isSelf && (
                      <span className="ml-2 text-[11px] font-medium text-purple-600">
                        (คุณ)
                      </span>
                    )}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    เข้าร่วมเมื่อ {new Date(m.created_at).toLocaleDateString('th-TH')}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {isOwner && !isSelf ? (
                    <>
                      <select
                        value={m.role}
                        onChange={(e) => handleChangeRole(m.id, e.target.value as ShopRole)}
                        aria-label={`เปลี่ยนสิทธิ์ของ ${m.invited_email || m.user_id}`}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 outline-none focus:ring-2 focus:ring-purple-500"
                      >
                        <option value="owner">Owner</option>
                        <option value="admin">Admin</option>
                        <option value="packer">Packer</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => handleRemove(m)}
                        aria-label={`ลบ ${m.invited_email || 'สมาชิก'}`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  ) : (
                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full border ${
                        ROLE_LABELS[m.role].badgeClass
                      }`}
                    >
                      {ROLE_LABELS[m.role].label}
                    </span>
                  )}
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
