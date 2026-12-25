// Validates and cleans the model's JSON output. Pure code, unit-tested in tests/.
import {
  formatDateLabel,
  isValidDateStr,
  isValidTimeStr,
  nearestWeekday,
  weekdayIndexFromName,
  weekdayName,
  weekdayOf,
} from "./time.ts";

export type TaskCheck = {
  message: string;
  options: { date: string; label: string }[];
};

export type ParsedTask = {
  title: string;
  due_date: string | null;
  due_time: string | null;
  recurrence: string | null;
  notes: string | null;
  /** Small items that belong to this task, e.g. ["aata", "dal"]. */
  items: string[];
  check: TaskCheck | null;
};

export type ParsedMessage = {
  language: string;
  transcript: string;
  summary: string;
  is_actionable: boolean;
  tasks: ParsedTask[];
};

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

function strOrNull(v: unknown, max: number): string | null {
  const s = str(v, max);
  return s ? s : null;
}

/** Keeps up to 15 short, non-empty, unique item names. */
export function cleanItems(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    const s = str(x, 80);
    if (s && !out.some((y) => y.toLowerCase() === s.toLowerCase())) out.push(s);
    if (out.length >= 15) break;
  }
  return out;
}

/**
 * Requirement F8: when a named weekday and a numeric date disagree (for example "Friday, 12 Dec" when
 * 12 Dec is a Saturday) ask the user instead of guessing. Also flags dates that have already passed.
 */
const WEEKDAY_WORDS: string[][] = [
  ["sunday", "sun", "ravivar", "itwar", "रविवार", "इतवार"],
  ["monday", "mon", "somvar", "सोमवार"],
  ["tuesday", "tue", "tues", "mangalvar", "मंगलवार"],
  ["wednesday", "wed", "budhvar", "बुधवार"],
  ["thursday", "thu", "thur", "thurs", "guruvar", "veervar", "गुरुवार", "बृहस्पतिवार", "वीरवार"],
  ["friday", "fri", "shukravar", "शुक्रवार"],
  ["saturday", "sat", "shanivar", "शनिवार"],
];

/** True when the message text really names that weekday. Stops the AI inventing a weekday (e.g. today's). */
export function mentionsWeekday(text: string, wd: number): boolean {
  const t = text.toLowerCase();
  return WEEKDAY_WORDS[wd].some((w) =>
    /^[a-z]+$/.test(w) ? new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(t) : t.includes(w)
  );
}

export function normalizeParsed(raw: unknown, today: string, sourceText?: string): ParsedMessage {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  // The model decides first whether this is a task at all; information-only messages carry no tasks.
  const rawTasks = r.is_task === false ? [] : Array.isArray(r.tasks) ? r.tasks : [];

  const tasks: ParsedTask[] = [];
  for (const t of rawTasks.slice(0, 12)) {
    if (!t || typeof t !== "object") continue;
    const o = t as Record<string, unknown>;
    const title = str(o.title, 200);
    if (!title) continue;

    let due_date = isValidDateStr(o.due_date) ? o.due_date : null;
    const due_time = isValidTimeStr(o.due_time) ? o.due_time : null;
    let check: TaskCheck | null = null;

    let statedWd = weekdayIndexFromName(typeof o.stated_weekday === "string" ? o.stated_weekday : null);
    // Only trust a stated weekday if the message text really contains it.
    const srcText = (sourceText ?? "") || str(r.transcript, 8000);
    if (statedWd !== null && srcText && !mentionsWeekday(srcText, statedWd)) statedWd = null;
    if (due_date && statedWd !== null && weekdayOf(due_date) !== statedWd) {
      const alt = nearestWeekday(due_date, statedWd);
      check = {
        message: `The message says ${weekdayName(statedWd)} but ${formatDateLabel(due_date)} is a ${weekdayName(
          weekdayOf(due_date)
        )}. Which one is right?`,
        options: [
          { date: alt, label: formatDateLabel(alt) },
          { date: due_date, label: formatDateLabel(due_date) },
        ],
      };
      // Do not pick for the user: leave the date unset until they choose.
      due_date = null;
    } else if (due_date && due_date < today) {
      check = {
        message: `${formatDateLabel(due_date)} has already passed. Please pick the right date.`,
        options: [],
      };
      due_date = null;
    }

    tasks.push({
      title,
      due_date,
      due_time,
      recurrence: strOrNull(o.recurrence, 80),
      notes: strOrNull(o.notes, 300),
      items: cleanItems(o.items),
      check,
    });
  }

  return {
    language: str(r.language, 40) || "unknown",
    transcript: str(r.transcript, 8000),
    summary: str(r.summary, 400),
    is_actionable: tasks.length > 0,
    tasks,
  };
}
