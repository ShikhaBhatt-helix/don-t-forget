// Pure date helpers. No dependencies, so they can be unit-tested with plain Node.

export const DEFAULT_TZ = "Asia/Kolkata";

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function isValidTz(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export type ZonedParts = {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0 = Sunday
};

export function getZonedParts(date: Date, tz: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    weekday: "short",
  });
  const map: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) map[p.type] = p.value;
  const wd = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(map.weekday);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour) % 24,
    minute: Number(map.minute),
    weekday: wd,
  };
}

export function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function todayInTz(tz: string, now: Date = new Date()): string {
  const p = getZonedParts(now, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Convert a local wall-clock date and time in `tz` to the matching UTC instant. */
export function zonedToUtc(dateStr: string, timeStr: string, tz: string): Date {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = timeStr.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let result = guess;
  // Two passes handle offsets and DST edges.
  for (let i = 0; i < 2; i++) {
    const p = getZonedParts(new Date(result), tz);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
    result += guess - asUtc;
  }
  return new Date(result);
}

export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

export function weekdayOf(dateStr: string): number {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function weekdayName(index: number): string {
  return WEEKDAYS[index];
}

export function weekdayIndexFromName(name: string | null | undefined): number | null {
  if (!name) return null;
  const n = name.trim().toLowerCase();
  const i = WEEKDAYS.findIndex((w) => w.toLowerCase() === n || w.toLowerCase().slice(0, 3) === n.slice(0, 3));
  return i >= 0 ? i : null;
}

/** The date closest to `dateStr` (within 3 days either way) that falls on weekday `wd`. */
export function nearestWeekday(dateStr: string, wd: number): string {
  const current = weekdayOf(dateStr);
  let diff = wd - current;
  if (diff > 3) diff -= 7;
  if (diff < -3) diff += 7;
  return addDays(dateStr, diff);
}

export function isValidDateStr(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

export function isValidTimeStr(s: unknown): s is string {
  return typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

export function formatDateLabel(dateStr: string): string {
  const [, m, d] = dateStr.split("-").map(Number);
  return `${WEEKDAYS[weekdayOf(dateStr)].slice(0, 3)} ${d} ${MONTHS[m - 1]}`;
}

/** Human line given to the AI model: "Saturday, 2026-12-05, 14:30 (Asia/Kolkata)". */
export function describeNow(tz: string, now: Date = new Date()): string {
  const p = getZonedParts(now, tz);
  return `${WEEKDAYS[p.weekday]}, ${p.year}-${pad(p.month)}-${pad(p.day)}, ${pad(p.hour)}:${pad(p.minute)} (${tz})`;
}

/** "In 2 days" style label used in the task list. */
export function relativeDayLabel(dateStr: string, today: string): string {
  const [y1, m1, d1] = dateStr.split("-").map(Number);
  const [y2, m2, d2] = today.split("-").map(Number);
  const diff = Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff === -1) return "Yesterday";
  if (diff < 0) return `${-diff} days overdue`;
  return formatDateLabel(dateStr);
}
