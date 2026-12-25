import { describeNow, todayInTz } from "./time.ts";
import { normalizeParsed, type ParsedMessage } from "./normalize.ts";
import { hindiDate, hindiTime } from "./hindi.ts";

const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // Vercel serverless request bodies are limited to about 4.5 MB.

/** An error whose message is safe to show. `code` tells the screen whether a retry makes sense. */
export class UserFacingError extends Error {
  code: "busy" | "timeout" | "other";
  constructor(message: string, code: "busy" | "timeout" | "other" = "other") {
    super(message);
    this.code = code;
  }
}

/** Longest we wait for the AI in total. The app gives up a little later (20 seconds) and offers a plain reminder. */
const AI_DEADLINE_MS = 17000;

const SCHEMA = {
  type: "OBJECT",
  properties: {
    language: { type: "STRING", description: "english, hindi or hinglish" },
    transcript: { type: "STRING", description: "Exact words spoken. Empty string for text messages." },
    summary: { type: "STRING", description: "One or two short lines." },
    is_task: {
      type: "BOOLEAN",
      description: "true only if the person must DO something or be somewhere (an action). false for information only.",
    },
    tasks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          title: { type: "STRING" },
          due_date: { type: "STRING", nullable: true, description: "YYYY-MM-DD" },
          due_time: { type: "STRING", nullable: true, description: "HH:MM, 24 hour" },
          stated_weekday: { type: "STRING", nullable: true, description: "English weekday name if the message names one" },
          recurrence: { type: "STRING", nullable: true },
          notes: { type: "STRING", nullable: true },
          items: {
            type: "ARRAY",
            items: { type: "STRING" },
            description: "Separate small things to buy or do for this task, e.g. [\"aata\", \"dal\"]. Empty when there is no list.",
          },
        },
        required: ["title"],
      },
    },
  },
  required: ["language", "transcript", "summary", "is_task", "tasks"],
};

function buildPrompt(now: string, hasAudio: boolean): string {
  return `You turn forwarded WhatsApp messages into tasks for a busy household manager in India.
The message is in English, Hindi (Devanagari) or Hinglish (Hindi in Roman letters, mixed with English).
${hasAudio ? "The message is a voice note. First transcribe it exactly as spoken, keeping the original language and script; Hinglish stays in Roman letters." : "The message is text. Leave transcript as an empty string."}

Current date and time: ${now}. Use it to resolve every relative date.

Rules:
- summary: one or two short lines, in the language of the message (Hinglish stays in Roman letters).
- Create one task for each separate action. If several small items share one deadline (for example groceries "aata, dal"), make ONE task with a short title (for example "Buy aata and dal") and put each item in items as a separate entry ("aata", "dal"). Use items only for real lists of things to buy or do; otherwise leave it empty.
- First decide is_task. A TASK means the reader must DO something, or be somewhere, or pay/send/buy/call/submit something, usually by a time. Examples of tasks: "pay electricity bill by 15th", "buy milk", "call the plumber tomorrow", "meeting at 4 pm", "submit form by Friday".
- is_task = false for INFORMATION ONLY: news, announcements, FYIs, status updates ("water supply is back"), greetings, good-morning forwards, jokes, motivational quotes, promotions, OTPs, photos or links shared without a request, and chit-chat. A date in the text does NOT make it a task by itself; there must be something the reader has to do. When unsure, choose false.
- When is_task is false, return an empty tasks array, and make summary a short plain description of what the message says.
- Notices become a task only when they need action or attendance (for example "water cut 10 am to 2 pm, store water" or "society meeting Sunday 6 pm").
- Messages about a change of plan or availability on a day are tasks too, because the reader must note or act on them: someone will not come, will be late, a class or meeting is cancelled or moved, a holiday. Example: "मैं कल नहीं आऊंगी" means "I will not come tomorrow": is_task true, title "मैं कल नहीं आऊंगी" (or a short form), due_date tomorrow.
- title: short, imperative, in the message's language. Keep names, amounts and quantities unchanged.
- due_date as YYYY-MM-DD. Words: aaj/today = today; kal = tomorrow when talking about the future (yesterday only if clearly past); parso = day after tomorrow; agle hafte/next week = same weekday next week; is mahine/this month with no day = last day of this month; weekday names = the next occurrence. If a date has no year, use the next future occurrence.
- Hindi in Devanagari works the same way. आज = today; कल = tomorrow for a future statement (आऊंगी, जाऊंगा, होगा, करना है) and yesterday for a past one (था, गया, आई); परसों = day after tomorrow; अगले हफ्ते = next week; सोमवार मंगलवार बुधवार गुरुवार शुक्रवार शनिवार रविवार are Monday to Sunday (put the English name in stated_weekday). Devanagari digits ०१२३४५६७८९ are 0123456789. बजे means o'clock: सुबह 7 बजे = 07:00, दोपहर 2 बजे = 14:00, शाम 5 बजे = 17:00, रात 9 बजे = 21:00. Keep titles in Devanagari when the message is in Devanagari.
- due_time as HH:MM in 24 hour time when a time is stated (for a range such as 10 am to 2 pm use the start). Words: subah = 09:00, dopahar = 14:00, shaam = 18:00, raat = 21:00 only if no clearer time is given and the message implies a time of day.
- stated_weekday: only if the message text itself contains a weekday name AND also gives a numeric date (never for tomorrow, today, kal or tom, and never copy today's weekday), put the weekday name in English here; never fix a mismatch yourself.
- recurrence: only when stated (every month, har mahine, every Sunday), else null.
- If nothing says when, due_date is null. Do not invent dates.
Return JSON only.`;
}

