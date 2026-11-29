export const AUTH_COOKIE_NAME = 'vivida_auth';

function isProductionEnv(): boolean {
  return process.env.NODE_ENV === 'production';
}

function getPasscodeSecret(): string | null {
  const envPasscode = process.env.SITE_PASSCODE?.trim();
  if (envPasscode) return envPasscode;
  if (isProductionEnv()) return null;
  return '0654182699';
}

function getSigningSecret(): string | null {
  const envSecret = (process.env.AUTH_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  if (envSecret && !envSecret.includes('your_supabase')) return envSecret;
  if (isProductionEnv()) return null;
  return 'vivida-crystal-passcode-signing-key-2026';
}

async function hmacHex(message: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function checkPasscode(input: string): boolean {
  const passcode = getPasscodeSecret();
  if (!passcode) return false;
  return input.trim() === passcode;
}

export async function createAuthToken(): Promise<string> {
  const passcode = getPasscodeSecret();
  const secret = getSigningSecret();
  if (!passcode || !secret) {
    throw new Error('Authentication secrets (SITE_PASSCODE / AUTH_SECRET) are not configured for production');
  }
  const payload = `vivida:${passcode}`;
  return hmacHex(payload, secret);
}

export async function verifyAuthToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const passcode = getPasscodeSecret();
  const secret = getSigningSecret();
  if (!passcode || !secret) return false;
  const expected = await hmacHex(`vivida:${passcode}`, secret);
  return token === expected;
}
