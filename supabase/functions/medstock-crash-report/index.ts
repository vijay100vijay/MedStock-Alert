import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2.121.0/cors";

const allowedScreens = new Set([
  "dashboard", "inventory", "movements", "discarded", "alerts",
  "notifications", "equipment", "reports", "settings", "unknown",
]);
const allowedEvents = new Set([
  "window_error", "unhandled_rejection", "native_bridge_error", "manual_test",
]);

const response = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

// Current Supabase projects expose named key maps; retain legacy variables for
// projects that have not migrated yet. Never return or log these values.
function getDefaultKey(mapEnv: string, legacyEnv: string): string {
  const rawMap = Deno.env.get(mapEnv);
  if (rawMap) {
    try {
      const keys = JSON.parse(rawMap);
      if (keys && typeof keys.default === "string" && keys.default) return keys.default;
    } catch {
      // Fall back to the legacy single-key environment variable.
    }
  }
  return Deno.env.get(legacyEnv) || "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const tokenMatch = authHeader.match(/^Bearer[ \t]+(.+)$/i);
  if (!tokenMatch) return response({ error: "Authentication required" }, 401);

  const raw = await req.text();
  if (raw.length > 2048) return response({ error: "Report is too large" }, 413);

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(raw);
  } catch {
    return response({ error: "Invalid report" }, 400);
  }

  const allowedKeys = ["app_version", "platform", "os_major", "event_type", "app_screen"];
  if (!payload || typeof payload !== "object" || Array.isArray(payload) ||
      Object.keys(payload).some((key) => !allowedKeys.includes(key)) ||
      Object.keys(payload).length !== allowedKeys.length ||
      !allowedKeys.every((key) => Object.hasOwn(payload, key))) {
    return response({ error: "Invalid report fields" }, 400);
  }

  const appVersion = String(payload.app_version || "");
  const platform = String(payload.platform || "");
  const eventType = String(payload.event_type || "");
  const appScreen = String(payload.app_screen || "");
  const osMajor = payload.os_major === null ? null : Number(payload.os_major);
  if (!/^[0-9]{1,3}[.][0-9]{1,3}[.][0-9]{1,3}(?:[-+][A-Za-z0-9.-]+)?$/.test(appVersion) ||
      !["android", "ios", "web", "unknown"].includes(platform) ||
      !allowedEvents.has(eventType) || !allowedScreens.has(appScreen) ||
      (osMajor !== null && (!Number.isInteger(osMajor) || osMajor < 1 || osMajor > 99))) {
    return response({ error: "Invalid report values" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = getDefaultKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
  const serviceKey = getDefaultKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return response({ error: "Crash reporting is not configured" }, 503);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(tokenMatch[1]);
  if (userError || !userData.user) return response({ error: "Authentication required" }, 401);

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const userId = userData.user.id;
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { error: cleanupError } = await admin.from("medstock_crash_reports").delete().lt("created_at", cutoff);
  if (cleanupError) return response({ error: "Report could not be saved" }, 503);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { count, error: countError } = await admin
    .from("medstock_crash_reports")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if (countError) return response({ error: "Report could not be saved" }, 503);
  if ((count || 0) >= 10) return response({ error: "Daily report limit reached" }, 429);

  const errorCode = eventType === "window_error" ? "js_runtime_error"
    : eventType === "unhandled_rejection" ? "promise_rejection"
    : eventType === "native_bridge_error" ? "native_bridge_error"
    : "manual_test";

  const { error: insertError } = await admin.from("medstock_crash_reports").insert({
    user_id: userId,
    app_version: appVersion,
    platform,
    os_major: osMajor,
    event_type: eventType,
    error_code: errorCode,
    app_screen: appScreen,
  });
  if (insertError) return response({ error: "Report could not be saved" }, 503);
  return response({ accepted: true });
});
