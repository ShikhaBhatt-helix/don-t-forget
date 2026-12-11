import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";

// Counts one app open for this device. The home screen calls it once per browser session.
export async function POST(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const supabase = db();
  const { data } = await supabase.from("devices").select("open_count").eq("id", auth.device.id).maybeSingle();
  const { error } = await supabase
    .from("devices")
    .update({ open_count: ((data?.open_count as number | undefined) ?? 0) + 1, last_open_at: new Date().toISOString() })
    .eq("id", auth.device.id);
  if (error) console.error("track failed", error);
  return NextResponse.json({ ok: true });
}
