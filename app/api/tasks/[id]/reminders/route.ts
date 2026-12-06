import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

// Add a custom reminder: { at: "2026-12-06T03:30:00.000Z" }
export async function POST(req: Request, ctx: Ctx) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { at?: string };
  const at = body.at ? new Date(body.at) : null;
  if (!at || Number.isNaN(at.getTime())) return NextResponse.json({ error: "Pick a valid time." }, { status: 400 });
  if (at.getTime() < Date.now()) return NextResponse.json({ error: "That time has already passed." }, { status: 400 });

  const supabase = db();
  const { data: task } = await supabase.from("tasks").select("id").eq("id", id).eq("device_id", auth.device.id).maybeSingle();
  if (!task) return NextResponse.json({ error: "Task not found" }, { status: 404 });

  const { error } = await supabase
    .from("reminders")
    .insert({ task_id: id, device_id: auth.device.id, at: at.toISOString() });
  if (error) throw error;
  return NextResponse.json({ ok: true });
}

// Remove one reminder: { reminder_id }
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => ({}))) as { reminder_id?: string };
  if (!body.reminder_id) return NextResponse.json({ error: "reminder_id required" }, { status: 400 });
  await db().from("reminders").delete().eq("id", body.reminder_id).eq("task_id", id).eq("device_id", auth.device.id);
  return NextResponse.json({ ok: true });
}
