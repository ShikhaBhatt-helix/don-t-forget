import { NextResponse } from "next/server";
import { ensureDevice, type Device } from "./db.ts";
import { requireDeviceId } from "./device.ts";

/** Resolves the caller's device (creating the DB row on first use), or an error response. */
export async function getDevice(req: Request): Promise<{ device: Device } | { error: NextResponse }> {
  const r = requireDeviceId(req);
  if ("error" in r) return r;
  try {
    return { device: await ensureDevice(r.id) };
  } catch (e) {
    console.error("ensureDevice failed", e);
    const reason = e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e);
    const hint = (e as { code?: string })?.code ? ` [${(e as { code?: string }).code}]` : "";
    return { error: NextResponse.json({ error: `Database unavailable: ${reason}${hint}`.slice(0, 300) }, { status: 500 }) };
  }
}
