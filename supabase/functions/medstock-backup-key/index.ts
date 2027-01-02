import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("Authorization") || "";
  if (!url || !anonKey || !serviceRoleKey || !authorization.startsWith("Bearer ")) {
    return json(503, { error: "Backup key recovery is not configured." });
  }

  try {
    const userClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: userResult, error: userError } = await userClient.auth.getUser();
    const user = userResult?.user;
    if (userError || !user?.id || user.app_metadata?.provider !== "google") {
      return json(401, { error: "A valid Google sign-in is required." });
    }

    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: key, error: keyError } = await admin.rpc("medstock_get_backup_data_key", {
      p_user_id: user.id,
    });
    if (keyError || typeof key !== "string" || key.length < 40) {
      console.error("Managed backup key recovery failed:", keyError?.message || "invalid key response");
      return json(503, { error: "Secure backup key recovery is temporarily unavailable." });
    }
    return json(200, { key, version: 1, algorithm: "AES-256-GCM" });
  } catch (error) {
    console.error("Backup key recovery request failed:", error instanceof Error ? error.message : "unknown error");
    return json(500, { error: "Backup key recovery failed. Please try again." });
  }
});
