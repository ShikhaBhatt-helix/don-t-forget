import { NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db } from "@/lib/db";

export const runtime = "nodejs";

// Deletes a kept note (or a pending draft). Discarded messages are deleted, not hidden (F11).
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;
  const { id } = await ctx.params;
  await db().from("messages").delete().eq("id", id).eq("device_id", auth.device.id);
  return NextResponse.json({ ok: true });
}
