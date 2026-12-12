import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { createLinkCode } from "@/lib/wa-flow";
import { waMeUrl, whatsappNumber } from "@/lib/wa-code";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Starts linking: makes a short code for this device and the wa.me links that open WhatsApp with it ready to send.
export async function POST(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;

  const digits = whatsappNumber();
  if (!digits) return NextResponse.json({ error: "WhatsApp linking is not set up yet." }, { status: 503 });

  try {
    const { code, expiresAt } = await createLinkCode(auth.device.id);
    // Only for the Twilio sandbox: people must send its "join <words>" message once before anything else.
    const join = process.env.TWILIO_SANDBOX_JOIN?.trim() || null;
    return NextResponse.json({
      code,
      expiresAt,
      number: `+${digits}`,
      linkUrl: waMeUrl(digits, `Link ${code}`),
      joinUrl: join ? waMeUrl(digits, join) : null,
    });
  } catch (e) {
    console.error("create link code failed", e);
    return NextResponse.json({ error: "Could not start linking. Please try again." }, { status: 500 });
  }
}
