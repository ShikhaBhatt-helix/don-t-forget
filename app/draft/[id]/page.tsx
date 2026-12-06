"use client";

import Link from "next/link";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, enablePush, fmtTime, sendJson } from "@/lib/client";
import { addDays, formatDateLabel, relativeDayLabel, zonedToUtc } from "@/lib/time";
import FeedbackSheet, { type FeedbackKind } from "@/components/FeedbackSheet";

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
  hour: boolean;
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
  const [askReminder, setAskReminder] = useState(false);
  const [editingDue, setEditingDue] = useState<number | null>(null);
  const [editingTime, setEditingTime] = useState<number | null>(null);
  const [customOpen, setCustomOpen] = useState<number | null>(null);
  const [customValue, setCustomValue] = useState("");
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
          hour: false,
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
        // Only send reminders the user can actually see as "on" (past ones are shown as disabled).
        const eveningOk = !!t.due_date && !passed(addDays(t.due_date, -1), draft?.settings.evening_time ?? "18:00");
        const morningOk = !!t.due_date && !passed(t.due_date, draft?.settings.morning_time ?? "09:00");
        const hourOk =
          !!t.due_date && !!t.due_time && zonedToUtc(t.due_date, t.due_time, tz).getTime() - 60 * 60 * 1000 > Date.now();
        return {
          title: t.title,
          due_date: t.due_date,
          due_time: t.due_time,
          subtasks: [],
          date_check: null,
          reminders: {
            evening_before: t.evening && eveningOk,
            morning: t.morning && morningOk,
            hour_before: t.hour && hourOk,
            custom: t.custom,
          },
        };
      }),
    });
    if (ok) setFeedback("saved");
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
    if (await post({ action: "discard" })) setFeedback(asTask ? "discarded_task" : "discarded_info");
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
  const tz = draft?.tz ?? "Asia/Kolkata";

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
            <button className="text danger block" disabled={busy} onClick={discard}>Discard</button>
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
                  <div>
                    <div className="eyebrow">
                      Due date{!t.due_date &&
