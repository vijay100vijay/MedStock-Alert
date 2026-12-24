import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}
function html(message: string, ok = true) {
  const safe = message.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  return new Response(
    `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MedStock device security</title><body style="font-family:system-ui;background:#f3f6f8;color:#1c3444;padding:32px"><main style="max-width:560px;margin:7vh auto;background:white;padding:28px;border-radius:16px"><h1 style="font-size:22px">${ok ? "MedStock Alert" : "MedStock security notice"}</h1><p style="line-height:1.65">${safe}</p><p>You may close this page and return to MedStock.</p></main></body></html>`,
    { status: ok ? 200 : 400, headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } },
  );
}
function adminKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys.default === "string" && keys.default) return keys.default;
    } catch { /* use legacy key below */ }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("Server-side Supabase admin key is not configured.");
}
function decodeClaims(jwt: string): Record<string, unknown> {
  const part = jwt.split(".")[1];
  if (!part) throw new Error("Invalid access token.");
  const normalized = part.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "=")));
}
async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, "0")).join("");
}
function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map(b => b.toString(16).padStart(2, "0")).join("");
}
function validUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
function cleanLabel(value: unknown): string {
  const label = String(value || "Unknown device").replace(/[<>\r\n]/g, " ").trim();
  return label.slice(0, 100) || "Unknown device";
}
function pageUrl(action: string, token: string): string {
  const base = Deno.env.get("SUPABASE_URL")!;
  return `${base}/functions/v1/device-approval?action=${action}&token=${encodeURIComponent(token)}`;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) return json({ error: "Supabase URL is not configured." }, 500);
  const admin = createClient(url, adminKey(), { auth: { persistSession: false, autoRefreshToken: false } });

  if (req.method === "GET") {
    const action = new URL(req.url).searchParams.get("action");
    const token = new URL(req.url).searchParams.get("token") || "";
    if (!["approve", "deny"].includes(action || "") || !/^[a-f0-9]{64}$/.test(token)) {
      return html("This device approval link is invalid or incomplete.", false);
    }
    const tokenHash = await sha256(token);
    const { data: request, error } = await admin.from("device_approval_requests")
      .select("id,user_id,session_id,device_label,status,expires_at")
      .eq("token_hash", tokenHash).maybeSingle();
    if (error || !request) return html("This approval link is invalid or has already been used.", false);
    if (request.status !== "pending" || new Date(request.expires_at).getTime() <= Date.now()) {
      return html("This approval request has expired or has already been decided.", false);
    }
    const approved = action === "approve";
    const { error: updateError } = await admin.from("device_approval_requests")
      .update({ status: approved ? "approved" : "denied", decided_at: new Date().toISOString() })
      .eq("id", request.id).eq("status", "pending");
    if (updateError) return html("The security decision could not be saved. Please retry from the email.", false);
    if (approved) {
      const { error: trustError } = await admin.from("trusted_device_sessions").upsert({
        session_id: request.session_id,
        user_id: request.user_id,
        device_label: request.device_label,
        approved_at: new Date().toISOString(),
        revoked_at: null,
        last_seen_at: new Date().toISOString(),
      }, { onConflict: "session_id" });
      if (trustError) return html("The device decision was recorded, but the trusted-device entry could not be saved. Contact support.", false);
      return html("Device approved. Return to the MedStock app and tap Check approval. This approval applies only to the sign-in session that requested it.");
    }
    await admin.from("trusted_device_sessions").update({ revoked_at: new Date().toISOString() })
      .eq("session_id", request.session_id).eq("user_id", request.user_id);
    return html("Device denied. This sign-in session will not be allowed to access organisation inventory.");
  }

  if (req.method !== "POST") return json({ error: "Use POST or an approval link." }, 405);
  const authorization = req.headers.get("Authorization") || "";
  const jwt = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!jwt) return json({ error: "Sign in before checking device approval." }, 401);

  try {
    const claims = decodeClaims(jwt);
    const sessionId = claims.session_id;
    if (!validUuid(claims.sub) || !validUuid(sessionId)) {
      return json({ error: "The current sign-in session does not contain a valid session identifier. Sign out and sign in again." }, 401);
    }
    const { data: authData, error: authError } = await admin.auth.getUser(jwt);
    const user = authData?.user;
    if (authError || !user || user.id !== claims.sub || !user.email || !user.email_confirmed_at) {
      return json({ error: "Your account session or confirmed email could not be verified." }, 401);
    }
    const provider = user.app_metadata?.provider;
    const providers = Array.isArray(user.app_metadata?.providers) ? user.app_metadata.providers : [];
    if (!["google", "email"].includes(String(provider)) || providers.length !== 1 || providers[0] !== provider) {
      return json({ error: "Use a verified Google or email/password MedStock account." }, 403);
    }

    const body = await req.json().catch(() => ({}));
    const action = String(body?.action || "status");
    const { data: trusted, error: trustedError } = await admin.from("trusted_device_sessions")
      .select("session_id,approved_at,revoked_at").eq("session_id", sessionId).eq("user_id", user.id).maybeSingle();
    if (trustedError) throw trustedError;
    if (trusted?.approved_at && !trusted.revoked_at) {
      await admin.from("trusted_device_sessions").update({ last_seen_at: new Date().toISOString() })
        .eq("session_id", sessionId).eq("user_id", user.id);
      return json({ status: "approved" });
    }
    if (action === "status") {
      const { data: existing, error } = await admin.from("device_approval_requests")
        .select("status,expires_at").eq("session_id", sessionId).eq("user_id", user.id)
        .order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (error) throw error;
      if (existing?.status === "denied") return json({ status: "denied" });
      if (existing?.status === "pending" && new Date(existing.expires_at).getTime() > Date.now()) return json({ status: "pending" });
      return json({ status: "not_requested" });
    }
    if (action !== "request") return json({ error: "Unknown device approval action." }, 400);

    const resendKey = Deno.env.get("RESEND_API_KEY");
    const from = Deno.env.get("DEVICE_APPROVAL_FROM");
    if (!resendKey || !from) {
      return json({
        error: "Secure device approval email is not configured yet. Add RESEND_API_KEY and DEVICE_APPROVAL_FROM to Supabase Edge Function secrets before new-device approvals can be sent.",
        setup_required: true,
      }, 503);
    }

    const deviceLabel = cleanLabel(body?.device_label);
    const token = randomToken();
    const tokenHash = await sha256(token);
    const expiry = new Date(Date.now() + 20 * 60 * 1000).toISOString();
    await admin.from("device_approval_requests").update({ status: "expired", decided_at: new Date().toISOString() })
      .eq("session_id", sessionId).eq("status", "pending");
    const { error: insertError } = await admin.from("device_approval_requests").insert({
      session_id: sessionId, user_id: user.id, token_hash: tokenHash,
      device_label: deviceLabel, expires_at: expiry,
    });
    if (insertError) throw insertError;

    const approveUrl = pageUrl("approve", token);
    const denyUrl = pageUrl("deny", token);
    const safeDevice = deviceLabel.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${resendKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [user.email],
        subject: "Approve a new MedStock Alert sign-in",
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:auto;color:#183448"><h2>New MedStock sign-in request</h2><p>A sign-in is trying to access your organisation inventory.</p><p><strong>Device:</strong> ${safeDevice}<br><strong>Email:</strong> ${user.email}<br><strong>Request expires:</strong> 20 minutes</p><p>Approve only if you started this sign-in.</p><p><a href="${approveUrl}" style="display:inline-block;background:#0f8b83;color:white;padding:12px 20px;border-radius:8px;text-decoration:none">Approve this device</a></p><p><a href="${denyUrl}" style="color:#b43d3d">Deny this sign-in</a></p><p style="font-size:12px;color:#718394">This link is single-use and applies only to the current sign-in session. If you did not request it, choose Deny.</p></div>`,
      }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      await admin.from("device_approval_requests").update({ status: "expired", decided_at: new Date().toISOString() })
        .eq("token_hash", tokenHash);
      console.error("Device approval email delivery failed:", detail.slice(0, 1000));
      return json({ error: "The device approval email could not be delivered. Check the configured sender domain and email-provider settings." }, 502);
    }
    return json({ status: "pending", expires_at: expiry, sent_to: user.email });
  } catch (error) {
    console.error("Device approval error:", error instanceof Error ? error.message : "Unknown error");
    return json({ error: error instanceof Error ? error.message : "Device approval failed." }, 500);
  }
});
