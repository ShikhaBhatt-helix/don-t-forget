"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, enablePush, fmtTime, sendJson } from "@/lib/client";
import { formatDateLabel, relativeDayLabel } from "@/lib/time";
import { customReminderProblem, reminderOptions } from "@/lib/reminders";
import FeedbackSheet, { shouldAskSuccessFeedback, type FeedbackKind } from "@/components/FeedbackSheet";
import DateField from "@/components/DateField";

type ServerTask = {
  title: string;
  due_date: string | null;
  due_time: string | null;
  check: { message: string; options: { date: string; label: string }[] } | null;
};
type Draft = {
  message: {
    id: string;
    source: "text" | "audio";
    original_text: string | null;
    transcript: string | null;
    summary: string | null;
    language: string | null;
    status: string;
    tasks: ServerTask[];
  };
  today: string;
  tz: string;
  push_enabled: boolean;
  settings: { morning_time: string; evening_before: boolean; evening_time: string };
};

type Custom = { date: string; time: string };

type EditTask = {
  title: string;
  due_date: string | null;
  due_time: string | null;
  check: ServerTask["check"];
  evening: boolean;
  morning: boolean;
  /** null = automatic: on when the same-day reminder does not fit before the due time. */
  hour: boolean | null;
  custom: Custom[];
};

const ASKED_KEY = "df_asked_push";

function wasAsked(): boolean {
  try {
    return localStorage.getItem(ASKED_KEY) === "1";
  } catch {
    return false;
  }
}
function markAsked() {
  try {
    localStorage.setItem(ASKED_KEY, "1");
  } catch {
    /* ignore */
  }
}

