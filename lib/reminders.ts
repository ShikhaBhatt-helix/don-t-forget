import { addDays, todayInTz, zonedToUtc } from "./time.ts";

export type ReminderSettings = {
  morning_time: string; // "09:00"
  evening_before: boolean;
  evening_time: string; // "18:00"
};

export const DEFAULT_SETTINGS: ReminderSettings = {
  morning_time: "09:00",
  evening_before: true,
  evening_time: "18:00",
};

/** Which of the default reminders the user wants for one task. Anything left undefined uses the default. */
export type ReminderChoice = {
  evening_before?: boolean;
  morning?: boolean;
  hour_before?: boolean;
};

const HOUR = 60 * 60 * 1000;
/** A reminder this close to now counts as already passed. */
const SOON = 30 * 1000;

/** One reminder a task can have: the instant it fires, plus the local date and time to show. */
export type ReminderOption = { at: Date; date: string; time: string };

export type ReminderOptions = {
  /** The due date and time as an instant; null when the task has no due time. */
  dueAt: Date | null;
  evening: ReminderOption | null;
  morning: ReminderOption | null;
  hour: ReminderOption | null;
  /** True when the same-day reminder is hidden only because it would be less than an hour before the due time. */
  morningTooLate: boolean;
};

/** Local date ("2026-12-06") and time ("08:00") of an instant in a time zone. */
export function localParts(at: Date, tz: string): { date: string; time: string } {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
  return { date, time: time === "24:00" ? "00:00" : time };
}

/**
 * Which reminders make sense for a task. This is the single rule set used by the review screen and by
 * the server, so what the person sees is what gets scheduled:
 *  - a reminder in the past is not offered,
 *  - nothing is offered after the due time,
 *  - the same-day reminder must be at least one hour before the due time (so a task due at 8:00 am
 *    gets no 9:00 am reminder; the "1 hour before" reminder covers it).
 */
export function reminderOptions(args: {
  due_date: string | null;
  due_time: string | null;
  tz: string;
  settings?: ReminderSettings;
  now?: Date;
}): ReminderOptions {
  const { due_date, due_time, tz } = args;
  const settings = args.settings ?? DEFAULT_SETTINGS;
  const now = args.now ?? new Date();
  const out: ReminderOptions = { dueAt: null, evening: null, morning: null, hour: null, morningTooLate: false };
  if (!due_date) return out;

  const dueAt = due_time ? zonedToUtc(due_date, due_time, tz) : null;
  out.dueAt = dueAt;
  const future = (d: Date) => d.getTime() > now.getTime() + SOON;

  const eveningDate = addDays(due_date, -1);
  const eveningAt = zonedToUtc(eveningDate, settings.evening_time, tz);
  if (future(eveningAt) && (!dueAt || eveningAt.getTime() < dueAt.getTime())) {
    out.evening = { at: eveningAt, date: eveningDate, time: settings.evening_time };
  }

  const morningAt = zonedToUtc(due_date, settings.morning_time, tz);
  const morningFits = !dueAt || morningAt.getTime() <= dueAt.getTime() - HOUR;
  if (future(morningAt) && morningFits) {
    out.morning = { at: morningAt, date: due_date, time: settings.morning_time };
  } else if (future(morningAt) && !morningFits) {
    out.morningTooLate = true;
  }

  if (dueAt) {
    const hourAt = new Date(dueAt.getTime() - HOUR);
    if (future(hourAt)) out.hour = { at: hourAt, ...localParts(hourAt, tz) };
  }
  return out;
}

/** Why a hand-picked reminder time cannot be used, or "ok". */
export function customReminderProblem(args: {
  date: string;
  time: string;
  tz: string;
  due_date: string | null;
  due_time: string | null;
  now?: Date;
}): "ok" | "past" | "after_due" {
  const now = args.now ?? new Date();
  const at = zonedToUtc(args.date, args.time, args.tz);
  if (at.getTime() <= now.getTime() + SOON) return "past";
  if (args.due_date) {
    // Without a due time the task is due by the end of the day.
    const dueAt = zonedToUtc(args.due_date, args.due_time ?? "23:59", args.tz);
    if (at.getTime() > dueAt.getTime()) return "after_due";
  }
  return "ok";
}

/**
 * Default reminder times for a task (requirement F13):
 *  - the evening before (if enabled),
 *  - the morning of the due day, only when it is at least one hour before the due time,
 *  - 60 minutes before the due time (when a time is set).
 * Only times in the future and before the due time are returned. A task due today with nothing left
 * gets one reminder in 2 minutes.
 */
export function buildReminders(args: {
  due_date: string | null;
  due_time: string | null;
  tz: string;
  settings?: ReminderSettings;
  choice?: ReminderChoice;
  now?: Date;
}): Date[] {
  const { due_date, due_time, tz } = args;
  const settings = args.settings ?? DEFAULT_SETTINGS;
  const choice = args.choice ?? {};
  const now = args.now ?? new Date();
  if (!due_date) return [];

  const wantEvening = choice.evening_before ?? settings.evening_before;
  const wantMorning = choice.morning ?? true;
  const wantHour = choice.hour_before ?? true;

  const opts = reminderOptions({ due_date, due_time, tz, settings, now });
  const candidates: Date[] = [];
  if (wantEvening && opts.evening) candidates.push(opts.evening.at);
  if (wantMorning && opts.morning) candidates.push(opts.morning.at);
  if (wantHour && opts.hour) candidates.push(opts.hour.at);

  const sorted = candidates.sort((a, b) => a.getTime() - b.getTime());

  // De-duplicate identical minutes.
  const unique: Date[] = [];
  for (const d of sorted) {
    if (!unique.some((u) => Math.abs(u.getTime() - d.getTime()) < 60 * 1000)) unique.push(d);
  }

  const nothingChosen = !wantEvening && !wantMorning && !wantHour;
  if (!nothingChosen && unique.length === 0 && due_date === todayInTz(tz, now)) {
    const dueStillAhead = !due_time || zonedToUtc(due_date, due_time, tz).getTime() > now.getTime();
    if (dueStillAhead) unique.push(new Date(now.getTime() + 2 * 60 * 1000));
  }

  return unique;
}
