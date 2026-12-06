import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db } from "@/lib/db";
import { sendToDevice } from "@/lib/push";

export const runtime = "nodejs";

// Body: the browser's PushSubscription JSON { endpoint, keys: { p256dh, auth } }
export async function POST(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const body = (await req.json().catch(() => ({}))) as {
    endpoint?: string;
    keys?: { p256dh?: string; auth?: string };
    test?: boolean;
  };

  if (!body.endpoint || !body.keys?.p256dh || !body.keys?.auth) {
    return NextResponse.json({ error: "Invalid subscription" }, { status: 400 });
  }

  const { error } = await db()
    .from("push_subscriptions")
    .upsert(
      { endpoint: body.endpoint, device_id: auth.device.id, p256dh: body.keys.p256dh, auth: body.keys.auth },
      { onConflict: "endpoint" }
    );
  if (error) throw error;

  if (body.test) {
    try {
      await sendToDevice(auth.device.id, { title: "Reminders are on", body: "You will get task reminders here." });
    } catch (e) {
      console.error("test push failed", e);
    }
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const body = (await req.json().catch(() => ({}))) as { endpoint?: string };
  if (body.endpoint) {
    await db().from("push_subscriptions").delete().eq("endpoint", body.endpoint).eq("device_id", auth.device.id);
  }
  return NextResponse.json({ ok: true });
}
