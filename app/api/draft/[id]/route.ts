import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db, freeTierStatus } from "@/lib/db";
import { createTask, type TaskInput } from "@/lib/tasks";
import { todayInTz } from "@/lib/time";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

async function loadMessage(deviceId: string, id: string) {
  const { data } = await db().from("messages").select("*").eq("id", id).eq("device_id", deviceId).maybeSingle();
  return data;
}

export async function GET(req: Request, ctx: Ctx) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const msg = await loadMessage(auth.device.id, id);
  if (!msg) return NextResponse.json({ error: "Message not found" }, { status: 404 });

  const push = await db().from("push_subscriptions").select("endpoint").eq("device_id", auth.device.id).limit(1);

  return NextResponse.json({
    push_enabled: (push.data ?? []).length > 0,
    message: {
      id: msg.id,
      source: msg.source,
      original_text: msg.original_text,
      transcript: msg.transcript,
      summary: msg.summary,
      language: msg.language,
      status: msg.status,
      tasks: msg.parsed?.tasks ?? [],
    },
    today: todayInTz(auth.device.tz),
    tz: auth.device.tz,
    settings: auth.device.settings,
    free: freeTierStatus(auth.device),
  });
}

/**
 * Body:
 *  { action: "save", tasks: [{ title, due_date, due_time, reminders: {evening_before, morning, hour_before} }] }
 *  { action: "note" }      keep the message as a note
 *  { action: "discard" }   delete the message
 */
export async function POST(req: Request, ctx: Ctx) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const msg = await loadMessage(auth.device.id, id);
  if (!msg) return NextResponse.json({ error: "Message not found" }, { status: 404 });

  const body = (await req.json().catch(() => ({}))) as { action?: string; tasks?: TaskInput[] };
  const supabase = db();

  if (body.action === "discard") {
    await supabase.from("messages").delete().eq("id", id);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "note") {
    await supabase.from("messages").update({ status: "note" }).eq("id", id);
    return NextResponse.json({ ok: true });
  }

  if (body.action === "save") {
    if (msg.status === "saved") return NextResponse.json({ ok: true, already: true });
    const inputs = Array.isArray(body.tasks) ? body.tasks.slice(0, 12) : [];
    if (inputs.some((t) => !t.due_date)) {
      return NextResponse.json({ error: "Add a due date to save this task." }, { status: 400 });
    }
    const created = [];
    for (const t of inputs) {
      const row = await createTask(auth.device, t, id);
      if (row) created.push(row.id);
    }
    if (created.length === 0) return NextResponse.json({ error: "Add a task title first." }, { status: 400 });
    await supabase.from("messages").update({ status: "saved" }).eq("id", id);
    return NextResponse.json({ ok: true, task_ids: created });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
