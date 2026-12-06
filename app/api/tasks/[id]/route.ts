import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db } from "@/lib/db";
import { cleanTaskInput, rebuildReminders } from "@/lib/tasks";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

async function loadTask(deviceId: string, id: string) {
  const { data } = await db().from("tasks").select("*").eq("id", id).eq("device_id", deviceId).maybeSingle();
  return data;
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const task = await loadTask(auth.device.id, id);
  if (!task) return NextResponse.json({ error: "Task not found" }, { status: 404 });

  const supabase = db();
  const [reminders, message] = await Promise.all([
    supabase.from("reminders").select("id, at, sent").eq("task_id", id).order("at"),
    task.message_id
      ? supabase
          .from("messages")
          .select("source, original_text, transcript, summary, language, created_at")
          .eq("id", task.message_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return NextResponse.json({
    task,
    reminders: reminders.data ?? [],
    message: message.data ?? null,
    tz: auth.device.tz,
    settings: auth.device.settings,
  });
}

/**
 * Body (all optional): { done, title, due_date, due_time, notes, snooze_minutes }
 * Used by the app and by the Done / Snooze buttons on notifications.
 */
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const task = await loadTask(auth.device.id, id);
  if (!task) return NextResponse.json({ error: "Task not found" }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const supabase = db();
  const update: Record<string, unknown> = {};

  if (typeof body.done === "boolean") {
    update.done = body.done;
    update.done_at = body.done ? new Date().toISOString() : null;
  }

  let dueChanged = false;
  if ("title" in body || "due_date" in body || "due_time" in body || "notes" in body || "subtasks" in body) {
    const merged = cleanTaskInput({
      title: "title" in body ? body.title : task.title,
      due_date: "due_date" in body ? body.due_date : task.due_date,
      due_time: "due_time" in body ? body.due_time : task.due_time,
      notes: "notes" in body ? body.notes : task.notes,
      recurrence: task.recurrence,
      subtasks: "subtasks" in body ? body.subtasks : task.subtasks,
      // Picking a date clears the "needs date check" note.
      date_check: task.date_check,
    });
    if (!merged) return NextResponse.json({ error: "Title cannot be empty." }, { status: 400 });
    dueChanged = merged.due_date !== task.due_date || merged.due_time !== task.due_time;
    Object.assign(update, {
      title: merged.title,
      due_date: merged.due_date,
      due_time: merged.due_time,
      notes: merged.notes,
      subtasks: merged.subtasks,
      date_check: merged.date_check,
    });
  }

  if (Object.keys(update).length) {
    const { error } = await supabase.from("tasks").update(update).eq("id", id);
    if (error) throw error;
  }

  const finalDone = typeof update.done === "boolean" ? (update.done as boolean) : task.done;
  const nextDate = (update.due_date as string | null | undefined) ?? (dueChanged ? null : task.due_date);
  const nextTime = (update.due_time as string | null | undefined) ?? (dueChanged ? null : task.due_time);

  if (update.done === true) {
    // Done: no more reminders.
    await supabase.from("reminders").delete().eq("task_id", id).eq("sent", false);
  } else if (update.done === false) {
    await rebuildReminders(auth.device, id, nextDate, nextTime);
  } else if (dueChanged && !finalDone) {
    await rebuildReminders(auth.device, id, nextDate, nextTime);
  }

  const snooze = Number(body.snooze_minutes);
  if (Number.isFinite(snooze) && snooze > 0 && snooze <= 60 * 24 * 7) {
    await supabase.from("tasks").update({ done: false, done_at: null }).eq("id", id);
    await supabase.from("reminders").insert({
      task_id: id,
      device_id: auth.device.id,
      at: new Date(Date.now() + snooze * 60 * 1000).toISOString(),
    });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const task = await loadTask(auth.device.id, id);
  if (!task) return NextResponse.json({ ok: true });
  await db().from("tasks").delete().eq("id", id);
  return NextResponse.json({ ok: true });
}
