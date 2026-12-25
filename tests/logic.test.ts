import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, nearestWeekday, weekdayOf, zonedToUtc, todayInTz, formatDateLabel } from "../lib/time.ts";
import { normalizeParsed, cleanItems } from "../lib/normalize.ts";
import { buildReminders } from "../lib/reminders.ts";
import { audioMimeType } from "../lib/gemini.ts";

const TZ = "Asia/Kolkata";

test("zonedToUtc converts IST wall time to UTC", () => {
  assert.equal(zonedToUtc("2026-12-06", "09:00", TZ).toISOString(), "2026-12-06T03:30:00.000Z");
  assert.equal(zonedToUtc("2026-12-05", "00:15", TZ).toISOString(), "2026-12-04T18:45:00.000Z");
});

test("todayInTz uses the local date, not UTC", () => {
  // 2026-12-05 22:00 UTC is already 6 Dec in India.
  assert.equal(todayInTz(TZ, new Date("2026-12-05T22:00:00Z")), "2026-12-06");
});

test("12 Dec 2026 is a Saturday and the nearest Friday is 11 Dec", () => {
  assert.equal(weekdayOf("2026-12-12"), 6);
  assert.equal(nearestWeekday("2026-12-12", 5), "2026-12-11");
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(formatDateLabel("2026-12-11"), "Fri 11 Dec");
});

test("a weekday and date that disagree ask the user instead of guessing", () => {
  const out = normalizeParsed(
    {
      language: "english",
      transcript: "",
      summary: "Parents teacher meeting",
      tasks: [{ title: "Parents teacher meeting", due_date: "2026-12-12", stated_weekday: "Friday" }],
    },
    "2026-12-05"
  );
  assert.equal(out.tasks.length, 1);
  assert.equal(out.tasks[0].due_date, null);
  assert.ok(out.tasks[0].check);
  assert.deepEqual(out.tasks[0].check!.options.map((o) => o.date), ["2026-12-11", "2026-12-12"]);
});

test("matching weekday and date pass through", () => {
  const out = normalizeParsed(
    { summary: "x", tasks: [{ title: "PTM", due_date: "2026-12-11", stated_weekday: "Friday" }] },
    "2026-12-05"
  );
  assert.equal(out.tasks[0].due_date, "2026-12-11");
  assert.equal(out.tasks[0].check, null);
});

test("past dates are flagged and invalid fields are dropped", () => {
  const out = normalizeParsed(
    { summary: "x", tasks: [{ title: "Old", due_date: "2026-11-01" }, { title: "Bad", due_date: "tomorrow", due_time: "25:99" }, { title: "" }] },
    "2026-12-05"
  );
  assert.equal(out.tasks.length, 2);
  assert.ok(out.tasks[0].check);
  assert.equal(out.tasks[1].due_date, null);
  assert.equal(out.tasks[1].due_time, null);
});

test("no tasks means not actionable", () => {
  const out = normalizeParsed({ summary: "Good morning", tasks: [] }, "2026-12-05");
  assert.equal(out.is_actionable, false);
});

test("default reminders: evening before and morning of", () => {
  const now = new Date("2026-12-05T04:30:00Z"); // 10:00 IST on 5 Dec
  const r = buildReminders({ due_date: "2026-12-06", due_time: null, tz: TZ, now });
  assert.deepEqual(
    r.map((d) => d.toISOString()),
    ["2026-12-05T12:30:00.000Z", "2026-12-06T03:30:00.000Z"]
  );
});

test("a due time adds a one-hour-before reminder", () => {
  const now = new Date("2026-12-05T04:30:00Z");
  const r = buildReminders({ due_date: "2026-12-06", due_time: "17:00", tz: TZ, now });
  assert.equal(r.length, 3);
  assert.equal(r[2].toISOString(), "2026-12-06T10:30:00.000Z"); // 16:00 IST
});

test("past reminder times are skipped", () => {
  const now = new Date("2026-12-05T16:00:00Z"); // 21:30 IST, evening reminder already passed
  const r = buildReminders({ due_date: "2026-12-06", due_time: null, tz: TZ, now });
  assert.equal(r.length, 1);
  assert.equal(r[0].toISOString(), "2026-12-06T03:30:00.000Z");
});

test("a task due today with nothing left still gets one reminder soon", () => {
  const now = new Date("2026-12-05T10:00:00Z"); // 15:30 IST
  const r = buildReminders({ due_date: "2026-12-05", due_time: null, tz: TZ, now });
  assert.equal(r.length, 1);
  assert.equal(r[0].getTime() - now.getTime(), 2 * 60 * 1000);
});

test("user can turn every reminder off", () => {
  const now = new Date("2026-12-05T04:30:00Z");
  const r = buildReminders({
    due_date: "2026-12-06",
    due_time: null,
    tz: TZ,
    now,
    choice: { evening_before: false, morning: false, hour_before: false },
  });
  assert.equal(r.length, 0);
});

test("no due date means no reminders", () => {
  assert.equal(buildReminders({ due_date: null, due_time: null, tz: TZ }).length, 0);
});

test("WhatsApp voice notes (.opus) are sent as audio/ogg", () => {
  assert.equal(audioMimeType("PTT-20261205-WA0001.opus", ""), "audio/ogg");
  assert.equal(audioMimeType("voice", "audio/ogg; codecs=opus"), "audio/ogg");
  assert.equal(audioMimeType("note.m4a", "audio/x-m4a"), "audio/mp4");
  assert.equal(audioMimeType("note.amr", "audio/amr"), null);
  assert.equal(audioMimeType("photo.jpg", "image/jpeg"), null);
});

test("sub-items are cleaned: trimmed, unique, capped, and kept on the task", () => {
  assert.deepEqual(cleanItems([" aata ", "dal", "Dal", "", 5, null]), ["aata", "dal"]);
  assert.deepEqual(cleanItems("aata"), []);
  assert.equal(cleanItems(Array.from({ length: 30 }, (_, i) => `item ${i}`)).length, 15);
  const out = normalizeParsed({ tasks: [{ title: "Buy aata and dal", items: ["aata", "dal"] }, { title: "Pay bill" }] }, "2026-12-05");
  assert.deepEqual(out.tasks[0].items, ["aata", "dal"]);
  assert.deepEqual(out.tasks[1].items, []);
});

test("information-only messages (is_task false) carry no tasks even if the model returned some", () => {
  const out = normalizeParsed(
    { is_task: false, summary: "Water supply is back", tasks: [{ title: "Water supply", due_date: "2026-12-10" }] },
    "2026-12-05"
  );
  assert.equal(out.tasks.length, 0);
  assert.equal(out.is_actionable, false);
  assert.equal(normalizeParsed({ is_task: true, tasks: [{ title: "Pay bill" }] }, "2026-12-05").tasks.length, 1);
});

test("a weekday the message never mentions is ignored (pay electricity tom)", () => {
  const out = normalizeParsed(
    { summary: "x", tasks: [{ title: "Pay electricity", due_date: "2026-12-26", due_time: "08:00", stated_weekday: "Friday" }] },
    "2026-12-25",
    "pay electricity tom at 8 am"
  );
  assert.equal(out.tasks[0].due_date, "2026-12-26");
  assert.equal(out.tasks[0].check, null);
});
