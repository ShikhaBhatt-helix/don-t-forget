import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db } from "@/lib/db";
import { maskNumber, whatsappNumber } from "@/lib/wa-code";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Is WhatsApp linking set up, and is this device linked?
export async function GET(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;

  const digits = whatsappNumber();
  const { data } = await db().from("devices").select("wa_id").eq("id", auth.device.id).maybeSingle();
  const waId = (data?.wa_id as string | null | undefined) ?? null;
  return NextResponse.json(
    {
      available: !!digits,
      linked: !!waId,
      masked: waId ? maskNumber(waId) : null,
      number: digits ? `+${digits}` : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
