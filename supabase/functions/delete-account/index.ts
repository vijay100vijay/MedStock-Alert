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

    const { data: authData, error: authError } = await admin.auth.getUser(token);
    const user = authData?.user;
    if (authError || !user) return respond({ error: 'Your session is invalid or expired. Sign in again.' }, 401);

    const appMetadata = user.app_metadata || {};
    const providers = Array.isArray(appMetadata.providers) ? appMetadata.providers : [];
    if (appMetadata.provider !== 'google' || providers.length !== 1 || providers[0] !== 'google') {
      return respond({ error: 'MedStock account deletion requires the authenticated Google-only account.' }, 403);
    }

    const { data: assuranceData, error: assuranceError } = await admin.auth.mfa.getAuthenticatorAssuranceLevel(token);
    if (assuranceError || assuranceData?.currentLevel !== 'aal2') {
      return respond({ error: 'Complete the six-digit authenticator verification before deleting your MedStock account.' }, 403);
    }

    if (providers.includes('google')) {
      const { data: assuranceData, error: assuranceError } = await admin.auth.mfa.getAuthenticatorAssuranceLevel(token);
      if (assuranceError || assuranceData?.currentLevel !== 'aal2') {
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
