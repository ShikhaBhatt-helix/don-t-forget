import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { sendToDevice } from "@/lib/push";
import { formatDateLabel } from "@/lib/time";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = req.headers.get("authorization");
  if (header === `Bearer ${secret}`) return true;
  return new URL(req.url).searchParams.get("key") === secret;
}

// Called every minute by an external scheduler (see README). Sends reminders that are due.
async function run(req: Request) {
  if (!authorized(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const supabase = db();
  const nowIso = new Date().toISOString();
  const { data: due, error } = await supabase
    .from("reminders")
    .select("id, task_id, device_id, at")
    .eq("sent", false)
    .lte("at", nowIso)
    .order("at")
    .limit(200);
  if (error) throw error;
  if (!due || due.length === 0) return NextResponse.json({ sent: 0 });

  const taskIds = [...new Set(due.map((d) => d.task_id))];
  const { data: tasks } = await supabase
    .from("tasks")
    .select("id, title, due_date, due_time, done")
    .in("id", taskIds);
  const byId = new Map((tasks ?? []).map((t) => [t.id, t]));

  let sent = 0;
  for (const r of due) {
    // Mark first so a slow push never causes a duplicate on the next minute.
    await supabase.from("reminders").update({ sent: true }).eq("id", r.id);
    const task = byId.get(r.task_id);
    if (!task || task.done) continue;

    const when = task.due_date
      ? `Due ${formatDateLabel(task.due_date)}${task.due_time ? ` at ${task.due_time}` : ""}`
      : "Reminder";
    try {
      sent += await sendToDevice(r.device_id, {
        title: task.title,
        body: when,
        taskId: task.id,
        url: `/task/${task.id}`,
      });
    } catch (e) {
      console.error("reminder send failed", e);
    }
  }
  return NextResponse.json({ due: due.length, sent });
}

export const GET = run;
export const POST = run;
