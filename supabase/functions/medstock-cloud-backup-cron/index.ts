import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { S3Client, DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "npm:@aws-sdk/client-s3@3.1200.0";

const TABLE = "medstock_backup_metadata";
const PREFS = "medstock_backup_preferences";
const GUARD = "medstock_backup_cron_guard";
const BUCKET = "medstock-backups";
const FORMAT = "medstock-cloud-backup";
const MAX_BYTES = 50 * 1024 * 1024;
const RETAIN_BACKUPS = 30;
const CONCURRENCY = 2;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-medstock-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function constantTimeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function sha256Hex(bytes: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (value) => value.toString(16).padStart(2, "0")).join("");
}

function localDateKey(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  if (!values.year || !values.month || !values.day) throw new Error("Could not determine the user's local calendar date.");
  return values.year + "-" + values.month + "-" + values.day;
}

function makeR2Client() {
  const accountId = Deno.env.get("R2_ACCOUNT_ID");
  const accessKeyId = Deno.env.get("R2_ACCESS_KEY_ID");
  const secretAccessKey = Deno.env.get("R2_SECRET_ACCESS_KEY");
  const bucketName = Deno.env.get("R2_BUCKET_NAME");
  const count = [accountId, accessKeyId, secretAccessKey, bucketName].filter(Boolean).length;
  if (count === 0) return { backend: "supabase" as const, client: null, bucket: null };
  if (count !== 4) throw new Error("R2 configuration is incomplete. No backup objects were changed.");
  return {
    backend: "r2" as const,
    bucket: bucketName!,
    client: new S3Client({
      region: "auto",
      endpoint: "https://" + accountId + ".r2.cloudflarestorage.com",
      forcePathStyle: true,
      credentials: { accessKeyId: accessKeyId!, secretAccessKey: secretAccessKey! },
    }),
  };
}

