import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

function adminKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys.default === "string" && keys.default) return keys.default;
    } catch { /* use legacy service-role key below */ }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("Server-side Supabase admin key is not configured.");
}

function hasVerifiedTotp(factors: unknown): boolean {
  if (!factors || typeof factors !== "object") return false;
  const totp = (factors as { totp?: unknown[] }).totp;
  return Array.isArray(totp) && totp.some((factor: unknown) =>
    !!factor && typeof factor === "object" && (factor as { status?: unknown }).status === "verified"
  );
}

async function hasVerifiedTotpForSession(url: string, jwt: string): Promise<boolean> {
  const publicKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY");
  if (!publicKey) throw new Error("Supabase public Auth key is not configured.");
  const userClient = createClient(url, publicKey, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await userClient.auth.mfa.listFactors();
  if (error) throw error;
  return hasVerifiedTotp(data);
}

function decodeClaims(jwt: string): Record<string, unknown> {
  const part = jwt.split(".")[1];
  if (!part) throw new Error("Invalid access token.");
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
}

function validUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function cleanLabel(value: unknown): string {
  const label = String(value || "Unknown device").replace(/[<>\r\n]/g, " ").trim();
  return label.slice(0, 100) || "Unknown device";
}

async function activateSession(admin: any, userId: string, sessionId: string, deviceLabel: string): Promise<boolean> {
  const { data, error } = await admin.rpc("activate_medstock_device_session", {
    p_user_id: userId,
    p_session_id: sessionId,
    p_device_label: deviceLabel,
  });
  if (error) throw error;
  return data === true;
}

async function releaseSession(admin: any, userId: string, sessionId: string): Promise<boolean> {
  const now = new Date().toISOString();
  const { error: revokeError } = await admin.from("trusted_device_sessions")
    .update({ revoked_at: now })
    .eq("user_id", userId)
    .eq("session_id", sessionId)
    .is("revoked_at", null);
  if (revokeError) throw revokeError;
  const { data, error } = await admin.rpc("release_medstock_active_session", {
    p_user_id: userId,
    p_session_id: sessionId,
  });
  if (error) throw error;
  return data === true;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  if (!url) return json({ error: "Supabase URL is not configured." }, 500);

  try {
    const body = await req.json().catch(() => ({}));
    const authorization = req.headers.get("Authorization") || "";
    const jwt = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!jwt) return json({ error: "Sign in before activating this device." }, 401);

    const claims = decodeClaims(jwt);
    const userId = claims.sub;
    const sessionId = claims.session_id;
    if (!validUuid(userId) || !validUuid(sessionId)) {
      return json({ error: "The sign-in session is invalid. Sign out and sign in again." }, 401);
    }

    const admin = createClient(url, adminKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authData, error: authError } = await admin.auth.getUser(jwt);
    const user = authData?.user;
    if (authError || !user || user.id !== userId || !user.email || !user.email_confirmed_at) {
      return json({ error: "Your verified MedStock account session could not be confirmed." }, 401);
    }

    const provider = String(user.app_metadata?.provider || "");
    const providers = Array.isArray(user.app_metadata?.providers)
      ? user.app_metadata.providers.map((item: unknown) => String(item))
      : [];
    if (!["google", "email"].includes(provider) || !providers.length ||
        providers.some((item: string) => !["google", "email"].includes(item))) {
      return json({ error: "Use a verified Google or email/password MedStock account." }, 403);
    }

    const action = String(body?.action || "status");
    if (action === "release") {
      const released = await releaseSession(admin, user.id, sessionId);
      return json({ released });
    }
    if (action !== "status" && action !== "activate") {
      return json({ error: "Unknown device-session action." }, 400);
    }

    const { data: trusted, error: trustedError } = await admin.from("trusted_device_sessions")
      .select("session_id,approved_at,revoked_at")
      .eq("user_id", user.id)
      .eq("session_id", sessionId)
      .maybeSingle();
    if (trustedError) throw trustedError;
    if (trusted?.revoked_at) {
      return json({
        status: "session_replaced",
        error: "Another device completed two-factor sign-in. This session has been signed out.",
      });
    }

    // Google-linked accounts must complete TOTP and retain a verified TOTP
    // factor. This also applies when they use a linked email/password credential.
    // The factor lookup prevents a stale AAL2 token from restoring a session
    // after the account's authenticator factor has been removed.
    const requiresTotp = providers.includes("google");
    const assuranceLevel = String(claims.aal || "aal1");
    if (requiresTotp && (
      assuranceLevel !== "aal2" ||
      !(await hasVerifiedTotpForSession(url, jwt))
    )) {
      return json({ status: "mfa_required", second_factor: "totp" }, 403);
    }

    const deviceLabel = cleanLabel(body?.device_label);
    const activated = await activateSession(admin, user.id, sessionId, deviceLabel);
    if (!activated) {
      return json({ error: "This device session could not be activated. Sign in again." }, 409);
    }

    return json({
      status: "approved",
      second_factor: requiresTotp ? "totp_verified" : "not_required",
    });
  } catch (error) {
    console.error("MedStock device session error:", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "The device session could not be verified. Please sign in again." }, 500);
  }
});
