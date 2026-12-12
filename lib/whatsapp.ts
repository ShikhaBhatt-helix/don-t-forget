// WhatsApp Cloud API helpers: webhook parsing and signature check, review-link tokens,
// reply text, sending messages and downloading voice notes. No database access here, so it is unit-tested.
import { createHmac, timingSafeEqual } from "node:crypto";
import { formatDateLabel } from "./time.ts";
import type { ParsedMessage } from "./normalize.ts";

/* ---------- Webhook ---------- */

export type WaInbound = {
  id: string;
  /** Sender's WhatsApp number in international format without "+", e.g. 919876543210. */
  from: string;
  type: string;
  text?: string;
  mediaId?: string;
  /** Twilio only: direct URL of the attached media, and its MIME type. */
  mediaUrl?: string;
  mediaType?: string;
};

/** How replies are sent and voice notes fetched. Meta's Cloud API and Twilio each provide one. */
export type WaTransport = {
  sendText(to: string, body: string): Promise<void>;
  markRead(messageId: string): Promise<void>;
  downloadAudio(m: WaInbound): Promise<{ bytes: ArrayBuffer; mimeType: string }>;
};

/** Pulls the incoming user messages out of a Meta webhook payload. Status updates are ignored. */
export function parseWebhook(payload: unknown): WaInbound[] {
  const out: WaInbound[] = [];
  const entries = (payload as { entry?: unknown })?.entry;
  if (!Array.isArray(entries)) return out;
  for (const entry of entries) {
    const changes = (entry as { changes?: unknown })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const messages = (change as { value?: { messages?: unknown } })?.value?.messages;
      if (!Array.isArray(messages)) continue;
      for (const m of messages) {
        const o = m as Record<string, unknown>;
        const id = typeof o.id === "string" ? o.id : "";
        const from = typeof o.from === "string" ? o.from : "";
        const type = typeof o.type === "string" ? o.type : "";
        if (!id || !from || !type) continue;
        const item: WaInbound = { id, from, type };
        if (type === "text") {
          const body = (o.text as { body?: unknown } | undefined)?.body;
          if (typeof body === "string") item.text = body;
        } else if (type === "audio") {
          const mid = (o.audio as { id?: unknown } | undefined)?.id;
          if (typeof mid === "string") item.mediaId = mid;
        }
        out.push(item);
      }
    }
  }
  return out;
}

/** Checks Meta's X-Hub-Signature-256 header against the raw request body. */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !header.startsWith("sha256=") || !appSecret) return false;
  const expected = Buffer.from(createHmac("sha256", appSecret).update(rawBody).digest("hex"));
  const got = Buffer.from(header.slice(7));
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/* ---------- Review-link tokens ---------- */

export const LINK_TTL_SECONDS = 3 * 24 * 60 * 60;

function sign(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** A signed, expiring token that ties a review link to one device and one draft. */
export function signLinkToken(
  deviceId: string,
  draftId: string,
  secret: string,
  now: number = Date.now(),
  ttlSeconds: number = LINK_TTL_SECONDS
): string {
  const exp = Math.floor(now / 1000) + ttlSeconds;
  const payload = `${deviceId}~${draftId}~${exp}`;
  return `${payload}~${sign(payload, secret)}`;
}

export function verifyLinkToken(
  token: string,
  secret: string,
  now: number = Date.now()
): { deviceId: string; draftId: string } | null {
  const parts = token.split("~");
  if (parts.length !== 4 || !secret) return null;
  const [deviceId, draftId, exp, sig] = parts;
  const expected = Buffer.from(sign(`${deviceId}~${draftId}~${exp}`, secret));
  const got = Buffer.from(sig);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return null;
  if (!/^\d+$/.test(exp) || Number(exp) * 1000 < now) return null;
  return { deviceId, draftId };
}

/* ---------- Reply text ---------- */

function timeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${suffix}`;
}

/** The WhatsApp reply that summarises what was understood and links to the review screen. */
export function buildReply(
  parsed: Pick<ParsedMessage, "summary" | "tasks" | "is_actionable">,
  link: string
): string {
  if (!parsed.is_actionable) {
    const info = ["ℹ️ This looks like information, not a task."];
    if (parsed.summary) info.push(`_${parsed.summary}_`);
    info.push("", "Open it to add it as a task anyway, or discard it:", link);
    return info.join("\n");
  }

  const shown = parsed.tasks.slice(0, 5);
  const lines: string[] = [parsed.tasks.length > 1 ? `✅ Found ${parsed.tasks.length} tasks` : "✅ Task ready to review", ""];
  for (const t of shown) {
    lines.push(`*${t.title}*`);
    if (t.due_date) {
      lines.push(`📅 ${formatDateLabel(t.due_date)}${t.due_time ? `, ${timeLabel(t.due_time)}` : ""}`);
    } else if (t.check) {
      lines.push("📅 Please confirm the date in the app");
    } else {
      lines.push("📅 No date found. Add one in the app");
    }
    if (t.items.length > 0) lines.push(`🛒 ${t.items.join(", ")}`);
    lines.push("");
  }
  if (parsed.tasks.length > shown.length) lines.push(`+ ${parsed.tasks.length - shown.length} more in the app`, "");
  if (parsed.tasks.some((t) => t.due_date)) lines.push("🔔 Default reminders are pre-selected. You can change them.", "");
  lines.push("✏️ Review, edit and save (nothing is saved until you tap Save):", link);
  return lines.join("\n");
}

/* ---------- Cloud API calls ---------- */

function apiBase(): string {
  return `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION?.trim() || "v23.0"}`;
}

function token(): string {
  const t = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  if (!t) throw new Error("WHATSAPP_ACCESS_TOKEN is not set");
  return t;
}

/** Sends a plain text message. Free while the user's 24-hour service window is open. */
export async function sendText(to: string, body: string): Promise<void> {
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!phoneId) throw new Error("WHATSAPP_PHONE_NUMBER_ID is not set");
  const res = await fetch(`${apiBase()}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "text",
      text: { body: body.slice(0, 4000), preview_url: true },
    }),
  });
  if (!res.ok) console.error("WhatsApp send failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
}

/** Shows the blue ticks. Best effort. */
export async function markRead(messageId: string): Promise<void> {
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!phoneId) return;
  await fetch(`${apiBase()}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: messageId }),
  }).catch(() => null);
}

/** Downloads a voice note: look up the media URL by id, then fetch the file with the access token. */
export async function downloadMedia(mediaId: string): Promise<{ bytes: ArrayBuffer; mimeType: string }> {
  const meta = await fetch(`${apiBase()}/${mediaId}`, { headers: { Authorization: `Bearer ${token()}` } });
  if (!meta.ok) throw new Error(`media lookup failed (${meta.status})`);
  const info = (await meta.json()) as { url?: string; mime_type?: string };
  if (!info.url) throw new Error("media lookup returned no url");
  const file = await fetch(info.url, { headers: { Authorization: `Bearer ${token()}` } });
  if (!file.ok) throw new Error(`media download failed (${file.status})`);
  return { bytes: await file.arrayBuffer(), mimeType: info.mime_type ?? "audio/ogg" };
}
