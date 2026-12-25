import { NextResponse } from "next/server";
import { requireDeviceId } from "@/lib/device";
import { createPlainDraft, handleIncoming } from "@/lib/messages";

export const runtime = "nodejs";
export const maxDuration = 60;

// Used by the in-app "paste text" and "upload voice note" controls (iPhone and desktop).
export async function POST(req: Request) {
  const auth = requireDeviceId(req);
  if ("error" in auth) return auth.error;

  const form = await req.formData();
  const text = typeof form.get("text") === "string" ? (form.get("text") as string) : "";
  const tz = typeof form.get("tz") === "string" ? (form.get("tz") as string) : null;

  // "Save as plain reminder": keep the person's own words as the task, no AI needed.
  if (form.get("plain") === "1") {
    const plain = await createPlainDraft({ deviceId: auth.id, tz, text });
    if (!plain) return NextResponse.json({ error: "Type or paste a message first.", code: "other" }, { status: 400 });
    return NextResponse.json({ draft_id: plain.id });
  }

  let audio: { bytes: ArrayBuffer; name: string; type: string } | undefined;
  const file = form.get("audio");
  if (file instanceof File && file.size > 0) {
    audio = { bytes: await file.arrayBuffer(), name: file.name, type: file.type };
  }

  const result = await handleIncoming({ deviceId: auth.id, tz, text, audio });
  if (result.kind === "draft") return NextResponse.json({ draft_id: result.id });
  if (result.kind === "limit") return NextResponse.json({ limit: true }, { status: 402 });
  // busy and timeout are temporary, so the screen offers a retry.
  const status = result.code === "other" ? 400 : 503;
  return NextResponse.json({ error: result.message, code: result.code }, { status });
}
