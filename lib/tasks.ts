import { db, type Device } from "./db.ts";
import { buildReminders, customReminderProblem, type ReminderChoice } from "./reminders.ts";
import { isValidDateStr, isValidTimeStr, zonedToUtc } from "./time.ts";

/** A reminder the user picked by hand: a local date and time on their phone. */
export type CustomReminder = { date?: unknown; time?: unknown };

export type TaskInput = {
  title?: unknown;
  due_date?: unknown;
  due_time?: unknown;
  notes?: unknown;
  recurrence?: unknown;
  subtasks?: unknown;
  date_check?: unknown;
  reminders?: ReminderChoice & { custom?: CustomReminder[] };
};

export type SubTask = { text: string; done: boolean };

/** Accepts [{text, done}] or plain strings; keeps up to 15 short items. */
export function cleanSubtasks(v: unknown): SubTask[] {
  if (!Array.isArray(v)) return [];
  const out: SubTask[] = [];
  for (const x of v) {
    const text =
      typeof x === "string" ? x : x && typeof x === "object" && typeof (x as SubTask).text === "string" ? (x as SubTask).text : "";
    const t = text.trim().slice(0, 80);
    if (!t) continue;
    out.push({ text: t, done: typeof x === "object" && x !== null && (x as SubTask).done === true });
    if (out.length >= 15) break;
  }
  return out;
}

export function cleanTaskInput(t: TaskInput) {
  const title = typeof t.title === "string" ? t.title.trim().slice(0, 200) : "";
  if (!title) return null;
  const due_date = isValidDateStr(t.due_date) ? t.due_date : null;
  return {
    title,
    due_date,
    due_time: isValidTimeStr(t.due_time) ? t.due_time : null,
    notes: typeof t.notes === "string" && t.notes.trim() ? t.notes.trim().slice(0, 300) : null,
    recurrence: typeof t.recurrence === "string" && t.recurrence.trim() ? t.recurrence.trim().slice(0, 80) : null,
    subtasks: cleanSubtasks(t.subtasks),
    // A date note only makes sense while the task still has no date.
    date_check:
      !due_date && typeof t.date_check === "string" && t.date_check.trim() ? t.date_check.trim().slice(0, 200) : null,
  };
}

/** Replaces a task's unsent reminders with freshly built defaults. */
export async function rebuildReminders(
  device: Device,
  taskId: string,
  due_date: string | null,
  due_time: string | null,
  choice?: ReminderChoice & { custom?: CustomReminder[] }
) {
  const supabase = db();
  await supabase.from("reminders").delete().eq("task_id", taskId).eq("sent", false);
  const times = buildReminders({ due_date, due_time, tz: device.tz, settings: device.settings, choice });

  // Custom reminders picked by hand (future times only, no duplicates, at most 5).
  const now = Date.now();
  for (const c of (choice?.custom ?? []).slice(0, 5)) {
    const d = c?.date;
    const tm = c?.time;
    if (!isValidDateStr(d) || !isValidTimeStr(tm)) continue;
    const at = zonedToUtc(d, tm, device.tz);
    if (at.getTime() <= now + 30 * 1000) continue;
    // Never remind after the task is due.
    if (customReminderProblem({ date: d, time: tm, tz: device.tz, due_date, due_time }) !== "ok") continue;
    if (times.some((t) => Math.abs(t.getTime() - at.getTime()) < 60 * 1000)) continue;
    times.push(at);
  }
  times.sort((a, b) => a.getTime() - b.getTime());

  if (times.length) {
    const { error } = await supabase
      .from("reminders")
      .insert(times.map((at) => ({ task_id: taskId, device_id: device.id, at: at.toISOString() })));
    if (error) throw error;
  }
  return times;
}

export async function createTask(device: Device, input: TaskInput, messageId: string | null) {
  const clean = cleanTaskInput(input);
  if (!clean) return null;
  const supabase = db();
  const { data, error } = await supabase
    .from("tasks")
    .insert({ device_id: device.id, message_id: messageId, ...clean })
    .select("*")
    .single();
  if (error) throw error;
  await rebuildReminders(device, data.id, clean.due_date, clean.due_time, input.reminders);
  return data;
}
