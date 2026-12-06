"use client";

import Link from "next/link";
import { use, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { api, enablePush, fmtTime, sendJson } from "@/lib/client";
import { addDays, formatDateLabel, relativeDayLabel, zonedToUtc } from "@/lib/time";

type ServerTask = {
  title: string;
  due_date: string | null;
  due_time: string | null;
  items?: string[];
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
  hour: boolean;
  custom: Custom[];
  subtasks: string[];
  noDate?: boolean;
  /** "Decide later": save without a date and list it under "Needs date check". */
  later?: boolean;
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
  const [askReminder, setAskReminder] = useState(false);
  const [editingDue, setEditingDue] = useState<number | null>(null);
  const [customOpen, setCustomOpen] = useState<number | null>(null);
  const [customValue, setCustomValue] = useState("");
  const [showPushAsk, setShowPushAsk] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushFail, setPushFail] = useState<string | null>(null);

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
          hour: false,
          custom: [],
          subtasks: t.items ?? [],
        }))
      );
    })();
  }, [id]);

  const source = draft?.message.transcript || draft?.message.original_text || "";
  const isTask = tasks.length > 0;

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
        // Only send reminders the user can actually see as "on" (past ones are shown as disabled).
        const eveningOk = !!t.due_date && !passed(addDays(t.due_date, -1), draft?.settings.evening_time ?? "18:00");
        const morningOk = !!t.due_date && !passed(t.due_date, draft?.settings.morning_time ?? "09:00");
        const hourOk =
          !!t.due_date && !!t.due_time && zonedToUtc(t.due_date, t.due_time, tz).getTime() - 60 * 60 * 1000 > Date.now();
        return {
          title: t.title,
          due_date: t.due_date,
          due_time: t.due_time,
          subtasks: t.subtasks.map((s) => ({ text: s, done: false })),
          date_check: t.later && !t.due_date ? t.check?.message ?? "Date to be confirmed. Tap to pick." : null,
          reminders: {
            evening_before: t.evening && eveningOk,
            morning: t.morning && morningOk,
            hour_before: t.hour && hourOk,
            custom: t.custom,
          },
        };
      }),
    });
    if (ok) router.push("/");
  }

  // Reminders permission is asked here, the first time someone saves a task.
  function onSave() {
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

  async function keepNote() {
    if (await post({ action: "note" })) router.push("/?tab=notes");
  }

  async function discard() {
    if (await post({ action: "discard" })) router.push("/");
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
        hour: false,
        custom: [],
        subtasks: [],
      },
    ]);
    setAskReminder(true);
  }

  function addCustom(i: number) {
    const [date, time] = customValue.split("T");
    if (!date || !time) return;
    const t = tasks[i];
    if (!t.custom.some((c) => c.date === date && c.time === time.slice(0, 5))) {
      update(i, { custom: [...t.custom, { date, time: time.slice(0, 5) }] });
    }
    setCustomValue("");
    setCustomOpen(null);
  }

  const today = draft?.today ?? "";
  const tomorrow = today ? addDays(today, 1) : "";
  const tz = draft?.tz ?? "Asia/Kolkata";
  const pendingChoice = useMemo(() => tasks.some((t) => t.check && t.due_date === null && !t.noDate && !t.later), [tasks]);

  /** True when a reminder at this local date and time is already in the past. */
  function passed(date: string, time: string): boolean {
    return zonedToUtc(date, time, tz).getTime() <= Date.now() + 30 * 1000;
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

  const eveningTime = draft.settings.evening_time;
  const morningTime = draft.settings.morning_time;

  return (
    <>
      <div className="topbar">
        <div className="row">
          <Link href="/" className="iconbtn" aria-label="Close">✕</Link>
          <h1 style={{ fontSize: "1.3rem" }}>{"Don't Forget"}</h1>
        </div>
      </div>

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

      {!isTask && !askReminder && (
        <div className="card soft stack">
          <div>
            <b>This looks like an update, not a task.</b>
            <p className="muted">Keep it as a note, add a reminder, or discard it.</p>
          </div>
          <div className="stack">
            <button className="primary block" disabled={busy} onClick={startReminder}>Add a reminder</button>
            <button className="block" disabled={busy} onClick={keepNote}>Keep as note</button>
            <button className="text danger block" disabled={busy} onClick={discard}>Discard</button>
          </div>
        </div>
      )}

      {(isTask || askReminder) &&
        tasks.map((t, i) => {
          const choice = t.check;
          const needsDate = !!choice && t.due_date === null && !t.noDate && !t.later;
          const eveningDate = t.due_date ? addDays(t.due_date, -1) : null;
          const hourBefore =
            t.due_date && t.due_time
              ? new Date(zonedToUtc(t.due_date, t.due_time, tz).getTime() - 60 * 60 * 1000)
              : null;
          const hourLabel = hourBefore
            ? new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(hourBefore)
            : "";

          return (
            <div key={i} className="card stack">
              <label className="field">
                <span>Task</span>
                <input type="text" className="title-input" value={t.title} onChange={(e) => update(i, { title: e.target.value })} />
              </label>

              <SubItems
                items={t.subtasks}
                onChange={(subtasks) => update(i, { subtasks })}
              />

              {choice && needsDate && (
                <div className="banner">
                  <b>Check the date</b>
                  {choice.message}
                  <div className="chips" style={{ marginTop: 10 }}>
                    {choice.options.map((o) => (
                      <button key={o.date} className="chip" onClick={() => update(i, { due_date: o.date })}>{o.label}</button>
                    ))}
                    <button className="chip" onClick={() => update(i, { later: true })}>Decide later</button>
                    <button className="chip" onClick={() => update(i, { noDate: true })}>No date</button>
                  </div>
                </div>
              )}

              {!needsDate && (
                <>
                  <div className="due-card">
                    <div className="eyebrow">Due</div>
                    {t.due_date ? (
                      <>
                        <div className="due-big">{formatDateLabel(t.due_date)}</div>
                        <div className="due-sub">
                          {relativeDayLabel(t.due_date, today)}
                          {t.due_time ? ` · ${fmtTime(t.due_time)}` : " · no time set"}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="due-big muted-big">No due date</div>
                        <div className="due-sub">Pick a date to get automatic reminders.</div>
                      </>
                    )}
                    <div className="chips" style={{ marginTop: 12 }}>
                      <button className={`chip ${t.due_date === today ? "on" : ""}`} onClick={() => update(i, { due_date: today })}>Today</button>
                      <button className={`chip ${t.due_date === tomorrow ? "on" : ""}`} onClick={() => update(i, { due_date: tomorrow })}>Tomorrow</button>
                      <button className="chip" onClick={() => setEditingDue(editingDue === i ? null : i)}>
                        {editingDue === i ? "Done" : "Change date or time"}
                      </button>
                    </div>
                    {editingDue === i && (
                      <div className="grid2" style={{ marginTop: 12 }}>
                        <label className="field">
                          <span>Date</span>
                          <input type="date" value={t.due_date ?? ""} onChange={(e) => update(i, { due_date: e.target.value || null })} />
                        </label>
                        <label className="field">
                          <span>Time (optional)</span>
                          <input type="time" value={t.due_time ?? ""} onChange={(e) => update(i, { due_time: e.target.value || null })} />
                        </label>
                      </div>
                    )}
                  </div>

                  <div>
                    <div className="eyebrow" style={{ marginBottom: 8 }}>Remind me</div>
                    <div className="rems">
                      {eveningDate ? (
                        <RemRow
                          on={t.evening && !passed(eveningDate, eveningTime)}
                          disabled={passed(eveningDate, eveningTime)}
                          title="A day before"
                          sub={`${formatDateLabel(eveningDate)}, ${fmtTime(eveningTime)}${passed(eveningDate, eveningTime) ? " · already passed" : ""}`}
                          onToggle={() => update(i, { evening: !t.evening })}
                        />
                      ) : (
                        <RemRow on={false} disabled title="A day before" sub={`${fmtTime(eveningTime)} · needs a due date`} onToggle={() => {}} />
                      )}
                      {t.due_date ? (
                        <RemRow
                          on={t.morning && !passed(t.due_date, morningTime)}
                          disabled={passed(t.due_date, morningTime)}
                          title="Same day"
                          sub={`${formatDateLabel(t.due_date)}, ${fmtTime(morningTime)}${passed(t.due_date, morningTime) ? " · already passed" : ""}`}
                          onToggle={() => update(i, { morning: !t.morning })}
                        />
                      ) : (
                        <RemRow on={false} disabled title="Same day" sub={`${fmtTime(morningTime)} · needs a due date`} onToggle={() => {}} />
                      )}
                      {t.due_date && t.due_time && hourBefore && (
                        <RemRow
                          on={t.hour && hourBefore.getTime() > Date.now()}
                          disabled={hourBefore.getTime() <= Date.now()}
                          title="1 hour before"
                          sub={`${formatDateLabel(t.due_date)}, ${fmtTime(hourLabel)}`}
                          onToggle={() => update(i, { hour: !t.hour })}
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
                    </div>

                    {customOpen === i ? (
                      <div className="row" style={{ marginTop: 10 }}>
                        <input type="datetime-local" value={customValue} onChange={(e) => setCustomValue(e.target.value)} />
                        <button className="primary" disabled={!customValue} onClick={() => addCustom(i)}>Add</button>
                      </div>
                    ) : (
                      <button className="text add-custom" onClick={() => { setCustomOpen(i); setCustomValue(""); }}>
                        + Add a custom date and time
                      </button>
                    )}
                  </div>
                </>
              )}

              {tasks.length > 1 && (
                <button className="text danger" onClick={() => setTasks((l) => l.filter((_, idx) => idx !== i))}>Remove this task</button>
              )}
            </div>
          );
        })}

      {error && <div className="banner error">{error}</div>}

      {(isTask || askReminder) && (
        <div className="bottombar">
          <div className="inner">
            <button className="text danger" disabled={busy} onClick={discard}>Discard</button>
            <button
              className="primary"
              style={{ flex: 2 }}
              disabled={busy || pendingChoice || tasks.every((t) => !t.title.trim())}
              onClick={onSave}
            >
              {busy ? "Saving…" : `Save ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} & set reminders`}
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
    </>
  );
}

/** Editable list of small items (for example "aata", "dal"). */
function SubItems(props: { items: string[]; onChange: (items: string[]) => void }) {
  const { items, onChange } = props;
  const [draftItem, setDraftItem] = useState("");
  function add() {
    const v = draftItem.trim();
    if (!v || items.length >= 15) return;
    onChange([...items, v.slice(0, 80)]);
    setDraftItem("");
  }
  return (
    <div>
      {items.length > 0 && <div className="eyebrow" style={{ marginBottom: 8 }}>Sub-items</div>}
      <div className="subs">
        {items.map((s, idx) => (
          <div key={idx} className="sub">
            <span className="check" aria-hidden="true" />
            <input type="text" value={s} onChange={(e) => onChange(items.map((x, j) => (j === idx ? e.target.value : x)))} />
            <button type="button" className="text" aria-label="Remove item" onClick={() => onChange(items.filter((_, j) => j !== idx))}>✕</button>
          </div>
        ))}
      </div>
      <div className="row" style={{ marginTop: items.length ? 8 : 0 }}>
        <input
          type="text"
          value={draftItem}
          placeholder="+ Add a sub-item"
          onChange={(e) => setDraftItem(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
        />
        {draftItem.trim() && <button type="button" onClick={add}>Add</button>}
      </div>
    </div>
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
