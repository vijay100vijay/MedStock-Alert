import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const BUCKET = "medstock-backups";
const TABLE = "medstock_backup_metadata";
const FORMAT = "medstock-cloud-backup";
const MAX_BYTES = 50 * 1024 * 1024;
const RETAIN_BACKUPS = 30;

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

function validDailyPeriod(value: unknown): value is string {
  if (typeof value !== "string" || !/^daily-\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [, yearText, monthText, dayText] = value.match(/^daily-(\d{4})-(\d{2})-(\d{2})$/) || [];
  if (!yearText) return false;
  const year = Number(yearText), month = Number(monthText), day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

async function sha256Hex(bytes: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function safeRemove(admin: ReturnType<typeof createClient>, path: string, backupId: string, userId: string) {
  const { error: storageError } = await admin.storage.from(BUCKET).remove([path]);
  if (storageError) throw new Error("Could not remove an extra backup object safely: " + storageError.message);
  const { error: rowError } = await admin.from(TABLE).delete().eq("backup_id", backupId).eq("user_id", userId);
  if (rowError) throw new Error("Could not remove an extra backup record safely: " + rowError.message);
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const authorization = request.headers.get("Authorization") || "";
  if (!url || !anonKey || !serviceRoleKey || !authorization.startsWith("Bearer ")) {
    return json(503, { error: "Daily backup service is not configured." });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const periodKey = body?.period_key;
    if (!validDailyPeriod(periodKey)) return json(400, { error: "A valid local daily backup period is required." });

    const userClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    const user = authData?.user;
    if (authError || !user?.id || user.app_metadata?.provider !== "google") {
      return json(401, { error: "A valid Google sign-in is required." });
    }

    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: existing, error: existingError } = await admin
      .from(TABLE)
      .select("backup_id")
      .eq("user_id", user.id)
      .eq("backup_type", "daily")
      .eq("period_key", periodKey)
      .maybeSingle();
    if (existingError) throw new Error("Could not inspect daily backup history: " + existingError.message);
    if (existing) return json(200, { created: false, reason: "already-backed-up-today", backup_id: existing.backup_id });

    const latestPath = user.id + "/latest/current.msbak";
    const { data: latestBlob, error: latestError } = await admin.storage.from(BUCKET).download(latestPath);
    if (latestError || !latestBlob) {
      return json(200, { created: false, reason: "no-latest-snapshot" });
    }

    const latestBytes = new Uint8Array(await latestBlob.arrayBuffer());
    if (!latestBytes.length || latestBytes.byteLength > MAX_BYTES) {
      return json(413, { error: "Latest encrypted snapshot exceeds the supported 50 MiB limit." });
    }
    const latestText = new TextDecoder().decode(latestBytes);
    let envelope: Record<string, unknown>;
    try { envelope = JSON.parse(latestText); }
    catch { throw new Error("The latest encrypted snapshot is malformed."); }
    if (envelope?.format !== FORMAT || ![1, 2].includes(Number(envelope.version)) ||
        envelope.algorithm !== "AES-256-GCM" || envelope.userId !== user.id) {
      throw new Error("The latest encrypted snapshot does not belong to this Google account.");
    }
    const digest = await sha256Hex(latestBytes);
    const backupId = crypto.randomUUID();
    const dailyPath = user.id + "/daily/" + periodKey + "/" + backupId + ".msbak";

    const { error: uploadError } = await admin.storage.from(BUCKET).upload(
      dailyPath,
      new Blob([latestBytes], { type: "application/octet-stream" }),
      { contentType: "application/octet-stream", upsert: false, cacheControl: "no-store" },
    );
    if (uploadError) throw new Error("Could not create the immutable daily snapshot: " + uploadError.message);

    const { data: verifiedBlob, error: verifyError } = await admin.storage.from(BUCKET).download(dailyPath);
    if (verifyError || !verifiedBlob) {
      await admin.storage.from(BUCKET).remove([dailyPath]);
      throw new Error("The daily snapshot could not be verified after upload.");
    }
    const verifiedBytes = new Uint8Array(await verifiedBlob.arrayBuffer());
    if (await sha256Hex(verifiedBytes) !== digest) {
      await admin.storage.from(BUCKET).remove([dailyPath]);
      throw new Error("Daily snapshot integrity verification failed.");
    }

    const createdAt = new Date().toISOString();
    const row = {
      backup_id: backupId,
      user_id: user.id,
      backup_type: "daily",
      period_key: periodKey,
      storage_path: dailyPath,
      sha256: digest,
      byte_size: verifiedBytes.byteLength,
      schema_version: 1,
      storage_backend: "supabase",
      created_at: createdAt,
    };
    const { error: insertError } = await admin.from(TABLE).insert(row);
    if (insertError) {
      await admin.storage.from(BUCKET).remove([dailyPath]);
      const { data: winner, error: lookupError } = await admin
        .from(TABLE).select("backup_id").eq("user_id", user.id)
        .eq("backup_type", "daily").eq("period_key", periodKey).maybeSingle();
      if (!lookupError && winner) {
        return json(200, { created: false, reason: "already-backed-up-today", backup_id: winner.backup_id });
      }
      throw new Error("Daily backup history could not be recorded: " + insertError.message);
    }

    const { data: history, error: historyError } = await admin
      .from(TABLE)
      .select("backup_id,user_id,storage_path")
      .eq("user_id", user.id)
      .eq("backup_type", "daily")
      .order("created_at", { ascending: false });
    if (historyError) throw new Error("The new backup is saved, but retention history could not be checked: " + historyError.message);

    const oldRows = (Array.isArray(history) ? history : []).slice(RETAIN_BACKUPS);
    for (const oldRow of oldRows) await safeRemove(admin, oldRow.storage_path, oldRow.backup_id, user.id);

    return json(200, {
      created: true,
      backup_id: backupId,
      period_key: periodKey,
      retained: Math.min(Array.isArray(history) ? history.length : 0, RETAIN_BACKUPS),
      pruned: oldRows.length,
      byte_size: verifiedBytes.byteLength,
    });
  } catch (error) {
    console.error("MedStock daily cloud backup failed:", error instanceof Error ? error.message : "unknown error");
    return json(500, { error: error instanceof Error ? error.message : "Daily cloud backup failed." });
  }
});
