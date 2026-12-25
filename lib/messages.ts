import { db, ensureDevice, freeTierStatus } from "./db.ts";
import { audioMimeType, processMessage, UserFacingError } from "./gemini.ts";
import type { ParsedMessage } from "./normalize.ts";

/** busy and timeout are worth a retry; other errors need a change by the person. */
export type ErrorCode = "busy" | "timeout" | "other";

export type IncomingResult =
  | { kind: "draft"; id: string; parsed: ParsedMessage }
  | { kind: "limit" }
  | { kind: "error"; message: string; code: ErrorCode };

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
  if (!text && !args.audio) {
    return { kind: "error", message: "Nothing was shared. Share a message or a voice note.", code: "other" };
  }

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
        code: "other",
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
    if (e instanceof UserFacingError) return { kind: "error", message: e.message, code: e.code };
    // A request that was cut off by its time limit.
    const name = (e as { name?: string } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      return { kind: "error", message: "The AI is taking longer than usual.", code: "timeout" };
    }
    console.error("handleIncoming failed", e);
    return { kind: "error", message: "Something went wrong. Please try again.", code: "busy" };
  }
}

/**
 * Saves the person's own words as a draft task without using the AI ("Save as plain reminder").
 * The title is the text itself and the due date is left for the person to pick on the review screen.
 * It does not count against the free message limit.
 */
export async function createPlainDraft(args: { deviceId: string; tz?: string | null; text: string }): Promise<{ id: string } | null> {
  const text = args.text.trim().slice(0, 6000);
  if (!text) return null;
  await ensureDevice(args.deviceId, args.tz);

  const title = text.replace(/\s+/g, " ").slice(0, 200);
  const parsed: ParsedMessage = {
    language: "unknown",
    transcript: "",
    summary: "",
    is_actionable: true,
    tasks: [
      {
        title,
        due_date: null,
        due_time: null,
        recurrence: null,
        notes: null,
        items: [],
        check: null,
      },
    ],
  };

  const { data, error } = await db()
    .from("messages")
    .insert({
      device_id: args.deviceId,
      source: "text",
      original_text: text,
      transcript: null,
      summary: null,
      language: parsed.language,
      parsed,
      status: "pending",
    })
    .select("id")
    .single();
  if (error) throw error;
  return { id: data.id as string };
}
