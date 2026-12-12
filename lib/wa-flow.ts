// What happens when a WhatsApp message arrives: find the sender's device, run the existing AI
// pipeline, store a draft, and reply on WhatsApp with a link to the review screen.
// Also handles linking a WhatsApp number to a browser's device with a short code.
import { randomUUID } from "node:crypto";
import { db, ensureDevice } from "./db.ts";
import { handleIncoming } from "./messages.ts";
import { sendToDevice } from "./push.ts";
import { DEFAULT_TZ } from "./time.ts";
import { LINK_CODE_TTL_MS, makeLinkCode, parseLinkCode } from "./wa-code.ts";
import {
  buildReply,
  downloadMedia,
  markRead,
  sendText,
  signLinkToken,
  type WaInbound,
  type WaTransport,
} from "./whatsapp.ts";

/** Default transport: Meta's WhatsApp Cloud API. */
const metaTransport: WaTransport = {
  sendText,
  markRead,
  downloadAudio: (m) => {
    if (!m.mediaId) throw new Error("no media id");
    return downloadMedia(m.mediaId);
  },
};

export function appUrl(): string {
  const explicit = process.env.APP_URL?.trim();
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  const base = explicit || (vercel ? `https://${vercel}` : "");
  if (!base) throw new Error("APP_URL is not set");
  return base.replace(/\/+$/, "");
}

export function linkSecret(): string {
  const s =
    process.env.LINK_SECRET?.trim() || process.env.WHATSAPP_APP_SECRET?.trim() || process.env.TWILIO_AUTH_TOKEN?.trim();
  if (!s) throw new Error("LINK_SECRET is not set");
  return s;
}

/** Push notification to the person's installed app. Never throws, so a push problem cannot stop a message. */
async function notify(deviceId: string, title: string, body: string, url: string): Promise<void> {
  try {
    await sendToDevice(deviceId, { title, body: body.slice(0, 160), url });
  } catch (e) {
    console.error("push notify failed", e);
  }
}

/** One device per WhatsApp number. Created the first time a number messages the app. */
async function deviceIdForWaId(waId: string): Promise<string> {
  const supabase = db();
  const find = async () => {
    const { data, error } = await supabase.from("devices").select("id").eq("wa_id", waId).maybeSingle();
    if (error) throw error;
    return data?.id as string | undefined;
  };
  const existing = await find();
  if (existing) return existing;

  const id = randomUUID();
  const { error } = await supabase.from("devices").insert({ id, wa_id: waId, tz: DEFAULT_TZ });
  if (error) {
    // Two messages from a new number can arrive together; the second insert loses the race.
    const again = await find();
    if (again) return again;
    throw error;
  }
  return id;
}

/* ---------- Linking a WhatsApp number to a browser ---------- */

/** Makes (or replaces) the short code this device sends on WhatsApp to link its number. */
export async function createLinkCode(deviceId: string): Promise<{ code: string; expiresAt: string }> {
  const supabase = db();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = makeLinkCode();
    const { data: clash, error: clashErr } = await supabase.from("devices").select("id").eq("link_code", code).maybeSingle();
    if (clashErr) throw clashErr;
    if (clash && clash.id !== deviceId) continue;
    const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS).toISOString();
    const { error } = await supabase.from("devices").update({ link_code: code, link_code_exp: expiresAt }).eq("id", deviceId);
    if (error) throw error;
    return { code, expiresAt };
  }
  throw new Error("could not create a link code");
}

/**
 * Finishes linking: the number that sent the code becomes this browser's number. If that number had
 * already messaged the app on its own, its tasks are merged into the browser's account.
 */
async function completeLink(code: string, waId: string): Promise<"ok" | "invalid"> {
  const supabase = db();
  const { data: dev, error } = await supabase
    .from("devices")
    .select("id, wa_id, link_code_exp")
    .eq("link_code", code)
    .maybeSingle();
  if (error) throw error;
  if (!dev || !dev.link_code_exp || new Date(dev.link_code_exp as string).getTime() < Date.now()) return "invalid";

  // Linking a different number replaces the old one.
  if (dev.wa_id && dev.wa_id !== waId) {
    await supabase.from("devices").update({ wa_id: null }).eq("id", dev.id);
  }

  const { data: other, error: otherErr } = await supabase.from("devices").select("id").eq("wa_id", waId).maybeSingle();
  if (otherErr) throw otherErr;
  if (other && other.id !== dev.id) {
    await adoptWaDevice(dev.id as string, other.id as string);
  } else {
    const { error: setErr } = await supabase.from("devices").update({ wa_id: waId }).eq("id", dev.id);
    if (setErr) throw setErr;
  }

  await supabase.from("devices").update({ link_code: null, link_code_exp: null }).eq("id", dev.id);
  await notify(
    dev.id as string,
    "WhatsApp linked",
    "Forward a text to the WhatsApp chat and it shows up here.",
    "/"
  );
  return "ok";
}

/** Removes the WhatsApp number from a device. Its tasks stay. */
export async function unlinkDevice(deviceId: string): Promise<void> {
  const { error } = await db().from("devices").update({ wa_id: null }).eq("id", deviceId);
  if (error) throw error;
}

/* ---------- Incoming messages ---------- */