async function bodyToBytes(body: any): Promise<Uint8Array> {
  if (!body) throw new Error("Cloud storage returned an empty object.");
  if (typeof body.transformToByteArray === "function") {
    const bytes = await body.transformToByteArray();
    if (bytes.byteLength > MAX_BYTES) throw new Error("Cloud backup exceeds the supported 50 MiB limit.");
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const part of body) {
    const chunk = part instanceof Uint8Array ? part : new Uint8Array(part);
    total += chunk.byteLength;
    if (total > MAX_BYTES) throw new Error("Cloud backup exceeds the supported 50 MiB limit.");
    chunks.push(chunk);
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

async function readObject(admin: ReturnType<typeof createClient>, r2: ReturnType<typeof makeR2Client>, key: string, backend: string) {
  if (backend === "r2") {
    if (r2.backend !== "r2") throw new Error("This snapshot is in R2 but R2 credentials are not configured.");
    const result = await r2.client!.send(new GetObjectCommand({ Bucket: r2.bucket!, Key: key }));
    return await bodyToBytes(result.Body);
  }
  const { data, error } = await admin.storage.from(BUCKET).download(key);
  if (error || !data) throw new Error("Could not download the latest encrypted snapshot: " + (error?.message || "object missing"));
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.byteLength > MAX_BYTES) throw new Error("Cloud backup exceeds the supported 50 MiB limit.");
  return bytes;
}

async function writeObject(admin: ReturnType<typeof createClient>, r2: ReturnType<typeof makeR2Client>, key: string, bytes: Uint8Array, backend: string) {
  if (backend === "r2") {
    if (r2.backend !== "r2") throw new Error("R2 credentials are not configured.");
    await r2.client!.send(new PutObjectCommand({
      Bucket: r2.bucket!, Key: key, Body: bytes,
      ContentType: "application/octet-stream", CacheControl: "no-store",
    }));
    return;
  }
  const { error } = await admin.storage.from(BUCKET).upload(
    key, new Blob([bytes], { type: "application/octet-stream" }),
    { contentType: "application/octet-stream", upsert: false, cacheControl: "no-store" },
  );
  if (error) throw new Error("Could not upload the immutable daily snapshot: " + error.message);
}

async function removeObject(admin: ReturnType<typeof createClient>, r2: ReturnType<typeof makeR2Client>, key: string, backend: string) {
  if (backend === "r2") {
    if (r2.backend !== "r2") throw new Error("R2 credentials are not configured; the old backup was preserved.");
    await r2.client!.send(new DeleteObjectCommand({ Bucket: r2.bucket!, Key: key }));
    return;
  }
  const { error } = await admin.storage.from(BUCKET).remove([key]);
  if (error) throw new Error(error.message);
}

async function processUser(
  admin: ReturnType<typeof createClient>,
  r2: ReturnType<typeof makeR2Client>,
  pref: Record<string, any>,
  now: Date,
) {
  const userId = String(pref.user_id || "");
  const timeZone = String(pref.timezone_name || "UTC");
  if (!userId || !pref.latest_storage_path || !pref.latest_sha256 || !pref.latest_uploaded_at) {
    return { status: "skipped" as const, reason: "latest-snapshot-not-ready" };
  }

  let currentDate: string;
  let uploadedDate: string;
  try {
    currentDate = localDateKey(now, timeZone);
    uploadedDate = localDateKey(new Date(pref.latest_uploaded_at), timeZone);
  } catch {
    return { status: "failed" as const, reason: "invalid-timezone" };
  }

  // A user who has not uploaded a newer snapshot since the last daily archive
  // does not consume another retention slot while inactive or uninstalled.
  if (Date.parse(pref.latest_uploaded_at) <= 0) return { status: "failed" as const, reason: "invalid-latest-timestamp" };

  const { data: existingToday, error: todayError } = await admin
    .from(TABLE).select("backup_id")
    .eq("user_id", userId).eq("backup_type", "daily").eq("period_key", "daily-" + currentDate)
    .maybeSingle();
  if (todayError) throw new Error("Could not check today's daily archive: " + todayError.message);
  if (existingToday) return { status: "skipped" as const, reason: "already-backed-up-today" };

  const { data: lastRows, error: lastError } = await admin
    .from(TABLE).select("created_at")
    .eq("user_id", userId).eq("backup_type", "daily")
    .order("created_at", { ascending: false }).limit(1);
  if (lastError) throw new Error("Could not read daily backup history: " + lastError.message);
  const lastCreated = lastRows?.[0]?.created_at ? Date.parse(lastRows[0].created_at) : 0;
  const latestUploaded = Date.parse(pref.latest_uploaded_at);
  if (lastCreated && latestUploaded <= lastCreated) {
    return { status: "skipped" as const, reason: "no-newer-snapshot-since-last-archive", uploadedDate };
  }

  const backend = String(pref.latest_storage_backend || "supabase");
  if (backend !== "supabase" && backend !== "r2") throw new Error("Unsupported latest snapshot storage backend.");
  const latestBytes = await readObject(admin, r2, String(pref.latest_storage_path), backend);
  if (latestBytes.byteLength !== Number(pref.latest_byte_size) ||
      await sha256Hex(latestBytes) !== String(pref.latest_sha256)) {
    throw new Error("The latest encrypted snapshot did not match its verified metadata.");
  }

  let envelope: Record<string, unknown>;
  try { envelope = JSON.parse(new TextDecoder().decode(latestBytes)); }
  catch { throw new Error("The latest encrypted snapshot is malformed."); }
  if (envelope?.format !== FORMAT || ![1, 2].includes(Number(envelope.version)) ||
      envelope.algorithm !== "AES-256-GCM" || envelope.userId !== userId) {
    throw new Error("The latest encrypted snapshot does not belong to this Google account.");
  }

  const digest = await sha256Hex(latestBytes);
  const backupId = crypto.randomUUID();
  const periodKey = "daily-" + currentDate;
  const dailyPath = userId + "/daily/" + periodKey + "/" + backupId + ".msbak";

  await writeObject(admin, r2, dailyPath, latestBytes, backend);
  let verifyBytes: Uint8Array;
  try { verifyBytes = await readObject(admin, r2, dailyPath, backend); }
  catch (error) {
    await removeObject(admin, r2, dailyPath, backend).catch(() => {});
    throw new Error("Daily archive upload verification failed: " + (error instanceof Error ? error.message : "download failed"));
  }
  if (await sha256Hex(verifyBytes) !== digest) {
    await removeObject(admin, r2, dailyPath, backend).catch(() => {});
    throw new Error("Daily archive SHA-256 verification failed.");
  }

  const { error: insertError } = await admin.from(TABLE).insert({
    backup_id: backupId,
    user_id: userId,
    backup_type: "daily",
    period_key: periodKey,
    storage_path: dailyPath,
    storage_backend: backend,
    sha256: digest,
    byte_size: verifyBytes.byteLength,
    schema_version: 1,
    created_at: now.toISOString(),
  });
  if (insertError) {
    await removeObject(admin, r2, dailyPath, backend).catch(() => {});
    const { data: winner, error: winnerError } = await admin.from(TABLE).select("backup_id")
      .eq("user_id", userId).eq("backup_type", "daily").eq("period_key", periodKey).maybeSingle();
    if (!winnerError && winner) return { status: "skipped" as const, reason: "daily-backup-created-by-another-run" };
    throw new Error("Could not record the verified daily archive: " + insertError.message);
  }

  const { data: history, error: historyError } = await admin.from(TABLE)
    .select("backup_id,user_id,storage_path,storage_backend")
    .eq("user_id", userId).eq("backup_type", "daily")
    .order("created_at", { ascending: false });
  if (historyError) {
    console.error("Daily backup saved but retention inspection failed for a user; no old copies were deleted.");
    return { status: "created" as const, reason: "retention-check-pending" };
  }

  let pruned = 0;
  for (const old of (Array.isArray(history) ? history : []).slice(RETAIN_BACKUPS)) {
    const oldBackend = String(old.storage_backend || "supabase");
    await removeObject(admin, r2, String(old.storage_path), oldBackend);
    const { error: rowError } = await admin.from(TABLE).delete()
      .eq("backup_id", old.backup_id).eq("user_id", userId);
    if (rowError) throw new Error("Old backup object was removed but its metadata could not be removed: " + rowError.message);
    pruned += 1;
  }
  return { status: "created" as const, pruned, byteSize: verifyBytes.byteLength, backend };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const cronSecret = request.headers.get("x-medstock-cron-secret") || "";
  if (!url || !serviceRoleKey || cronSecret.length < 32) {
    return json(503, { error: "Scheduled backup service is not configured." });
  }

  try {
    const admin = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: guard, error: guardError } = await admin.from(GUARD)
      .select("token_sha256").eq("singleton", true).maybeSingle();
    if (guardError || !guard?.token_sha256) {
      console.error("Scheduled backup guard is not configured.");
      return json(503, { error: "Scheduled backup authorization is not configured." });
    }
    const suppliedHash = await sha256Hex(new TextEncoder().encode(cronSecret));
    if (!constantTimeEqual(suppliedHash, String(guard.token_sha256))) {
      return json(401, { error: "Unauthorized scheduled backup request." });
    }

    const r2 = makeR2Client();
    const { data: preferences, error: preferencesError } = await admin.from(PREFS)
      .select("user_id,timezone_name,latest_storage_backend,latest_storage_path,latest_sha256,latest_byte_size,latest_uploaded_at")
      .order("updated_at", { ascending: true });
    if (preferencesError) throw new Error("Could not read scheduled backup preferences: " + preferencesError.message);

    const all = Array.isArray(preferences) ? preferences : [];
    let cursor = 0, created = 0, skipped = 0, failed = 0, pruned = 0;
    const worker = async () => {
      while (true) {
        const index = cursor++;
        if (index >= all.length) return;
        try {
          const result = await processUser(admin, r2, all[index], new Date());
          if (result.status === "created") { created += 1; pruned += Number(result.pruned || 0); }
          else if (result.status === "skipped") skipped += 1;
        } catch (error) {
          failed += 1;
          console.error("Scheduled cloud backup failed for one account:", error instanceof Error ? error.message : "unknown error");
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, all.length) }, () => worker()));
    return json(200, { ok: failed === 0, users: all.length, created, skipped, failed, pruned, storage: r2.backend });
  } catch (error) {
    console.error("Scheduled MedStock cloud backup failed:", error instanceof Error ? error.message : "unknown error");
    return json(500, { error: "Scheduled cloud backup did not finish. Existing backups were preserved." });
  }
});
