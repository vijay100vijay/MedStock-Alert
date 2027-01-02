import { createClient } from "npm:@supabase/supabase-js@2.121.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2.121.0/cors";

type Json = Record<string, unknown>;
const ok = (body: Json, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

function envKey(mapName: string, legacyName: string): string {
  const raw = Deno.env.get(mapName);
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.default === "string" && parsed.default) return parsed.default;
    } catch { /* fall back to the legacy variable */ }
  }
  return Deno.env.get(legacyName) || "";
}
const cleanText = (value: unknown, max: number) =>
  String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const sha256 = async (value: string) => {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((v) => v.toString(16).padStart(2, "0")).join("");
};
const randomCode = () => {
  const digits = "0123456789", letters = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const random = crypto.getRandomValues(new Uint8Array(10));
  let code = "";
  for (let i = 0; i < 5; i++) code += digits[random[i] % digits.length];
  for (let i = 5; i < 10; i++) code += letters[random[i] % letters.length];
  return code;
};
const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

function safeGroupPayload(value: unknown): Json {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The shared data is not a valid MedStock record.");
  const input = value as Json;
  const allowed = ["products", "batches", "movements", "discarded", "alerts", "equipment", "certificates", "settings"];
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new Error("The shared data contains an unsupported section.");
  for (const key of ["products", "batches", "movements", "discarded", "alerts", "equipment", "certificates"]) {
    const rows = input[key];
    if (rows !== undefined && (!Array.isArray(rows) || rows.length > 100000)) throw new Error("The " + key + " section is invalid or too large.");
  }
  if (!Array.isArray(input.products) || !Array.isArray(input.batches)) throw new Error("Medicine products and batches are required.");
  if (input.settings !== undefined && (!input.settings || typeof input.settings !== "object" || Array.isArray(input.settings))) {
    throw new Error("The settings section is invalid.");
  }

  // Share only business-wide settings. Identity, DOB, themes, PIN state,
  // reminder schedules and device notification choices are never shared.
  const rawSettings = (input.settings || {}) as Json;
  const settings: Json = {};
  for (const key of ["lowStockDefault", "customCategories"]) {
    if (Object.prototype.hasOwnProperty.call(rawSettings, key)) settings[key] = rawSettings[key];
  }

  return {
    products: input.products,
    batches: input.batches,
    movements: Array.isArray(input.movements) ? input.movements : [],
    discarded: Array.isArray(input.discarded) ? input.discarded : [],
    alerts: Array.isArray(input.alerts) ? input.alerts : [],
    equipment: Array.isArray(input.equipment) ? input.equipment : [],
    certificates: Array.isArray(input.certificates) ? input.certificates : [],
    settings,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return ok({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const tokenMatch = authHeader.match(/^Bearer[ \t]+(.+)$/i);
  if (!tokenMatch) return ok({ error: "Sign in with Google before using Groups." }, 401);

  const raw = await req.text();
  if (raw.length > 9 * 1024 * 1024) return ok({ error: "The group request is larger than the 9 MB safety limit." }, 413);
  let input: Json;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    input = parsed as Json;
  } catch {
    return ok({ error: "Invalid Groups request." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = envKey("SUPABASE_PUBLISHABLE_KEYS", "SUPABASE_ANON_KEY");
  const serviceKey = envKey("SUPABASE_SECRET_KEYS", "SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceKey) return ok({ error: "Groups service is not configured." }, 503);

  const caller = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await caller.auth.getUser(tokenMatch[1]);
  if (authError || !authData.user) return ok({ error: "Your Google session is not valid. Sign in again." }, 401);
  const user = authData.user;
  const authProviders = new Set([
    user.app_metadata?.provider,
    ...(user.identities || []).map((identity) => identity.provider),
  ].filter((provider) => typeof provider === "string"));
  if (!authProviders.has("google")) {
    return ok({ error: "Only verified Google accounts can use MedStock Groups." }, 403);
  }
  const userId = user.id;
  const displayName = cleanText(user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split("@")[0] || "Member", 80) || "Member";
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const action = cleanText(input.action, 40);

  async function isCreator(groupId: string) {
    const { data, error } = await admin.from("medstock_groups").select("id,created_by,name").eq("id", groupId).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error("Group not found.");
    if (data.created_by !== userId) throw new Error("Only the original group creator can perform this admin action. Admin ownership cannot be transferred.");
    return data;
  }
  async function acceptedMember(groupId: string) {
    const { data, error } = await admin.from("medstock_group_members").select("status,role,can_share_data,share_updates_enabled,display_name").eq("group_id", groupId).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    if (!data || data.status !== "accepted") throw new Error("You must be an approved group member to do this.");
    return data;
  }

  try {
    if (action === "health_check") {
      const checks = await Promise.all([
        admin.from("medstock_groups").select("id", { count: "exact", head: true }),
        admin.from("medstock_group_members").select("group_id", { count: "exact", head: true }),
        admin.from("medstock_group_data").select("group_id", { count: "exact", head: true }),
        admin.from("medstock_group_join_attempts").select("id", { count: "exact", head: true }),
      ]);
      const labels = ["groups", "members", "shared_records", "join_rate_limit"];
      const failed = checks.map((check, index) => check.error ? { table: labels[index], code: check.error.code || "DB_ERROR" } : null).filter(Boolean);
      if (failed.length) {
        console.error("MedStock Groups schema readiness failed:", JSON.stringify(failed));
        return ok({
          error: "Groups server setup is incomplete. One or more required tables are not available to the server Data API. Apply the MedStock Groups migrations and reload the schema cache.",
          error_code: "GROUPS_SCHEMA_NOT_READY",
          tables_ready: false,
        }, 503);
      }
      return ok({ status: "ok", tables_ready: true, checked_at: new Date().toISOString() });
    }

    if (action === "create_group") {
      const name = cleanText(input.name, 80);
      if (name.length < 2) return ok({ error: "Enter a group name containing at least 2 characters." }, 400);
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode();
        const hash = await sha256(code);
        const { data: group, error: createError } = await admin.from("medstock_groups")
          .insert({ name, created_by: userId, invite_code_hash: hash })
          .select("id,name,created_by,created_at").single();
        if (createError) {
          if (createError.code === "23505") continue;
          throw createError;
        }
        const { error: memberError } = await admin.from("medstock_group_members").insert({
          group_id: group.id, user_id: userId, display_name: displayName,
          role: "admin", status: "accepted", can_share_data: false,
        });
        if (memberError) {
          await admin.from("medstock_groups").delete().eq("id", group.id);
          throw memberError;
        }
        return ok({ group, invite_code: code, message: "Group created. You are its permanent admin." });
      }
      throw new Error("A secure invitation code could not be generated. Try again.");
    }

    if (action === "join_group") {
      const code = cleanText(input.code, 10).toUpperCase();
      if (!/^[0-9]{5}[A-Z]{5}$/.test(code)) return ok({ error: "Enter the complete 10-character code: 5 numbers followed by 5 letters." }, 400);
      const since = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { error: cleanupError } = await admin.from("medstock_group_join_attempts").delete().eq("user_id", userId).lt("attempted_at", since);
      if (cleanupError) throw cleanupError;
      const { count, error: rateError } = await admin.from("medstock_group_join_attempts")
        .select("id", { count: "exact", head: true }).eq("user_id", userId).gte("attempted_at", since);
      if (rateError) throw rateError;
      if ((count || 0) >= 8) return ok({ error: "Too many invitation attempts. Try again after 15 minutes." }, 429);
      const { error: logError } = await admin.from("medstock_group_join_attempts").insert({ user_id: userId });
      if (logError) throw logError;
      const { data: group, error: groupError } = await admin.from("medstock_groups")
        .select("id,name,created_by").eq("invite_code_hash", await sha256(code)).maybeSingle();
      if (groupError) throw groupError;
      if (!group) return ok({ error: "That invitation code is not valid. Ask the group admin for a current code." }, 404);
      const { data: existing, error: existingError } = await admin.from("medstock_group_members")
        .select("status").eq("group_id", group.id).eq("user_id", userId).maybeSingle();
      if (existingError) throw existingError;
      if (existing?.status === "accepted") return ok({ status: "accepted", message: "You are already a member of this group." });
      if (existing?.status === "pending") return ok({ status: "pending", message: "Your request is already waiting for admin approval." });
      const { error: upsertError } = await admin.from("medstock_group_members").upsert({
        group_id: group.id, user_id: userId, display_name: displayName,
        role: "member", status: "pending", can_share_data: false, updated_at: new Date().toISOString(),
      }, { onConflict: "group_id,user_id" });
      if (upsertError) throw upsertError;
      return ok({ status: "pending", group_name: group.name, message: "Join request sent. The admin must approve it before group data is visible." });
    }

    if (action === "list_groups") {
      const { data: ownMemberships, error: membershipsError } = await admin.from("medstock_group_members")
        .select("group_id,status,role,can_share_data,share_updates_enabled").eq("user_id", userId).order("created_at", { ascending: false });
      if (membershipsError) throw membershipsError;
      const groups = [];
      for (const own of ownMemberships || []) {
        const { data: group, error: groupError } = await admin.from("medstock_groups")
          .select("id,name,created_by,created_at").eq("id", own.group_id).maybeSingle();
        if (groupError) throw groupError;
        if (!group) continue;
        const { data: members, error: membersError } = await admin.from("medstock_group_members")
          .select("user_id,display_name,role,status,can_share_data,share_updates_enabled,created_at")
          .eq("group_id", own.group_id).order("created_at", { ascending: true });
        if (membersError) throw membersError;
        const { data: shared, error: sharedError } = await admin.from("medstock_group_data")
          .select("user_id,updated_at").eq("group_id", own.group_id);
        if (sharedError) throw sharedError;
        const memberNames = new Map((members || []).map((m) => [m.user_id, m.display_name]));
        groups.push({
          ...group, my_status: own.status, my_role: own.role, my_can_share_data: own.can_share_data, my_share_updates_enabled: own.share_updates_enabled,
          // Pending applicants may see the group name and their own request status,
          // but must not learn other members or whether anyone has shared records.
          members: own.status === "accepted" && own.role === "admin"
            ? (members || []).filter((m) => m.status === "accepted" || m.status === "pending")
            : [],
          shared_data: own.status === "accepted" && own.role === "admin"
            ? (shared || []).filter((s) => (members || []).some((m) => m.user_id === s.user_id && m.status === "accepted" && m.can_share_data && m.share_updates_enabled))
              .map((s) => ({ user_id: s.user_id, display_name: memberNames.get(s.user_id) || "Member", updated_at: s.updated_at }))
            : [],
        });
      }
      return ok({ groups });
    }

    if (action === "respond_request") {
      const groupId = input.group_id;
      const memberId = input.user_id;
      if (!isUuid(groupId) || !isUuid(memberId)) return ok({ error: "Invalid group or member." }, 400);
      await isCreator(groupId);
      const decision = input.decision === "accept" ? "accepted" : input.decision === "decline" ? "declined" : "";
      if (!decision) return ok({ error: "Choose accept or decline." }, 400);
      const { data: request, error: requestError } = await admin.from("medstock_group_members")
        .select("status,role").eq("group_id", groupId).eq("user_id", memberId).maybeSingle();
      if (requestError) throw requestError;
      if (!request || request.status !== "pending" || request.role === "admin") throw new Error("This join request is no longer pending.");
      const { error } = await admin.from("medstock_group_members").update({ status: decision, updated_at: new Date().toISOString() })
        .eq("group_id", groupId).eq("user_id", memberId);
      if (error) throw error;
      return ok({ success: true, status: decision });
    }

    if (action === "set_sharing") {
      const groupId = input.group_id, memberId = input.user_id;
      if (!isUuid(groupId) || !isUuid(memberId) || typeof input.enabled !== "boolean") return ok({ error: "Invalid sharing setting." }, 400);
      await isCreator(groupId);
      const { data: member, error: memberError } = await admin.from("medstock_group_members")
        .select("status,role").eq("group_id", groupId).eq("user_id", memberId).maybeSingle();
      if (memberError) throw memberError;
      if (!member || member.status !== "accepted") throw new Error("Only approved members can be given sharing permission.");
      const { error } = await admin.from("medstock_group_members")
        .update({ can_share_data: input.enabled, ...(input.enabled ? {} : { share_updates_enabled: false }), updated_at: new Date().toISOString() }).eq("group_id", groupId).eq("user_id", memberId);
      if (error) throw error;
      if (!input.enabled) {
        const { error: deleteError } = await admin.from("medstock_group_data").delete().eq("group_id", groupId).eq("user_id", memberId);
        if (deleteError) throw deleteError;
      }
      return ok({ success: true, can_share_data: input.enabled });
    }

    if (action === "remove_member") {
      const groupId = input.group_id, memberId = input.user_id;
      if (!isUuid(groupId) || !isUuid(memberId)) return ok({ error: "Invalid group or member." }, 400);
      const group = await isCreator(groupId);
      if (memberId === group.created_by) return ok({ error: "The original admin cannot be removed or transferred. Delete the group instead." }, 403);
      const { error } = await admin.from("medstock_group_members").delete().eq("group_id", groupId).eq("user_id", memberId);
      if (error) throw error;
      return ok({ success: true });
    }

    if (action === "leave_group") {
      const groupId = input.group_id;
      if (!isUuid(groupId)) return ok({ error: "Invalid group." }, 400);
      const group = await isCreator(groupId).catch((e) => {
        if (String(e?.message || "").includes("Only the original group creator")) return null;
        throw e;
      });
      if (group) return ok({ error: "The original admin cannot leave. Delete the group to close it." }, 403);
      const { error } = await admin.from("medstock_group_members").delete().eq("group_id", groupId).eq("user_id", userId);
      if (error) throw error;
      return ok({ success: true });
    }

    if (action === "delete_group") {
      const groupId = input.group_id;
      if (!isUuid(groupId)) return ok({ error: "Invalid group." }, 400);
      await isCreator(groupId);
      const { error } = await admin.from("medstock_groups").delete().eq("id", groupId);
      if (error) throw error;
      return ok({ success: true });
    }

    if (action === "rotate_code") {
      const groupId = input.group_id;
      if (!isUuid(groupId)) return ok({ error: "Invalid group." }, 400);
      await isCreator(groupId);
      const code = randomCode();
      const { error } = await admin.from("medstock_groups").update({ invite_code_hash: await sha256(code) }).eq("id", groupId);
      if (error) throw error;
      return ok({ success: true, invite_code: code });
    }

    if (action === "set_my_updates") {
      const groupId = input.group_id;
      if (!isUuid(groupId) || typeof input.enabled !== "boolean") return ok({ error: "Invalid group update-sharing setting." }, 400);
      const membership = await acceptedMember(groupId);
      if (input.enabled && !membership.can_share_data) return ok({ error: "The admin must enable sharing permission before you can share updates. Your records remain on this device." }, 403);
      const { error: updateError } = await admin.from("medstock_group_members")
        .update({ share_updates_enabled: input.enabled, updated_at: new Date().toISOString() })
        .eq("group_id", groupId).eq("user_id", userId);
      if (updateError) throw updateError;
      if (!input.enabled) {
        const { error: deleteError } = await admin.from("medstock_group_data").delete().eq("group_id", groupId).eq("user_id", userId);
        if (deleteError) throw deleteError;
      }
      return ok({ success: true, share_updates_enabled: input.enabled });
    }

    if (action === "sync_data") {
      const groupId = input.group_id;
      if (!isUuid(groupId)) return ok({ error: "Invalid group." }, 400);
      const membership = await acceptedMember(groupId);
      if (!membership.can_share_data || !membership.share_updates_enabled) return ok({ error: "Turn on “Share my business-record updates with the original group admin” after the admin has enabled your permission. Your records remain on this device." }, 403);
      const payload = safeGroupPayload(input.data);
      const serialized = JSON.stringify(payload);
      if (new TextEncoder().encode(serialized).length > 8 * 1024 * 1024) return ok({ error: "Your shareable records exceed the 8 MB group limit." }, 413);
      const { error } = await admin.from("medstock_group_data").upsert({
        group_id: groupId, user_id: userId, payload, updated_at: new Date().toISOString(),
      }, { onConflict: "group_id,user_id" });
      if (error) throw error;
      return ok({ success: true, updated_at: new Date().toISOString() });
    }

    if (action === "get_group_data") {
      const groupId = input.group_id, memberId = input.user_id;
      if (!isUuid(groupId) || !isUuid(memberId)) return ok({ error: "Invalid group or member." }, 400);
      // Only the original group creator (the permanent admin) may read any member's shared records.
      await isCreator(groupId);
      const { data: sourceMember, error: sourceError } = await admin.from("medstock_group_members")
        .select("status,can_share_data,share_updates_enabled,display_name").eq("group_id", groupId).eq("user_id", memberId).maybeSingle();
      if (sourceError) throw sourceError;
      if (!sourceMember || sourceMember.status !== "accepted" || !sourceMember.can_share_data || !sourceMember.share_updates_enabled) return ok({ error: "This member has not enabled data sharing with the group." }, 403);
      const { data, error } = await admin.from("medstock_group_data")
        .select("payload,updated_at").eq("group_id", groupId).eq("user_id", memberId).maybeSingle();
      if (error) throw error;
      if (!data) return ok({ error: "No shared data is available yet. The member must sync their records." }, 404);
      return ok({ data: data.payload, updated_at: data.updated_at, display_name: sourceMember.display_name });
    }

    return ok({ error: "Unknown Groups action." }, 400);
  } catch (error) {
    const code = cleanText(error?.code || "GROUPS_REQUEST_FAILED", 40);
    const message = cleanText(error?.message || "Groups request failed.", 240);
    console.error("MedStock Groups request failed:", code, message);
    const schemaFailure = code === "PGRST205" || code === "42P01" || /schema cache|could not find (?:the )?table|does not exist/i.test(message);
    return ok({
      error: schemaFailure
        ? "Groups server schema is not ready. The expected MedStock Groups tables must be present in the public schema and visible to the Supabase Data API. Reload the schema cache after applying the Groups migrations."
        : message,
      error_code: schemaFailure ? "GROUPS_SCHEMA_NOT_READY" : code,
    }, schemaFailure ? 503 : 400);
  }
});
