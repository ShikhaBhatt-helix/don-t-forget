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

/**
 * Default reminder times for a task (requirement F13):
 *  - the evening before (if enabled),
 *  - the morning of the due day (skipped when the task is due early in the morning),
 *  - 60 minutes before the due time (when a time is set).
 * Only times in the future are returned. A task due today with nothing left gets one reminder in 2 minutes.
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

  const candidates: Date[] = [];

  if (wantEvening) {
    candidates.push(zonedToUtc(addDays(due_date, -1), settings.evening_time, tz));
  }

  const morningOk = !due_time || due_time >= addMinutes(settings.morning_time, 60);
  if (wantMorning && morningOk) {
    candidates.push(zonedToUtc(due_date, settings.morning_time, tz));
  }

  if (wantHour && due_time) {
    const due = zonedToUtc(due_date, due_time, tz);
    candidates.push(new Date(due.getTime() - 60 * 60 * 1000));
  }

  const future = candidates
    .filter((d) => d.getTime() > now.getTime() + 30 * 1000)
    .sort((a, b) => a.getTime() - b.getTime());

  // De-duplicate identical minutes.
  const unique: Date[] = [];
  for (const d of future) {
    if (!unique.some((u) => Math.abs(u.getTime() - d.getTime()) < 60 * 1000)) unique.push(d);
  }

  const nothingChosen = !wantEvening && !wantMorning && !wantHour;
  if (!nothingChosen && unique.length === 0 && due_date === todayInTz(tz, now)) {
    const dueStillAhead = !due_time || zonedToUtc(due_date, due_time, tz).getTime() > now.getTime();
    if (dueStillAhead) unique.push(new Date(now.getTime() + 2 * 60 * 1000));
  }

  return unique;
}

function addMinutes(hhmm: string, minutes: number): string {
  const [h, m] = hhmm.split(":").map(Number);
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}
