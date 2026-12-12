import { db, ensureDevice, freeTierStatus } from "./db.ts";
import { audioMimeType, processMessage, UserFacingError } from "./gemini.ts";
import type { ParsedMessage } from "./normalize.ts";

export type IncomingResult =
  | { kind: "draft"; id: string; parsed: ParsedMessage }
  | { kind: "limit" }
  | { kind: "error"; message: string };

export type AudioInput = { bytes: ArrayBuffer; name: string; type: string };

/** Runs one shared message through the AI and stores it as a pending draft. */
export async function handleIncoming(args: {
  deviceId: string;
  tz?: string | null;
  text?: string;
  audio?: AudioInput;
  /** Set for messages that arrive through WhatsApp, so the same message is never processed twice. */
  waMessageId?: string;
}): Promise<IncomingResult> {
  const text = (args.text ?? "").trim();
  if (!text && !args.audio) return { kind: "error", message: "Nothing was shared. Share a message or a voice note." };

  const device = await ensureDevice(args.deviceId, args.tz);
  const tier = freeTierStatus(device);
  if (!tier.allowed) return { kind: "limit" };

  let audio: { bytes: ArrayBuffer; mimeType: string } | undefined;
  if (args.audio) {
    const mimeType = audioMimeType(args.audio.name, args.audio.type);
    if (!mimeType) {
      return {
        kind: "error",
        message: "That audio format is not supported. Voice notes from WhatsApp (.opus) and common formats (.m4a, .mp3, .wav) work.",
      };
    }
    audio = { bytes: args.audio.bytes, mimeType };
  }

  try {
    const parsed = await processMessage({ text: text || undefined, audio, tz: device.tz });

    const supabase = db();
    const { data, error } = await supabase
      .from("messages")
      .insert({
        device_id: device.id,
        source: audio ? "audio" : "text",
        original_text: text || null,
        transcript: parsed.transcript || null,
        summary: parsed.summary || null,
        language: parsed.language,
        parsed,
        status: "pending",
        ...(args.waMessageId ? { wa_message_id: args.waMessageId } : {}),
      })
      .select("id")
      .single();
    if (error) throw error;

    // Count the message once it has been processed, so failures do not use up the free quota.
    await supabase
      .from("devices")
      .update({ messages_used: device.messages_used + 1, last_message_at: new Date().toISOString() })
      .eq("id", device.id);

    return { kind: "draft", id: data.id, parsed };
  } catch (e) {
    if (e instanceof UserFacingError) return { kind: "error", message: e.message };
    console.error("handleIncoming failed", e);
    return { kind: "error", message: "Something went wrong. Please try again." };
  }
}