/** Handles one inbound WhatsApp message end to end. Never throws: problems are logged and replied to. */
export async function handleWaMessage(m: WaInbound, t: WaTransport = metaTransport): Promise<void> {
  const supabase = db();

  // Meta retries deliveries, so skip a message we already turned into a draft.
  const { data: seen } = await supabase.from("messages").select("id").eq("wa_message_id", m.id).maybeSingle();
  if (seen) return;

  await t.markRead(m.id);

  try {
    // The Twilio sandbox join message ("join word-word") is not a task, so ignore it.
    if (m.type === "text" && /^\s*join[\s-]+[a-z0-9]+(-[a-z0-9]+)*\s*$/i.test(m.text ?? "")) return;

    // "Link K7M2QX" connects this WhatsApp number to the browser that showed the code.
    if (m.type === "text") {
      const code = parseLinkCode(m.text);
      if (code) {
        const result = await completeLink(code, m.from);
        if (result === "ok") {
          await t.sendText(
            m.from,
            "✅ WhatsApp linked to Don't Forget.\n\nNow forward any text or voice note to this chat: long-press a message in WhatsApp, tap Forward, and choose this chat. It will show up in the app for you to review."
          );
        } else {
          await t.sendText(
            m.from,
            "That link code is not valid or has expired. Open Don't Forget, tap Link WhatsApp, and send the new code."
          );
        }
        return;
      }
    }

    if (m.type !== "text" && m.type !== "audio") {
      await t.sendText(m.from, "I can read text messages and voice notes. Please forward one of those.");
      return;
    }

    const deviceId = await deviceIdForWaId(m.from);

    let audio: { bytes: ArrayBuffer; name: string; type: string } | undefined;
    if (m.type === "audio") {
      if (!m.mediaId && !m.mediaUrl) {
        await t.sendText(m.from, "I could not open that voice note. Please forward it again.");
        await notify(deviceId, "Voice note not added", "I could not open that voice note. Please forward it again.", "/");
        return;
      }
      try {
        const media = await t.downloadAudio(m);
        // No file extension on purpose: the MIME type from WhatsApp decides the format.
        audio = { bytes: media.bytes, name: "voice", type: media.mimeType };
      } catch (e) {
        console.error("WhatsApp media download failed", e);
        await t.sendText(m.from, "I could not download that voice note. Please forward it again.");
        await notify(deviceId, "Voice note not added", "I could not download that voice note. Please forward it again.", "/");
        return;
      }
    }

    const result = await handleIncoming({ deviceId, text: m.text, audio, waMessageId: m.id });

    if (result.kind === "draft") {
      // Push notification in the app, so it works even when WhatsApp replies are not available.
      const first = result.parsed.tasks[0]?.title;
      await notify(
        deviceId,
        result.parsed.is_actionable ? "Task ready to review" : "Message saved as a draft",
        first || result.parsed.summary || "Tap to review and save it.",
        `/draft/${result.id}`
      );
      const link = `${appUrl()}/w/${signLinkToken(deviceId, result.id, linkSecret())}`;
      await t.sendText(m.from, buildReply(result.parsed, link));
    } else if (result.kind === "limit") {
      await notify(deviceId, "Message not added", "You have used your free messages.", "/limit");
      await t.sendText(m.from, `You have used your free messages. See your options: ${appUrl()}/limit`);
    } else {
      await notify(deviceId, "Message not added", result.message, "/");
      await t.sendText(m.from, result.message);
    }
  } catch (e) {
    console.error("handleWaMessage failed", e);
    await t.sendText(m.from, "Something went wrong. Please try again in a minute.").catch(() => null);
  }
}

/**
 * Called when someone opens a review link. If this browser already has its own account (device),
 * the WhatsApp account is merged into it so their existing tasks stay visible. Returns the device id
 * the browser should use afterwards.
 */
export async function adoptWaDevice(browserDeviceId: string | null, waDeviceId: string): Promise<string> {
  if (!browserDeviceId || browserDeviceId === waDeviceId) return waDeviceId;

  const supabase = db();
  const { data: wa, error: waErr } = await supabase
    .from("devices")
    .select("wa_id, messages_used")
    .eq("id", waDeviceId)
    .maybeSingle();
  if (waErr) throw waErr;
  if (!wa?.wa_id) return waDeviceId;

  const target = await ensureDevice(browserDeviceId);
  const { data: tRow, error: tErr } = await supabase.from("devices").select("wa_id").eq("id", browserDeviceId).maybeSingle();
  if (tErr) throw tErr;
  // This browser is already linked to a different number: keep the two accounts separate.
  if (tRow?.wa_id && tRow.wa_id !== wa.wa_id) return waDeviceId;

  for (const table of ["messages", "tasks", "reminders", "feedback"]) {
    const { error } = await supabase.from(table).update({ device_id: browserDeviceId }).eq("device_id", waDeviceId);
    if (error) throw error;
  }
  // The number can belong to only one device, so free it before giving it to the browser's device.
  await supabase.from("devices").update({ wa_id: null }).eq("id", waDeviceId);
  const { error: setErr } = await supabase
    .from("devices")
    .update({ wa_id: wa.wa_id, messages_used: target.messages_used + (wa.messages_used ?? 0) })
    .eq("id", browserDeviceId);
  if (setErr) throw setErr;
  await supabase.from("devices").delete().eq("id", waDeviceId);
  return browserDeviceId;
}
