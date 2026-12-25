import { test } from "node:test";
import assert from "node:assert/strict";
import { buildReminders, customReminderProblem, reminderOptions } from "../lib/reminders.ts";
import { formatFeedbackAlert } from "../lib/feedback.ts";
import { UserFacingError } from "../lib/gemini.ts";

const TZ = "Asia/Kolkata";
const ist = (iso: string) => new Date(`${iso}+05:30`);

test("a task due at 8:00 am gets no 9:00 am same-day reminder", () => {
  const now = ist("2026-12-05T10:00:00");
  const o = reminderOptions({ due_date: "2026-12-06", due_time: "08:00", tz: TZ, now });
  assert.equal(o.morning, null);
  assert.equal(o.morningTooLate, true);
  // The day before (6:00 pm) and 1 hour before (7:00 am) remain.
  assert.equal(o.evening?.date, "2026-12-05");
  assert.equal(o.hour?.time, "07:00");
});

test("buildReminders never schedules the 9:00 am reminder for an 8:00 am task", () => {
  const now = ist("2026-12-05T10:00:00");
  const r = buildReminders({ due_date: "2026-12-06", due_time: "08:00", tz: TZ, now });
  assert.deepEqual(
    r.map((d) => d.toISOString()),
    [ist("2026-12-05T18:00:00").toISOString(), ist("2026-12-06T07:00:00").toISOString()]
  );
});

test("the same-day reminder needs at least one hour before the due time", () => {
  const now = ist("2026-12-05T10:00:00");
  const at = (t: string) => reminderOptions({ due_date: "2026-12-06", due_time: t, tz: TZ, now }).morning;
  assert.ok(at("10:00")); // exactly one hour after 9:00
  assert.equal(at("09:59")?.time, undefined);
  assert.equal(at("09:00"), null);
});

test("no reminder is offered in the past or after the due time", () => {
  const now = ist("2026-12-06T07:30:00");
  const o = reminderOptions({ due_date: "2026-12-06", due_time: "08:00", tz: TZ, now });
  assert.equal(o.evening, null); // yesterday 6 pm has passed
  assert.equal(o.morning, null);
  assert.equal(o.hour, null); // 7:00 am has passed
  for (const d of buildReminders({ due_date: "2026-12-06", due_time: "08:00", tz: TZ, now })) {
    assert.ok(d.getTime() > now.getTime());
    assert.ok(d.getTime() < ist("2026-12-06T08:00:00").getTime());
  }
});

test("without a due time the same-day reminder stays at 9:00 am", () => {
  const now = ist("2026-12-05T10:00:00");
  const o = reminderOptions({ due_date: "2026-12-06", due_time: null, tz: TZ, now });
  assert.equal(o.morning?.time, "09:00");
  assert.equal(o.hour, null);
});

test("custom reminders must be in the future and before the due time", () => {
  const now = ist("2026-12-05T10:00:00");
  const base = { tz: TZ, due_date: "2026-12-06", due_time: "08:00", now };
  assert.equal(customReminderProblem({ ...base, date: "2026-12-05", time: "09:00" }), "past");
  assert.equal(customReminderProblem({ ...base, date: "2026-12-06", time: "09:00" }), "after_due");
  assert.equal(customReminderProblem({ ...base, date: "2026-12-06", time: "06:00" }), "ok");
  // No due time: the task is due by the end of the day.
  assert.equal(customReminderProblem({ ...base, due_time: null, date: "2026-12-06", time: "20:00" }), "ok");
});

test("busy and timeout errors carry a code so the app can offer a retry", () => {
  assert.equal(new UserFacingError("x", "busy").code, "busy");
  assert.equal(new UserFacingError("x", "timeout").code, "timeout");
  assert.equal(new UserFacingError("x").code, "other");
  assert.ok(new UserFacingError("x") instanceof Error);
});

test("feedback alert text is short and readable", () => {
  const t = formatFeedbackAlert({ kind: "saved", rating: 4, tags: [], comment: "Date was right", excerpt: "Pay bill tomorrow" });
  assert.match(t, /Saved a task · 4\/5/);
  assert.match(t, /"Date was right"/);
  assert.match(t, /About: Pay bill tomorrow/);
  const d = formatFeedbackAlert({ kind: "discarded_task", rating: null, tags: ["Wrong date", "Other"], comment: null, excerpt: null });
  assert.match(d, /Discarded a task · Wrong date, Other/);
  assert.ok(formatFeedbackAlert({ kind: "saved", rating: 1, tags: [], comment: "x".repeat(5000), excerpt: null }).length <= 600);
});
