import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const body = (await req.json().catch(() => ({}))) as { email?: string };
  const email = (body.email ?? "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  }
  const { error } = await db().from("waitlist").upsert({ email, device_id: auth.device.id }, { onConflict: "email" });
  if (error) throw error;
  return NextResponse.json({ ok: true });
}
