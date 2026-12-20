'use client';

import React, { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Gem,
  Lock,
  Mail,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  KeyRound,
  ChevronDown,
} from 'lucide-react';
import { createSupabaseBrowserClient } from '@/lib/supabaseBrowser';

type AuthTab = 'signin' | 'signup';

function GoogleLogo() {
  return (
    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get('next') || '/products';
  const queryError = searchParams.get('error');
  const queryErrorDesc = searchParams.get('error_description');

  const [tab, setTab] = useState<AuthTab>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(
    queryError
      ? `การยืนยันตัวตนไม่สำเร็จ (${queryErrorDesc || queryError}) กรุณาลองใหม่อีกครั้ง`
      : null
  );
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Legacy passcode fallback toggle
  const [showPasscodeBox, setShowPasscodeBox] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [showPasscode, setShowPasscode] = useState(false);

  const handleGoogleLogin = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setGoogleLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const safeNext = nextPath.startsWith('/') ? nextPath : '/products';
      const redirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo },
      });
      if (error) {
        setErrorMsg(error.message);
        setGoogleLoading(false);
      }
    } catch {
      setErrorMsg('ไม่สามารถเชื่อมต่อ Google Login ได้');
      setGoogleLoading(false);
    }
  };

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim() || !password) {
      setErrorMsg('กรุณากรอกอีเมลและรหัสผ่านให้ครบถ้วน');
      return;
    }

    if (tab === 'signup' && password.length < 6) {
      setErrorMsg('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร');
      return;
    }

    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();

      if (tab === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) {
          setErrorMsg(
            error.message === 'Invalid login credentials'
              ? 'อีเมลหรือรหัสผ่านไม่ถูกต้อง'
              : error.message
          );
          setLoading(false);
          return;
        }

        // Check if user already has a shop
        const meRes = await fetch('/api/shops/me');
        if (meRes.ok) {
          const meData = await meRes.json();
          if (!meData.shop) {
            router.replace('/onboarding');
            router.refresh();
            return;
          }
        }

        router.replace(nextPath.startsWith('/') ? nextPath : '/products');
        router.refresh();
      } else {
        const safeNext = nextPath.startsWith('/') ? nextPath : '/products';
        const emailRedirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(safeNext)}`;
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo },
        });
        if (error) {
          setErrorMsg(error.message);
          setLoading(false);
          return;
        }

        if (data.session) {
          router.replace('/onboarding');
          router.refresh();
          return;
        }

        setInfoMsg(
          'สมัครสมาชิกสำเร็จ! กรุณาตรวจสอบอีเมลของคุณเพื่อคลิกลิงก์ยืนยันตัวตนก่อนเข้าสู่ระบบ'
        );
        setLoading(false);
      }
    } catch {
      setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    if (!email.trim()) {
      setErrorMsg('กรุณากรอกอีเมลในช่องด้านบนก่อนกดลืมรหัสผ่าน');
      return;
    }
    setLoading(true);
    try {
      const supabase = createSupabaseBrowserClient();
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: `${window.location.origin}/auth/callback?next=/settings?tab=account`,
      });
      if (error) {
        setErrorMsg(error.message);
      } else {
        setInfoMsg('ส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลของคุณแล้วครับ');
      }
    } catch {
      setErrorMsg('ไม่สามารถส่งอีเมลรีเซ็ตรหัสผ่านได้');
    } finally {
      setLoading(false);
    }
  };

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) {
      setErrorMsg('กรุณากรอกรหัสผ่านร้าน');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/auth/passcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(data.error || 'รหัสผ่านไม่ถูกต้อง');
        setLoading(false);
        return;
      }

      router.replace(nextPath.startsWith('/') ? nextPath : '/products');
      router.refresh();
    } catch {
      setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้');
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#fafafa] flex items-center justify-center p-5">
      <div className="w-full max-w-sm bg-white rounded-2xl border border-zinc-200 overflow-hidden shadow-sm">
        <div className="p-7 sm:p-8 space-y-5">
          {/* Brand Header */}
          <div className="text-center space-y-2.5">
            <div className="w-11 h-11 rounded-xl bg-zinc-900 text-white flex items-center justify-center mx-auto">
              <Gem className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-semibold text-zinc-900 tracking-tight">
                Crystal Inventory
              </h1>
              <p className="text-xs text-zinc-500 mt-0.5">
                ระบบบริหารสต็อกหินและบัญชีร้านค้า
              </p>
            </div>
          </div>

          {/* Google OAuth Button */}
          <button
            type="button"
            onClick={handleGoogleLogin}
            disabled={googleLoading || loading}
            className="w-full flex items-center justify-center gap-2.5 py-2.5 px-4 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800 text-sm font-medium transition disabled:opacity-50 cursor-pointer"
          >
            <GoogleLogo />
            <span>
              {googleLoading ? 'กำลังเปิดหน้า Google...' : 'ดำเนินการต่อด้วย Google'}
            </span>
          </button>

          <div className="relative flex items-center justify-center">
            <div className="border-t border-zinc-200 w-full" />
            <span className="bg-white px-2.5 text-[11px] text-zinc-400 shrink-0">
              หรือใช้อีเมล
            </span>
            <div className="border-t border-zinc-200 w-full" />
          </div>

          {/* Sign In / Sign Up Tabs */}
          <div className="grid grid-cols-2 p-1 bg-zinc-100 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setTab('signin');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`py-2 rounded-lg transition cursor-pointer ${
                tab === 'signin'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              เข้าสู่ระบบ
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('signup');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`py-2 rounded-lg transition cursor-pointer ${
                tab === 'signup'
                  ? 'bg-white text-zinc-900 shadow-xs'
                  : 'text-zinc-500 hover:text-zinc-800'
              }`}
            >
              สมัครร้านใหม่
            </button>
          </div>

          {/* Email + Password Form */}
          <form onSubmit={handleEmailAuth} className="space-y-3.5">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-zinc-400" />
                <span>อีเมล</span>
              </label>
              <input
                type="email"
                autoComplete="email"
                placeholder="name@shop.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                className="w-full px-3.5 py-2.5 text-sm bg-zinc-50 border border-zinc-200 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 text-zinc-900"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-medium text-zinc-700 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-zinc-400" />
                  <span>รหัสผ่าน</span>
                </label>
                {tab === 'signin' && (
                  <button
                    type="button"
                    onClick={handleForgotPassword}
                    className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
                  >
                    ลืมรหัสผ่าน?
                  </button>
                )}
              </div>

              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={tab === 'signin' ? 'current-password' : 'new-password'}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (errorMsg) setErrorMsg(null);
                  }}
                  className="w-full pl-3.5 pr-10 py-2.5 text-sm bg-zinc-50 border border-zinc-200 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 text-zinc-900"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-zinc-400 hover:text-zinc-700 transition"
                  aria-label="แสดง/ซ่อนรหัสผ่าน"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-medium flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading || googleLoading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-sm font-semibold transition cursor-pointer"
            >
              <span>
                {loading
                  ? 'กำลังดำเนินการ...'
                  : tab === 'signin'
                  ? 'เข้าสู่ระบบ'
                  : 'สร้างบัญชีฟรี'}
              </span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          {/* Legacy Passcode Fallback */}
          <div className="pt-2 border-t border-zinc-100">
            <button
              type="button"
              onClick={() => setShowPasscodeBox((v) => !v)}
              className="w-full flex items-center justify-between text-[11px] font-medium text-zinc-400 hover:text-zinc-700 py-1 cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <KeyRound className="w-3 h-3" />
                <span>เข้าสู่ระบบด้วยรหัสผ่านร้านเดิม (Passcode)</span>
              </span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${
                  showPasscodeBox ? 'rotate-180' : ''
                }`}
              />
            </button>

            {showPasscodeBox && (
              <form onSubmit={handlePasscodeSubmit} className="mt-2.5 flex gap-2">
                <div className="relative flex-1">
                  <input
                    type={showPasscode ? 'text' : 'password'}
                    inputMode="text"
                    placeholder="รหัสผ่านร้านเดิม"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    className="w-full pl-3 pr-9 py-2 text-xs font-mono bg-zinc-50 border border-zinc-200 rounded-lg focus:bg-white focus:outline-none focus:border-zinc-900"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscode((v) => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                    aria-label="แสดง/ซ่อนรหัสผ่านร้าน"
                  >
                    {showPasscode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-3 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-900 text-white text-xs font-semibold cursor-pointer"
                >
                  เข้าใช้
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#fafafa] flex items-center justify-center text-xs text-zinc-400">
          กำลังโหลด...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