export function audioMimeType(name: string, declared: string): string | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  const byExt: Record<string, string> = {
    opus: "audio/ogg",
    ogg: "audio/ogg",
    oga: "audio/ogg",
    m4a: "audio/mp4",
    mp4: "audio/mp4",
    mp3: "audio/mpeg",
    aac: "audio/aac",
    wav: "audio/wav",
    flac: "audio/flac",
  };
  if (byExt[ext]) return byExt[ext];
  const d = declared.toLowerCase().split(";")[0].trim();
  if (d.startsWith("audio/") && d !== "audio/amr") {
    if (d === "audio/x-m4a") return "audio/mp4";
    if (d === "audio/mpeg3" || d === "audio/x-mpeg-3") return "audio/mpeg";
    return d;
  }
  if (d === "application/ogg") return "audio/ogg";
  return null;
}

export async function processMessage(input: {
  text?: string;
  audio?: { bytes: ArrayBuffer; mimeType: string };
  tz: string;
  now?: Date;
}): Promise<ParsedMessage> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not set");
  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite";
  const now = input.now ?? new Date();

  const parts: Record<string, unknown>[] = [{ text: buildPrompt(describeNow(input.tz, now), !!input.audio) }];
  if (input.text) parts.push({ text: `Message:\n${input.text.slice(0, 6000)}` });
  if (input.audio) {
    if (input.audio.bytes.byteLength > MAX_AUDIO_BYTES) {
      throw new UserFacingError("That voice note is too large (limit about 4 MB, roughly 4 minutes). Try a shorter one.");
    }
    parts.push({
      inlineData: {
        mimeType: input.audio.mimeType,
        data: Buffer.from(input.audio.bytes).toString("base64"),
      },
    });
  }

  // Newer models manage thinking themselves; only send a budget if one is set explicitly.
  const budgetEnv = process.env.GEMINI_THINKING_BUDGET?.trim();
  const thinkingConfig = budgetEnv ? { thinkingBudget: Number(budgetEnv) } : undefined;
  const payload = JSON.stringify({
    contents: [{ role: "user", parts }],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
      responseSchema: SCHEMA,
      ...(thinkingConfig ? { thinkingConfig } : {}),
    },
  });

  // Try the main model twice, then a fallback model, when Gemini is busy (429/500/503).
  const fallback = process.env.GEMINI_FALLBACK_MODEL?.trim() || "gemini-2.5-flash";
  const attempts = [model, model, ...(fallback !== model ? [fallback] : [])];
  let res: Response | null = null;
  let timedOut = false;
  const startedAt = Date.now();
  for (let i = 0; i < attempts.length; i++) {
    const left = AI_DEADLINE_MS - (Date.now() - startedAt);
    if (left < 1500) {
      timedOut = true;
      break;
    }
    try {
      res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${attempts[i]}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
          body: payload,
          // Each try gets whatever is left of the deadline, so a slow answer cannot hang for a minute.
          signal: AbortSignal.timeout(left),
        }
      );
    } catch (e) {
      // Timed out or the network dropped: move on to the next model while there is time left.
      console.error("Gemini request failed", attempts[i], (e as Error).name);
      res = null;
      timedOut = true;
      continue;
    }
    timedOut = false;
    const busy = res.status === 429 || res.status === 500 || res.status === 503;
    if (!busy) break;
    console.error("Gemini busy", attempts[i], res.status);
    if (i < attempts.length - 1) await new Promise((r) => setTimeout(r, 800));
  }
  if (!res) {
    if (timedOut) throw new UserFacingError("The AI is taking longer than usual.", "timeout");
    throw new UserFacingError("The AI service is unavailable. Please try again.", "busy");
  }

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error("Gemini error", res.status, body.slice(0, 500));
    let detail = "";
    try {
      detail = (JSON.parse(body) as { error?: { message?: string } }).error?.message ?? "";
    } catch {
      detail = body;
    }
    if (res.status === 429 || res.status === 500 || res.status === 503) {
      throw new UserFacingError("The AI service is busy right now.", "busy");
    }
    throw new UserFacingError(`The AI service returned an error (${res.status}): ${detail.slice(0, 200)}`);
  }

  const json = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    console.error("Gemini returned non-JSON", text.slice(0, 300));
    throw new UserFacingError("Could not read the AI response.", "busy");
  }

  const today = todayInTz(input.tz, now);
  const parsed = normalizeParsed(raw, today, input.text || undefined);
  if (!input.audio && !parsed.transcript) parsed.transcript = "";

  // Safety net for Hindi and Hinglish: if the AI found a task but left the date or time empty, read
  // simple words such as कल, आज, परसों and "शाम 5 बजे" ourselves. Never overrides what the AI found.
  const source = input.text || parsed.transcript;
  if (source) {
    const date = hindiDate(source, today);
    const time = hindiTime(source);
    for (const t of parsed.tasks) {
      if (!t.due_date && !t.check && date) t.due_date = date;
      if (!t.due_time && time && t.due_date) t.due_time = time;
    }
  }
  return parsed;
}
