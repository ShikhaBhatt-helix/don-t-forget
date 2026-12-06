import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db, freeTierStatus } from "@/lib/db";
import { createTask } from "@/lib/tasks";
import { todayInTz } from "@/lib/time";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const supabase = db();
  const deviceId = auth.device.id;

  const [tasksRes, notesRes, pendingRes, remindersRes, pushRes] = await Promise.all([
    supabase
      .from("tasks")
      .select("id, title, notes, due_date, due_time, recurrence, subtasks, date_check, done, done_at, created_at")
      .eq("device_id", deviceId)
      .order("due_date", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(500),
    supabase
      .from("messages")
      .select("id, summary, original_text, transcript, source, created_at")
      .eq("device_id", deviceId)
      .eq("status", "note")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("messages")
      .select("id, summary, created_at")
      .eq("device_id", deviceId)
      .eq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(5),
    supabase.from("reminders").select("task_id, at").eq("device_id", deviceId).eq("sent", false).order("at"),
    supabase.from("push_subscriptions").select("endpoint").eq("device_id", deviceId).limit(1),
  ]);

  for (const r of [tasksRes, notesRes, pendingRes, remindersRes, pushRes]) {
    if (r.error) {
      console.error("tasks GET failed", r.error);
      return NextResponse.json({ error: "Could not load tasks" }, { status: 500 });
    }
  }

  // Earliest upcoming reminder per task, shown on each card.
  const nextReminder: Record<string, string> = {};
  for (const r of remindersRes.data ?? []) if (!nextReminder[r.task_id]) nextReminder[r.task_id] = r.at;

  return NextResponse.json({
    today: todayInTz(auth.device.tz),
    tz: auth.device.tz,
    settings: auth.device.settings,
    free: freeTierStatus(auth.device),
    push_enabled: (pushRes.data ?? []).length > 0,
    tasks: (tasksRes.data ?? []).map((t) => ({ ...t, next_reminder: nextReminder[t.id] ?? null })),
    notes: notesRes.data ?? [],
    pending: pendingRes.data ?? [],
  });
}

// Manual add (requirement F21).
export async function POST(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const body = await req.json().catch(() => ({}));
  const row = await createTask(auth.device, body, null);
  if (!row) return NextResponse.json({ error: "Add a title first." }, { status: 400 });
  return NextResponse.json({ ok: true, id: row.id });
}
