import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.121.0";

const headers = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers });
}

function getAdminKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw);
      if (typeof keys.default === "string" && keys.default) return keys.default;
    } catch { /* Use legacy service-role key below. */ }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  throw new Error("Server-side Supabase admin key is not configured.");
}

function localDate(timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value || "";
  return part("year") + "-" + part("month") + "-" + part("day");
}

function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return value.toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

function cleanText(value: unknown, max = 180): string {
  return String(value ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
}

function enabledReminderSettings(batch: Record<string, unknown>) {
  const defaults: Record<string, boolean> = { "1d": true, "7d": true, "30d": true, "45d": true, "90d": true };
  const raw = batch.reminderSettings && typeof batch.reminderSettings === "object"
    ? batch.reminderSettings as Record<string, unknown> : {};
  const configured = [
    { key: "90d", label: "90-day reminder", days: 90 },
    { key: "45d", label: "45-day reminder", days: 45 },
    { key: "30d", label: "30-day reminder", days: 30 },
    { key: "7d", label: "7-day reminder", days: 7 },
    { key: "1d", label: "1-day reminder", days: 1 },
  ].filter((item) => raw[item.key] === undefined ? defaults[item.key] : raw[item.key] === true);
  const customRaw = batch.customReminderDays;
  const custom = Array.isArray(customRaw) ? customRaw : String(customRaw ?? "").split(",");
  const customDays = [...new Set(custom.map(Number).filter((day) =>
    Number.isInteger(day) && day >= 1 && day <= 365 && ![1, 7, 30, 45, 90].includes(day)
  ))];
  for (const day of customDays) {
    configured.push({ key: "custom_" + day + "d", label: day + "-day reminder", days: day });
  }
  return configured;
}

function buildEvents(
  batch: Record<string, unknown>,
  productName: string,
  today: string,
) {
  const expiry = String(batch.expiryDate ?? batch.expiry_date ?? "");
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(expiry)) return [];
  if (String(batch.status ?? "active").toLowerCase() === "inactive") return [];
  const quantity = Number(batch.currentQty ?? batch.current_qty ?? 0);
  if (!Number.isFinite(quantity) || quantity <= 0) return [];

  const remaining = daysBetween(today, expiry);
  const batchNumber = cleanText(batch.batchNumber ?? batch.batch_number, 80) || "—";
  const safeName = cleanText(productName, 100) || "Unnamed stock item";
  const unit = cleanText(batch.unit, 24) || "units";
  const detail = safeName + " · Batch " + batchNumber + " · " +
    quantity.toLocaleString("en-IN") + " " + unit + " · Expiry " + expiry;
  const configured = enabledReminderSettings(batch);
  const due = configured.map((item) => ({
    ...item,
    due: addDays(expiry, -item.days),
  }));
  const events: Array<Record<string, unknown>> = [];

  for (const reminder of due.filter((item) => item.due === today && remaining > 0)) {
    events.push({
      stage: reminder.key,
      scheduled_for: reminder.due,
      title: reminder.label,
      message: detail + " · " + reminder.days + " days remain. Review stock and apply FEFO.",
    });
  }

  const missed = due.filter((item) => item.due < today).sort((left, right) =>
    right.due.localeCompare(left.due)
  );
  if (missed.length) {
    const latest = missed[0];
    events.push({
      stage: "catchup_" + latest.due,
      scheduled_for: latest.due,
      title: "Missed expiry reminders",
      message: detail + " · These reminders were missed: " +
        missed.map((item) => item.label).join(", ") + ". " +
        (remaining < 0 ? Math.abs(remaining) + " days overdue." :
          remaining === 0 ? "Expires today." : remaining + " days remain.") +
        " Review this batch now.",
    });
  }

  if (remaining > 0 && remaining <= 7) {
    events.push({
      stage: "urgent7",
      scheduled_for: addDays(expiry, -7),
      title: "Urgent expiry warning",
      message: detail + " · Only " + remaining +
        " days remain. Review urgently and do not issue on or after expiry.",
    });
  } else if (remaining === 0) {
    events.push({
      stage: "0d",
      scheduled_for: expiry,
      title: "Expires today",
      message: detail + " · Do not issue or dispatch on or after the labelled expiry date.",
    });
  } else if (remaining < 0) {
    events.push({
      stage: "expired",
      scheduled_for: expiry,
      title: "Expired stock alert",
      message: detail + " · EXPIRED. Do not issue or dispatch. Quarantine and follow the approved disposal procedure.",
    });
  }

  // At most one shared team alert per batch and reminder date. Prefer the
  // configured reminder event when an urgent summary falls on the same date.
  const onePerReminderDate = new Map<string, Record<string, unknown>>();
  for (const event of events) {
    const date = String(event.scheduled_for);
    if (!onePerReminderDate.has(date)) onePerReminderDate.set(date, event);
  }
  return [...onePerReminderDate.values()].map((event) => ({
    org_id: batch.org_id,
    user_id: null,
    batch_id: String(batch.id ?? ""),
    stage: String(event.stage),
    scheduled_for: String(event.scheduled_for),
    title: String(event.title),
    message: String(event.message),
    channel: "in-app",
    delivery_status: "created",
  }));
}
Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  if (!url) return json({ error: "Supabase URL is not configured." }, 500);

  try {
    const incomingSecret = req.headers.get("x-cron-secret") || "";
    if (!incomingSecret) return json({ error: "Scheduler authentication required." }, 401);

    const admin = createClient(url, getAdminKey(), {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: authorized, error: authError } = await admin.rpc(
      "verify_medstock_scheduler_secret",
      { p_secret: incomingSecret },
    );
    if (authError || authorized !== true) return json({ error: "Scheduler authentication failed." }, 401);

    const { data: organisations, error: orgError } = await admin
      .from("organizations").select("id,name").order("created_at", { ascending: true });
    if (orgError) throw orgError;

    let scanned = 0;
    let created = 0;
    let duplicates = 0;
    const failures: string[] = [];

    for (const org of organisations || []) {
      try {
        const [{ data: snapshot, error: snapshotError }, { data: settings }] = await Promise.all([
          admin.from("inventory_snapshots").select("payload").eq("org_id", org.id).maybeSingle(),
          admin.from("organization_notification_settings").select("timezone,backup_user_id,escalation_after_minutes").eq("org_id", org.id).maybeSingle(),
        ]);
        if (snapshotError) throw snapshotError;
        if (!snapshot?.payload || typeof snapshot.payload !== "object") continue;

        const timezone = cleanText(settings?.timezone, 64) || "Asia/Kolkata";
        let today: string;
        try { today = localDate(timezone); } catch { today = localDate("Asia/Kolkata"); }

        const payload = snapshot.payload as Record<string, unknown>;
        const products = Array.isArray(payload.products) ? payload.products as Array<Record<string, unknown>> : [];
        const batches = Array.isArray(payload.batches) ? payload.batches as Array<Record<string, unknown>> : [];
        const productById = new Map(products.map((item) => [String(item.id ?? ""), item]));
        for (const batch of batches) {
          scanned++;
          const batchId = String(batch.id ?? "");
          if (!batchId) continue;
          const productId = String(batch.productId ?? batch.product_id ?? "");
          const product = productById.get(productId);
          const productName = String(product?.name ?? batch.name ?? "Unnamed stock item");
          const candidateEvents = buildEvents({ ...batch, org_id: org.id }, productName, today);

          for (const event of candidateEvents) {
            const { error: insertError } = await admin.from("organization_notifications").insert(event);
            if (insertError) {
              if (insertError.code === "23505") { duplicates++; continue; }
              throw insertError;
            }
            created++;
          }
        }

        // Escalate only when nobody has acknowledged the alert (Seen or action
        // taken) within the organisation's configured window.
        const backupUserId = String(settings?.backup_user_id || "");
        if (backupUserId) {
          const { data: backupMember, error: memberError } = await admin
            .from("organization_members")
            .select("user_id")
            .eq("org_id", org.id)
            .eq("user_id", backupUserId)
            .eq("is_active", true)
            .eq("on_leave", false)
            .maybeSingle();
          if (memberError) throw memberError;

          if (backupMember) {
            const minutes = Math.min(1440, Math.max(5, Number(settings?.escalation_after_minutes || 30)));
            const cutoff = new Date(Date.now() - minutes * 60000).toISOString();
            const { data: overdueAlerts, error: overdueError } = await admin
              .from("organization_notifications")
              .select("id,batch_id,stage,scheduled_for,title,message,created_at")
              .eq("org_id", org.id)
              .is("user_id", null)
              .eq("channel", "in-app")
              .lt("created_at", cutoff)
              .not("batch_id", "is", null)
              .order("created_at", { ascending: true })
              .limit(500);
            if (overdueError) throw overdueError;

            const sourceIds = (overdueAlerts || []).map((item) => item.id);
            let acknowledged = new Set<string>();
            if (sourceIds.length) {
              const { data: actions, error: actionError } = await admin
                .from("organization_notification_actions")
                .select("notification_id,created_at")
                .eq("org_id", org.id)
                .in("action_type", ["seen", "action_taken"])
                .in("notification_id", sourceIds);
              if (actionError) throw actionError;
              const sourceById = new Map((overdueAlerts || []).map((item) => [String(item.id), item]));
              for (const action of actions || []) {
                const source = sourceById.get(String(action.notification_id));
                if (!source) continue;
                const actionAt = Date.parse(String(action.created_at));
                const deadline = Date.parse(String(source.created_at)) + minutes * 60000;
                if (Number.isFinite(actionAt) && actionAt <= deadline) {
                  acknowledged.add(String(action.notification_id));
                }
              }
            }

            for (const source of overdueAlerts || []) {
              if (acknowledged.has(String(source.id))) continue;
              const message = "No team member acknowledged this alert within " + minutes +
                " minutes. Backup follow-up required. Original alert: " + cleanText(source.message, 700);
              const { error: escalationError } = await admin.from("organization_notifications").insert({
                org_id: org.id,
                user_id: backupUserId,
                batch_id: source.batch_id,
                stage: "backup_escalation",
                scheduled_for: source.scheduled_for,
                title: "Backup alert: team action needed",
                message,
                channel: "in-app",
                delivery_status: "created",
              });
              if (escalationError) {
                if (escalationError.code === "23505") { duplicates++; continue; }
                throw escalationError;
              }
              created++;
            }
          }
        }
      } catch (error) {
        failures.push(String(org.id) + ": " + (error instanceof Error ? error.message : "Unknown error"));
      }
    }

    return json({
      ok: failures.length === 0,
      organisations: (organisations || []).length,
      batches_scanned: scanned,
      notifications_created: created,
      duplicates_skipped: duplicates,
      failures,
    }, failures.length ? 207 : 200);
  } catch (error) {
    console.error("MedStock scheduled team alert worker:", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "The scheduled team alert check failed." }, 500);
  }
});