export default function DraftPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tasks, setTasks] = useState<EditTask[]>([]);
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [askReminder, setAskReminder] = useState(false);
  const [editingDue, setEditingDue] = useState<number | null>(null);
  const [editingTime, setEditingTime] = useState<number | null>(null);
  const [customOpen, setCustomOpen] = useState<number | null>(null);
  const [customValue, setCustomValue] = useState("");
  const [customError, setCustomError] = useState<string | null>(null);
  const [showPushAsk, setShowPushAsk] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFail, setPushFail] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<FeedbackKind | null>(null);

  useEffect(() => {
    (async () => {
      const res = await api<Draft & { error?: string }>(`/api/draft/${id}`);
      if (!res.ok) {
        setError(res.data?.error ?? "Could not open this message.");
        return;
      }
      const d = res.data;
      setDraft(d);
      setTasks(
        d.message.tasks.map((t) => ({
          title: t.title,
          due_date: t.due_date,
          due_time: t.due_time,
          check: t.check,
          evening: d.settings.evening_before,
          morning: true,
          hour: null,
          custom: [],
        }))
      );
    })();
  }, [id]);

  const source = draft?.message.transcript || draft?.message.original_text || "";
  const isTask = tasks.length > 0;
  const missingDate = tasks.some((t) => !t.due_date);

  function update(i: number, patch: Partial<EditTask>) {
    setTasks((list) => list.map((t, idx) => (idx === i ? { ...t, ...patch } : t)));
  }

  async function post(body: unknown) {
    setBusy(true);
    setError(null);
    const res = await api<{ error?: string }>(`/api/draft/${id}`, sendJson("POST", body));
    setBusy(false);
    if (!res.ok) {
      setError(res.data?.error ?? "Something went wrong. Please try again.");
      return false;
    }
    return true;
  }

  async function save() {
    setShowPushAsk(false);
    const ok = await post({
      action: "save",
      tasks: tasks.map((t) => {
        // Only send reminders the person can see as available (past ones and ones after the due time are hidden).
        const o = optionsFor(t);
        return {
          title: t.title,
          due_date: t.due_date,
          due_time: t.due_time,
          subtasks: [],
          date_check: null,
          reminders: {
            evening_before: t.evening && !!o.evening,
            morning: t.morning && !!o.morning,
            hour_before: hourOn(t, o),
            custom: t.custom,
          },
        };
      }),
    });
    if (ok) afterAction("saved");
  }

  // After a save the task list opens straight away. The feedback question (Fibonacci schedule) is shown there.
  // After a discard it is always asked, here.
  function afterAction(kind: FeedbackKind) {
    if (kind === "saved") {
      try {
        sessionStorage.setItem(
          "df_saved_flash",
          shouldAskSuccessFeedback() ? JSON.stringify({ kind: "saved", excerpt: source.slice(0, 300) }) : "1"
        );
      } catch {
        /* ignore */
      }
      router.push("/");
      return;
    }
    setFeedback(kind);
  }

  // Reminders permission is asked here, the first time someone saves a task.
  function onSave() {
    if (missingDate) return;
    if (draft && !draft.push_enabled && !wasAsked()) {
      setPushFail(null);
      setShowPushAsk(true);
      return;
    }
    save();
  }

  async function allowReminders() {
    setPushBusy(true);
    setPushFail(null);
    const r = await enablePush();
    setPushBusy(false);
    markAsked();
    if (r.ok) {
      setDraft((d) => (d ? { ...d, push_enabled: true } : d));
      save();
    } else {
      setPushFail(r.reason);
    }
  }

  function skipReminders() {
    markAsked();
    save();
  }

  async function discard() {
    if (!confirm("Discard this message?")) return;
    const asTask = isTask || askReminder;
    setDiscarding(true);
    const ok = await post({ action: "discard" });
    setDiscarding(false);
    if (ok) afterAction(asTask ? "discarded_task" : "discarded_info");
  }

  function startReminder() {
    setTasks([
      {
        title: draft?.message.summary || source.slice(0, 80),
        due_date: null,
        due_time: null,
        check: null,
        evening: draft?.settings.evening_before ?? true,
        morning: true,
        hour: null,
        custom: [],
      },
    ]);
    setAskReminder(true);
  }

  function addCustom(i: number) {
    const [date, time] = customValue.split("T");
    if (!date || !time) return;
    const t = tasks[i];
    const problem = customReminderProblem({ date, time: time.slice(0, 5), tz, due_date: t.due_date, due_time: t.due_time });
    if (problem === "past") {
      setCustomError("That time has already passed. Pick a later time.");
      return;
    }
    if (problem === "after_due") {
      setCustomError("Pick a time before the task is due.");
      return;
    }
    if (!t.custom.some((c) => c.date === date && c.time === time.slice(0, 5))) {
      update(i, { custom: [...t.custom, { date, time: time.slice(0, 5) }] });
    }
    setCustomError(null);
    setCustomValue("");
    setCustomOpen(null);
  }

  const today = draft?.today ?? "";
  const tz = draft?.tz ?? "Asia/Kolkata";

  /** Reminders that make sense for a task: not in the past, none after the due time, same-day at least 1 hour before. */
  function optionsFor(t: EditTask) {
    return reminderOptions({ due_date: t.due_date, due_time: t.due_time, tz, settings: draft?.settings });
  }

  /** "1 hour before" is on by default when the same-day reminder cannot be offered. */
  function hourOn(t: EditTask, o: ReturnType<typeof optionsFor>): boolean {
    return !!o.hour && (t.hour ?? !o.morning);
  }

  if (error && !draft) {
    return (
      <>
        <div className="banner error">{error}</div>
        <Link href="/" className="btn">Back to tasks</Link>
      </>
    );
  }
  if (!draft) return <p className="muted">Opening your message…</p>;

  return (
    <>
      <div className="topbar">
        <h1 style={{ fontSize: "1.3rem" }}>{"Don't Forget"}</h1>
        <button className="iconbtn" aria-label="Discard" title="Discard" disabled={busy} onClick={discard}>✕</button>
      </div>

      {!isTask && !askReminder && (
        <div className="card soft stack">
          <div>
            <b>This doesn&apos;t look like a task.</b>
            <p className="muted">It has no action or due date, so it looks like info only. Discard it, or add it as a task anyway?</p>
          </div>
          <div className="stack">
            <button className="primary block" disabled={busy} onClick={startReminder}>Add it as a task</button>
            <button className="text danger block" disabled={busy} onClick={discard}>{discarding ? "Discarding…" : "Discard"}</button>
          </div>
        </div>
      )}

      <div className="voice-card">
        <div className="voice-head">
          {draft.message.source === "audio" && (
            <span className="wave" aria-hidden="true">
              {[8, 14, 20, 12, 18, 9, 15, 7, 12].map((h, i) => (
                <i key={i} style={{ height: h }} />
              ))}
            </span>
          )}
          <span>{draft.message.source === "audio" ? "Voice note · transcript" : "Forwarded message"}</span>
        </div>
        {source && <p className="quote" style={{ margin: "8px 0 0" }}>{`“${source}”`}</p>}
        {draft.message.summary && <p style={{ margin: "8px 0 0", fontWeight: 600 }}>{draft.message.summary}</p>}
      </div>

      {(isTask || askReminder) &&
        tasks.map((t, i) => {
          const choice = t.check;
          const o = optionsFor(t);
          const hourChecked = hourOn(t, o);
          const noneAvailable = !!t.due_date && !o.evening && !o.morning && !o.hour;

          return (
            <div key={i} className="card stack">
              <label className="field">
                <span>Task</span>
                <input type="text" className="title-input" value={t.title} onChange={(e) => update(i, { title: e.target.value })} />
              </label>

              {choice && !t.due_date && (
                <div className="banner">
                  <b>Check the date</b>
                  {choice.message}
                  <div className="chips" style={{ marginTop: 10 }}>
                    {choice.options.map((o) => (
                      <button key={o.date} className="chip" onClick={() => update(i, { due_date: o.date })}>{o.label}</button>
                    ))}
                  </div>
                </div>
              )}

              <div className="due-card">
                <div className="due-row">
                  <div style={{ flex: 1 }}>
                    <div className="eyebrow">
                      Due date{!t.due_date && <span className="req"> · required</span>}
                    </div>
                    {t.due_date ? (
                      <>
                        <div className="due-big">{formatDateLabel(t.due_date)}</div>
                        <div className="due-sub">{relativeDayLabel(t.due_date, today)}</div>
                      </>
                    ) : (
                      <DateField
                        value=""
                        min={today}
                        placeholder="Select a date"
                        onChange={(v) => update(i, { due_date: v || null })}
                      />
                    )}
                  </div>
                  {t.due_date && (
                    <button type="button" className="chip" onClick={() => setEditingDue(editingDue === i ? null : i)}>
                      {editingDue === i ? "Done" : "Edit"}
                    </button>
                  )}
                </div>
                {t.due_date && editingDue === i && (
                  <div style={{ marginTop: 10 }}>
                    <DateField
                      value={t.due_date}
                      min={today}
                      placeholder="Select a date"
                      onChange={(v) => update(i, { due_date: v || null })}
                    />
                  </div>
                )}

                <div className="due-row" style={{ marginTop: 14 }}>
                  <div>
                    <div className="eyebrow">Time (optional)</div>
                    <div className="due-sub">{t.due_time ? fmtTime(t.due_time) : "Not set"}</div>
                  </div>
                  <button type="button" className="chip" onClick={() => setEditingTime(editingTime === i ? null : i)}>
                    {editingTime === i ? "Done" : t.due_time ? "Edit" : "Set time"}
                  </button>
                </div>
                {editingTime === i && (
                  <div className="row" style={{ marginTop: 10 }}>
                    <input type="time" value={t.due_time ?? ""} onChange={(e) => update(i, { due_time: e.target.value || null })} />
                    {t.due_time && (
                      <button type="button" className="text" onClick={() => update(i, { due_time: null })}>Clear</button>
                    )}
                  </div>
                )}
              </div>

              <div>
                <div className="eyebrow" style={{ marginBottom: 8 }}>Remind me (optional)</div>
                <div className="rems">
                  {!t.due_date && <p className="muted small" style={{ margin: 0 }}>Pick a due date to see reminder options.</p>}
                  {o.evening && (
                    <RemRow
                      on={t.evening}
                      title="A day before"
                      sub={`${formatDateLabel(o.evening.date)}, ${fmtTime(o.evening.time)}`}
                      onToggle={() => update(i, { evening: !t.evening })}
                    />
                  )}
                  {o.morning && (
                    <RemRow
                      on={t.morning}
                      title="Same day"
                      sub={`${formatDateLabel(o.morning.date)}, ${fmtTime(o.morning.time)}`}
                      onToggle={() => update(i, { morning: !t.morning })}
                    />
                  )}
                  {o.hour && (
                    <RemRow
                      on={hourChecked}
                      title="1 hour before"
                      sub={`${formatDateLabel(o.hour.date)}, ${fmtTime(o.hour.time)}`}
                      onToggle={() => update(i, { hour: !hourChecked })}
                    />
                  )}
                  {t.custom.map((c, ci) => (
                    <RemRow
                      key={`${c.date}-${c.time}`}
                      on
                      title="Custom reminder"
                      sub={`${formatDateLabel(c.date)}, ${fmtTime(c.time)}`}
                      onToggle={() => update(i, { custom: t.custom.filter((_, idx) => idx !== ci) })}
                      removable
                    />
                  ))}
                  {noneAvailable && t.custom.length === 0 && (
                    <p className="muted small" style={{ margin: 0 }}>
                      No automatic reminder fits before this time. You can add a custom time below.
                    </p>
                  )}
                </div>
                {o.morningTooLate && (
                  <p className="muted small" style={{ margin: "8px 0 0" }}>
                    A same-day reminder is skipped because it would be less than an hour before the due time.
                  </p>
                )}

                {customOpen === i ? (
                  <div className="row" style={{ marginTop: 10 }}>
                    <input type="datetime-local" value={customValue} onChange={(e) => { setCustomValue(e.target.value); setCustomError(null); }} />
                    <button className="primary" disabled={!customValue} onClick={() => addCustom(i)}>Add</button>
                  </div>
                ) : (
                  <button className="text add-custom" onClick={() => { setCustomOpen(i); setCustomValue(""); setCustomError(null); }}>
                    + Add a custom date and time
                  </button>
                )}
                {customError && customOpen === i && (
                  <p className="small" style={{ color: "var(--danger)", margin: "6px 0 0" }}>{customError}</p>
                )}
              </div>

              {tasks.length > 1 && (
                <button className="text danger" onClick={() => setTasks((l) => l.filter((_, idx) => idx !== i))}>Remove this task</button>
              )}
            </div>
          );
        })}

      {error && <div className="banner error">{error}</div>}

      {(isTask || askReminder) && missingDate && (
        <p className="muted small" style={{ textAlign: "center" }}>Add a due date to save. Reminders are optional.</p>
      )}

      {(isTask || askReminder) && (
        <div className="bottombar">
          <div className="inner">
            <button
              className="primary"
              style={{ flex: 1 }}
              disabled={busy || missingDate || tasks.every((t) => !t.title.trim())}
              onClick={onSave}
            >
              {busy ? (discarding ? "Discarding…" : "Saving…") : tasks.length === 1 ? "Save as task" : `Save ${tasks.length} tasks`}
            </button>
          </div>
        </div>
      )}

      {showPushAsk && (
        <div className="sheet-backdrop" onClick={() => !pushBusy && setShowPushAsk(false)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-icon">🔔</div>
            <h2 style={{ fontSize: "1.25rem" }}>Get reminded on time</h2>
            <p className="muted">
              Allow notifications so {"Don't Forget"} can nudge you before this task is due, even when the app is closed.
            </p>
            {pushFail && <p className="small" style={{ color: "var(--danger)" }}>{pushFail}</p>}
            <div className="stack" style={{ marginTop: 14 }}>
              {pushFail ? (
                <button className="primary block" disabled={busy} onClick={save}>Save task anyway</button>
              ) : (
                <button className="primary block" disabled={pushBusy || busy} onClick={allowReminders}>
                  {pushBusy ? "Turning on…" : "Turn on reminders"}
                </button>
              )}
              {!pushFail && (
                <button className="text block" disabled={pushBusy || busy} onClick={skipReminders}>Not now</button>
              )}
            </div>
          </div>
        </div>
      )}

      {feedback && (
        <FeedbackSheet
          kind={feedback}
          excerpt={source}
          onDone={() => router.push("/")}
        />
      )}
    </>
  );
}

function RemRow(props: {
  on: boolean;
  title: string;
  sub: string;
  onToggle: () => void;
  disabled?: boolean;
  removable?: boolean;
}) {
  return (
    <button
      type="button"
      className={`rem ${props.on ? "on" : ""} ${props.disabled ? "off" : ""}`}
      disabled={props.disabled}
      onClick={props.onToggle}
      aria-pressed={props.on}
    >
      <span className="rem-check">{props.removable ? "✕" : props.on ? "✓" : ""}</span>
      <span className="rem-text">
        <span className="rem-title">{props.title}</span>
        <span className="rem-sub">{props.sub}</span>
      </span>
    </button>
  );
}
