import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { S3Client, DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "npm:@aws-sdk/client-s3@3.1200.0";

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
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

function validDailyPeriod(value: unknown): value is string {
  if (typeof value !== "string" || !/^daily-\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const match = value.match(/^daily-(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

async function sha256Hex(bytes: Uint8Array) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (value) => value.toString(16).padStart(2, "0")).join("");
}

async function bodyToBytes(body: any): Promise<Uint8Array> {
  if (!body) throw new Error("Cloud storage returned an empty object.");
  if (typeof body.transformToByteArray === "function") return await body.transformToByteArray();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const part of body) {
    const chunk = part instanceof Uint8Array ? part : new Uint8Array(part);
    chunks.push(chunk);
    total += chunk.byteLength;
    if (total > MAX_BYTES) throw new Error("Cloud backup exceeds the supported 50 MiB limit.");
  }
  const result = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

function makeR2Client() {
  const accountId = Deno.env.get("R2_ACCOUNT_ID");
  const accessKeyId = Deno.env.get("R2_ACCESS_KEY_ID");
  const secretAccessKey = Deno.env.get("R2_SECRET_ACCESS_KEY");
  const bucketName = Deno.env.get("R2_BUCKET_NAME");
  const configuredCount = [accountId, accessKeyId, secretAccessKey, bucketName].filter(Boolean).length;
  if (configuredCount === 0) return { backend: "supabase" as const, client: null, bucket: null };
  if (configuredCount !== 4) throw new Error("R2 configuration is incomplete. No backup objects were changed.");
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

async function readObject(admin: ReturnType<typeof createClient>, r2: ReturnType<typeof makeR2Client>, key: string) {
  if (r2.backend === "r2") {
    const result = await r2.client!.send(new GetObjectCommand({ Bucket: r2.bucket!, Key: key }));
    return await bodyToBytes(result.Body);
  }
  const { data, error } = await admin.storage.from(BUCKET).download(key);
  if (error || !data) throw new Error("Could not download the latest encrypted snapshot: " + (error?.message || "missing object"));
  const bytes = new Uint8Array(await data.arrayBuffer());
  if (bytes.byteLength > MAX_BYTES) throw new Error("Latest encrypted snapshot exceeds 50 MiB.");
  return bytes;
}

async function writeObject(admin: ReturnType<typeof createClient>, r2: ReturnType<typeof makeR2Client>, key: string, bytes: Uint8Array) {
  if (r2.backend === "r2") {
    await r2.client!.send(new PutObjectCommand({
      Bucket: r2.bucket!,
      Key: key,
      Body: bytes,
      ContentType: "application/octet-stream",
      CacheControl: "no-store",
    }));
    return;
  }
  const { error } = await admin.storage.from(BUCKET).upload(
    key,
    new Blob([bytes], { type: "application/octet-stream" }),
    { contentType: "application/octet-stream", upsert: false, cacheControl: "no-store" },
  );
  if (error) throw new Error("Could not upload the immutable daily snapshot: " + error.message);
}

async function removeObject(admin: ReturnType<typeof createClient>, r2: ReturnType<typeof makeR2Client>, key: string, backend: string) {
  if (backend === "r2") {
    if (r2.backend !== "r2") throw new Error("R2 is not configured; an existing R2 backup was kept safely.");
    await r2.client!.send(new DeleteObjectCommand({ Bucket: r2.bucket!, Key: key }));
    return;
  }
  const { error } = await admin.storage.from(BUCKET).remove([key]);
  if (error) throw new Error(error.message);
}

async function safeRemove(
  admin: ReturnType<typeof createClient>,
  r2: ReturnType<typeof makeR2Client>,
  path: string,
  backupId: string,
  userId: string,
  backend: string,
) {
  await removeObject(admin, r2, path, backend || "supabase");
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
    const r2 = makeR2Client();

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
    let latestBytes: Uint8Array;
    try { latestBytes = await readObject(admin, r2, latestPath); }
    catch (error) {
      if (String(error instanceof Error ? error.message : error).includes("missing object")) {
        return json(200, { created: false, reason: "no-latest-snapshot" });
      }
      throw error;
    }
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

    await writeObject(admin, r2, dailyPath, latestBytes);
    let verifiedBytes: Uint8Array;
    try { verifiedBytes = await readObject(admin, r2, dailyPath); }
    catch (error) {
      await removeObject(admin, r2, dailyPath, r2.backend).catch(() => {});
      throw new Error("The daily snapshot could not be verified after upload: " + (error instanceof Error ? error.message : "download failed"));
    }
    if (await sha256Hex(verifiedBytes) !== digest) {
      await removeObject(admin, r2, dailyPath, r2.backend).catch(() => {});
      throw new Error("Daily snapshot integrity verification failed.");
    }

    const createdAt = new Date().toISOString();
    const row = {
      backup_id: backupId,
      user_id: user.id,
      backup_type: "daily",
      period_key: periodKey,
      storage_path: dailyPath,
      storage_backend: r2.backend,
      sha256: digest,
      byte_size: verifiedBytes.byteLength,
      schema_version: 1,
      created_at: createdAt,
    };
    const { error: insertError } = await admin.from(TABLE).insert(row);
    if (insertError) {
      await removeObject(admin, r2, dailyPath, r2.backend).catch(() => {});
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
      .select("backup_id,user_id,storage_path,storage_backend")
      .eq("user_id", user.id)
      .eq("backup_type", "daily")
      .order("created_at", { ascending: false });
    if (historyError) throw new Error("The new backup is saved, but retention history could not be checked: " + historyError.message);

    const oldRows = (Array.isArray(history) ? history : []).slice(RETAIN_BACKUPS);
    for (const oldRow of oldRows) await safeRemove(admin, r2, oldRow.storage_path, oldRow.backup_id, user.id, oldRow.storage_backend || "supabase");

    return json(200, {
      created: true,
      backup_id: backupId,
      period_key: periodKey,
      retained: Math.min(Array.isArray(history) ? history.length : 0, RETAIN_BACKUPS),
      pruned: oldRows.length,
      storage_backend: r2.backend,
      byte_size: verifiedBytes.byteLength,
    });
  } catch (error) {
    console.error("MedStock daily cloud backup failed:", error instanceof Error ? error.message : "unknown error");
    return json(500, { error: error instanceof Error ? error.message : "Daily cloud backup failed." });
  }
});
