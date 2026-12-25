import { after, NextResponse } from "next/server";
import { getDevice } from "@/lib/auth";
import { db } from "@/lib/db";
import { alertOwnerOfFeedback } from "@/lib/owner-alert";

export const runtime = "nodejs";

const KINDS = new Set(["saved", "discarded_task", "discarded_info"]);

export async function POST(req: Request) {
  const auth = await getDevice(req);
  if ("error" in auth) return auth.error;

  const b = (await req.json().catch(() => ({}))) as {
    kind?: string;
    rating?: number | null;
    tags?: unknown;
    comment?: unknown;
    excerpt?: unknown;
  };

  if (!b.kind || !KINDS.has(b.kind)) return NextResponse.json({ error: "Unknown feedback type" }, { status: 400 });

  const rating = Number.isInteger(b.rating) && (b.rating as number) >= 1 && (b.rating as number) <= 5 ? (b.rating as number) : null;
  const tags = Array.isArray(b.tags)
    ? b.tags.filter((t): t is string => typeof t === "string").slice(0, 8).map((t) => t.slice(0, 40))
    : [];
  const comment = typeof b.comment === "string" ? b.comment.trim().slice(0, 1000) || null : null;
  const excerpt = typeof b.excerpt === "string" ? b.excerpt.trim().slice(0, 300) || null : null;

  if (rating === null && tags.length === 0 && !comment) {
    return NextResponse.json({ error: "Nothing to save" }, { status: 400 });
  }

  const { error } = await db().from("feedback").insert({ device_id: auth.device.id, kind: b.kind, rating, tags, comment, excerpt });
  if (error) throw error;

  // Message the owner after the response is sent, so the person is never kept waiting and a failure stays hidden.
  const deviceId = auth.device.id as string;
  after(async () => {
    try {
      await alertOwnerOfFeedback({ kind: b.kind as string, rating, tags, comment, excerpt }, deviceId);
    } catch (e) {
      console.error("owner alert failed", e);
    }
  });

  return NextResponse.json({ ok: true });
}
