import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { unlinkDevice } from "@/lib/wa-flow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Disconnects the WhatsApp number from this device. Saved tasks stay.
export async function POST(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  try {
    await unlinkDevice(auth.device.id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("unlink failed", e);
    return NextResponse.json({ error: "Could not unlink. Please try again." }, { status: 500 });
  }
}
