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
function decisionConfirmationPage(token: string, intent: "approve" | "deny") {
  const verb = intent === "approve" ? "Approve this device" : "Deny this sign-in";
  const explanation = intent === "approve"
    ? "Only approve if you personally started this MedStock sign-in."
    : "Deny this request if you did not start this sign-in.";
  const safeToken = JSON.stringify(token);
  const safeIntent = JSON.stringify(intent);
  const page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>MedStock device security</title></head><body style="margin:0;padding:28px;background:#f3f6f8;color:#183448;font-family:system-ui,-apple-system,Segoe UI,sans-serif"><main style="max-width:560px;margin:7vh auto;background:#fff;border:1px solid #e0e8ec;border-radius:18px;padding:28px"><div style="font-size:12px;font-weight:700;letter-spacing:1px;color:#0f8b83">MEDSTOCK ALERT · ACCOUNT SECURITY</div><h1 style="font-size:24px;margin:14px 0 8px">${verb}?</h1><p style="line-height:1.6;color:#526879">${explanation}</p><p style="line-height:1.6;color:#526879">Opening this page has not changed your device approval. Press the button below to confirm your decision. This link is single-use and expires after 20 minutes.</p><button id="confirm" type="button" style="border:0;border-radius:10px;padding:13px 18px;background:${intent === "approve" ? "#0f8b83" : "#b43d3d"};color:white;font-weight:700;font-size:15px">${verb}</button><p id="status" role="status" aria-live="polite" style="margin-top:16px;color:#526879"></p></main><script>
const token=${safeToken}, decision=${safeIntent};
document.getElementById("confirm").addEventListener("click", async () => {
  const button=document.getElementById("confirm"), status=document.getElementById("status");
  button.disabled=true; status.textContent="Saving your decision securely…";
  try {
    const response=await fetch(location.pathname,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action:"email_decision",token,decision})});
    const result=await response.json();
    if(!response.ok||!result.ok) throw new Error(result.error||"The decision could not be saved.");
    status.textContent=decision==="approve"?"Device approved. Return to MedStock and tap Check approval.":"Sign-in denied. This session cannot access organisation inventory.";
    button.textContent="Decision saved";
  } catch(error) {
    status.textContent=error.message||"The decision could not be saved. Request a new approval email if the link has expired.";
    button.disabled=false;
  }
});
</script></body></html>`;
  return new Response(page,{status:200,headers:{...headers,"Content-Type":"text/html; charset=utf-8","Referrer-Policy":"no-referrer"}});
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
async function claimActiveSession(admin: any, userId: string, sessionId: string, deviceLabel: string): Promise<boolean> {
  const { data, error } = await admin.rpc("claim_medstock_active_session", {
    p_user_id: userId, p_session_id: sessionId, p_device_label: deviceLabel, p_lease_seconds: 300,
  });
  if (error) throw error;
  return data === true;
}
async function releaseActiveSession(admin: any, userId: string, sessionId: string): Promise<boolean> {
  const { data, error } = await admin.rpc("release_medstock_active_session", {
    p_user_id: userId, p_session_id: sessionId,
  });
  if (error) throw error;
  return data === true;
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
      .select("id,status,expires_at")
      .eq("token_hash", tokenHash).maybeSingle();
    if (error || !request) return html("This approval link is invalid or has already been used.", false);
    if (request.status !== "pending" || new Date(request.expires_at).getTime() <= Date.now()) {
      return html("This approval request has expired or has already been decided.", false);
    }
    // GET only displays a confirmation page. Email security scanners that follow links
    // cannot approve or deny a device without a separate deliberate POST button click.
    return decisionConfirmationPage(token, action as "approve" | "deny");
  }

  if (req.method !== "POST") return json({ error: "Use POST or an approval link." }, 405);
  const body = await req.json().catch(() => ({}));
  if (body?.action === "email_decision") {
    const token = String(body?.token || "");
    const decision = String(body?.decision || "");
    if (!/^[a-f0-9]{64}$/.test(token) || !["approve", "deny"].includes(decision)) {
      return json({ ok: false, error: "This approval confirmation is invalid." }, 400);
    }
    try {
      const tokenHash = await sha256(token);
      const now = new Date().toISOString();
      const { data: request, error: lookupError } = await admin.from("device_approval_requests")
        .select("id,user_id,session_id,device_label,status,expires_at")
        .eq("token_hash", tokenHash).maybeSingle();
      if (lookupError) throw lookupError;
      if (!request || request.status !== "pending" || new Date(request.expires_at).getTime() <= Date.now()) {
        return json({ ok: false, error: "This approval request is invalid, expired, or already decided. Request a new email." }, 409);
      }
      const status = decision === "approve" ? "approved" : "denied";
      const { data: claimed, error: claimError } = await admin.from("device_approval_requests")
        .update({ status, decided_at: now })
        .eq("id", request.id).eq("status", "pending").gt("expires_at", now)
        .select("id").maybeSingle();
      if (claimError) throw claimError;
      if (!claimed) return json({ ok: false, error: "This link has already been used or has expired." }, 409);
      if (decision === "approve") {
        const { data: activated, error: activationError } = await admin.rpc("activate_medstock_device_session", {
          p_user_id: request.user_id,
          p_session_id: request.session_id,
          p_device_label: request.device_label,
        });
        if (activationError || activated !== true) {
          await admin.from("device_approval_requests").update({ status: "pending", decided_at: null }).eq("id", request.id).eq("status", "approved");
          if (activationError) throw activationError;
          return json({ ok: false, error: "This sign-in session is no longer active. Return to MedStock and request a new approval email." }, 409);
        }
      } else {
        await admin.from("trusted_device_sessions").update({ revoked_at: now })
          .eq("session_id", request.session_id).eq("user_id", request.user_id);
        // A denied sign-in must release its claim so the previously approved device can continue.
        await releaseActiveSession(admin, request.user_id, request.session_id);
      }
      return json({ ok: true, status });
    } catch (error) {
      console.error("Device email decision error:", error instanceof Error ? error.message : "Unknown error");
      return json({ ok: false, error: "The security decision could not be saved. Request a new approval email or contact support." }, 500);
    }
  }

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
    if (!["google", "email"].includes(String(provider)) || !providers.length || providers.some((item: unknown) => !["google", "email"].includes(String(item)))) {
      return json({ error: "Use a verified Google or email/password MedStock account." }, 403);
    }

    const action = String(body?.action || "status");
    if (action === "release") {
      const released = await releaseActiveSession(admin, user.id, sessionId);
      return json({ released });
    }
    if (!["status", "request"].includes(action)) return json({ error: "Unknown device approval action." }, 400);
    const deviceLabel = cleanLabel(body?.device_label);
    const ownsSession = await claimActiveSession(admin, user.id, sessionId, deviceLabel);
    if (!ownsSession) {
      // If this is still the approved device, keep it working while a replacement is only awaiting approval.
      // The approval RPC revokes this trusted row atomically when the replacement is actually approved.
      const { data: previousTrusted, error: previousTrustedError } = await admin.from("trusted_device_sessions")
        .select("session_id,approved_at,revoked_at").eq("session_id", sessionId).eq("user_id", user.id).maybeSingle();
      if (previousTrustedError) throw previousTrustedError;
      if (previousTrusted?.approved_at && !previousTrusted.revoked_at) {
        await admin.from("trusted_device_sessions").update({ last_seen_at: new Date().toISOString() })
          .eq("session_id", sessionId).eq("user_id", user.id);
        return json({ status: "approved" });
      }
      return json({
        status: "another_device_active",
        error: "This account is already active on another device. Sign out there before trying again.",
      });
    }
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
