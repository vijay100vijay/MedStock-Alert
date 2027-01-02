import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { S3Client, DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "npm:@aws-sdk/client-s3@3.1200.0";
import { getSignedUrl } from "npm:@aws-sdk/s3-request-presigner@3.1200.0";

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

function safeObjectKey(userId: string, value: unknown): string | null {
  if (typeof value !== "string" || value.length < 3 || value.length > 900) return null;
  if (!value.startsWith(userId + "/") || value.startsWith("/") || value.includes("\\") || value.includes("%")) return null;
  const parts = value.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || !/^[A-Za-z0-9._-]+$/.test(part))) return null;
  if (!/(?:^|\/)(?:latest\/[A-Za-z0-9-]+\.msbak|daily\/daily-\d{4}-\d{2}-\d{2}\/[A-Za-z0-9-]+\.msbak)$/.test(value)) return null;
  return value;
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const authorization = request.headers.get("Authorization") || "";
  if (!url || !anonKey || !authorization.startsWith("Bearer ")) {
    return json(503, { error: "Backup storage signing is not configured." });
  }

  try {
    const userClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: authorization } },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    const user = authData?.user;
    if (authError || !user?.id || user.app_metadata?.provider !== "google") {
      return json(401, { error: "A valid Google sign-in is required." });
    }

    const body = await request.json().catch(() => ({}));
    const operation = body?.operation;
    if (!["put", "get", "delete"].includes(operation)) {
      return json(400, { error: "Unsupported backup storage operation." });
    }
    const key = safeObjectKey(user.id, body?.key);
    if (!key) return json(400, { error: "Backup object path is invalid for this account." });

    const accountId = Deno.env.get("R2_ACCOUNT_ID");
    const accessKeyId = Deno.env.get("R2_ACCESS_KEY_ID");
    const secretAccessKey = Deno.env.get("R2_SECRET_ACCESS_KEY");
    const bucketName = Deno.env.get("R2_BUCKET_NAME");
    const configuredCount = [accountId, accessKeyId, secretAccessKey, bucketName].filter(Boolean).length;
    if (configuredCount === 0) {
      return json(200, { backend: "supabase", configured: false, reason: "r2-not-configured" });
    }
    if (configuredCount !== 4) {
      return json(503, { error: "R2 configuration is incomplete. Existing backups were not changed." });
    }

    const s3 = new S3Client({
      region: "auto",
      endpoint: "https://" + accountId + ".r2.cloudflarestorage.com",
      forcePathStyle: true,
      credentials: { accessKeyId, secretAccessKey },
    });

    const expiresIn = 300;
    let command;
    if (operation === "put") {
      command = new PutObjectCommand({
        Bucket: bucketName,
        Key: key,
        ContentType: "application/octet-stream",
        CacheControl: "no-store",
      });
    } else if (operation === "get") {
      command = new GetObjectCommand({ Bucket: bucketName, Key: key });
    } else {
      command = new DeleteObjectCommand({ Bucket: bucketName, Key: key });
    }

    const signedUrl = await getSignedUrl(s3, command, { expiresIn });
    return json(200, { backend: "r2", configured: true, operation, key, url: signedUrl, expiresIn });
  } catch (error) {
    console.error("R2 backup URL signing failed:", error instanceof Error ? error.message : "unknown error");
    return json(503, { error: "Secure cloud storage access could not be prepared. Local inventory remains unchanged." });
  }
});
