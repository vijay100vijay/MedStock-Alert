import { createClient } from 'npm:@supabase/supabase-js@2.121.0';

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
};

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

function getAdminKey(): string {
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS');
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys.default === 'string' && keys.default) return keys.default;
    } catch {
      // Fall through to the legacy service-role key if present.
    }
  }
  const legacy = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (legacy) return legacy;
  throw new Error('Supabase server-side admin key is not configured.');
}

function decodeClaims(token: string): Record<string, unknown> {
  const part = token.split('.')[1];
  if (!part) throw new Error('Invalid access token.');
  const normalized = part.replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')));
}

function validUuid(value: unknown): value is string {
  return typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function hasVerifiedTotp(factors: unknown): boolean {
  if (!factors || typeof factors !== 'object') return false;
  const totp = (factors as { totp?: unknown[] }).totp;
  return Array.isArray(totp) && totp.some((factor: unknown) =>
    !!factor && typeof factor === 'object' && (factor as { status?: unknown }).status === 'verified'
  );
}

async function hasVerifiedTotpForSession(url: string, token: string): Promise<boolean> {
  const publicKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY');
  if (!publicKey) throw new Error('Supabase public Auth key is not configured.');
  const userClient = createClient(url, publicKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await userClient.auth.mfa.listFactors();
  if (error) throw error;
  return hasVerifiedTotp(data);
}


Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers });
  if (req.method !== 'POST') return respond({ error: 'Use POST for account deletion.' }, 405);

  const authorization = req.headers.get('Authorization') || '';
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return respond({ error: 'Sign in again before requesting account deletion.' }, 401);

  try {
    const url = Deno.env.get('SUPABASE_URL');
    if (!url) throw new Error('Supabase URL is not configured.');
    const admin = createClient(url, getAdminKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // getUser validates the token signature, expiry, and account before its claims are used.
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user || !user.email || !user.email_confirmed_at) {
      return respond({ error: 'Your verified session is invalid or expired. Sign in again.' }, 401);
    }

    const appMetadata = user.app_metadata || {};
    const provider = String(appMetadata.provider || '');
    const providers = Array.isArray(appMetadata.providers)
      ? appMetadata.providers.map((item: unknown) => String(item))
      : [];
    if (!['google', 'email'].includes(provider) || !providers.length ||
        providers.some((item: string) => !['google', 'email'].includes(item))) {
      return respond({ error: 'Use a verified Google or email/password MedStock account.' }, 403);
    }

    const claims = decodeClaims(token);
    const sessionId = claims.session_id;
    if (!validUuid(sessionId)) {
      return respond({ error: 'The sign-in session is invalid. Sign out and sign in again.' }, 401);
    }

    // A valid, MFA-verified JWT is not enough after another device replaces it.
    // Require both the trusted-device approval and the current single-session row.
    const { data: trustedSession, error: trustedError } = await admin
      .from('trusted_device_sessions')
      .select('session_id, approved_at, revoked_at')
      .eq('user_id', user.id)
      .eq('session_id', sessionId)
      .maybeSingle();
    if (trustedError) throw trustedError;
    if (!trustedSession || !trustedSession.approved_at || trustedSession.revoked_at) {
      return respond({ error: 'This device session is no longer approved. Sign in again on your current device.' }, 403);
    }

    const { data: activeSession, error: activeError } = await admin
      .from('medstock_active_sessions')
      .select('session_id')
      .eq('user_id', user.id)
      .maybeSingle();
    if (activeError) throw activeError;
    if (!activeSession || activeSession.session_id !== sessionId) {
      return respond({ error: 'This device has been replaced by another sign-in. Sign in again on your current device.' }, 403);
    }

    // Every account linked to Google must complete TOTP, including email/password
    // sign-ins on the same linked account. Email-only accounts do not require TOTP.
    if (providers.includes('google')) {
      const { data: assuranceData, error: assuranceError } =
        await admin.auth.mfa.getAuthenticatorAssuranceLevel(token);
      if (assuranceError || assuranceData?.currentLevel !== 'aal2' ||
          !(await hasVerifiedTotpForSession(url, token))) {
        return respond({ error: 'Complete the six-digit authenticator verification before deleting your MedStock account.' }, 403);
      }
    }

    const { error: cleanupError } = await admin.rpc('prepare_medstock_account_deletion', { p_user_id: user.id });
    if (cleanupError) {
      console.error('Account deletion cleanup failed:', cleanupError.message);
      return respond({ error: 'Account cleanup could not be completed. No Auth account was deleted; please retry or contact support.' }, 500);
    }

    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
    if (deleteError) {
      console.error('Auth account deletion failed:', deleteError.message);
      return respond({ error: 'Organisation cleanup completed, but account deletion did not finish. Please retry or contact support.' }, 500);
    }

    return respond({ ok: true, message: 'Your MedStock account was deleted.' });
  } catch (error) {
    console.error('Account deletion request failed:', error instanceof Error ? error.message : 'Unknown error');
    return respond({ error: 'The account deletion service is temporarily unavailable. Please retry later.' }, 500);
  }
});
