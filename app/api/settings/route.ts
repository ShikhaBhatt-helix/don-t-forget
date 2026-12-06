import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db } from "@/lib/db";
import { isValidTimeStr, isValidTz } from "@/lib/time";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  return NextResponse.json({ tz: auth.device.tz, settings: auth.device.settings });
}

// { tz?, morning_time?, evening_before?, evening_time? }
export async function PATCH(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const update: Record<string, unknown> = {};
  if (isValidTz(body.tz as string)) update.tz = body.tz;
  if (isValidTimeStr(body.morning_time)) update.morning_time = body.morning_time;
  if (isValidTimeStr(body.evening_time)) update.evening_time = body.evening_time;
  if (typeof body.evening_before === "boolean") update.evening_before = body.evening_before;

  if (Object.keys(update).length) {
    const { error } = await db().from("devices").update(update).eq("id", auth.device.id);
    if (error) throw error;
  }
  return NextResponse.json({ ok: true });
}
