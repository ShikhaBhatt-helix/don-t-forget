"use client";

import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, fmtInstant, sendJson } from "@/lib/client";
import { zonedToUtc } from "@/lib/time";

type Sub = { text: string; done: boolean };
type Detail = {
  task: {
    id: string;
    title: string;
    due_date: string | null;
    due_time: string | null;
    notes: string | null;
    done: boolean;
    subtasks: Sub[] | null;
    date_check: string | null;
  };
  reminders: { id: string; at: string; sent: boolean }[];
  message: {
    source: string;
    original_text: string | null;
    transcript: string | null;
    summary: string | null;
    created_at?: string;
  } | null;
  tz: string;
};

export default function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const [d, setD] = useState<Detail | null>(null);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [subs, setSubs] = useState<Sub[]>([]);
  const [newSub, setNewSub] = useState("");
  const [newReminder, setNewReminder] = useState("");
  const [addingReminder, setAddingReminder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await api<Detail & { error?: string }>(`/api/tasks/${id}`);
    if (!res.ok) {
      setError(res.data?.error ?? "Could not open this task.");
      return;
    }
    setD(res.data);
    setTitle(res.data.task.title);
    setDate(res.data.task.due_date ?? "");
    setTime(res.data.task.due_time ?? "");
    setSubs(res.data.task.subtasks ?? []);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  async function save() {
    setBusy(true);
    setError(null);
    const res = await api<{ error?: string }>(
      `/api/tasks/${id}`,
      sendJson("PATCH", { title, due_date: date || null, due_time: time || null, subtasks: subs })
    );
    setBusy(false);
    if (!res.ok) return setError(res.data?.error ?? "Could not save.");
    router.push("/");
  }

  async function toggleDone() {
    if (!d) return;
    await api(`/api/tasks/${id}`, sendJson("PATCH", { done: !d.task.done }));
    router.push("/");
  }

  async function discard() {
    if (!confirm("Discard this task?")) return;
    await api(`/api/tasks/${id}`, { method: "DELETE" });
    router.push("/");
  }

  async function addReminder() {
    if (!d || !newReminder) return;
    const [day, hm] = newReminder.split("T");
    const at = zonedToUtc(day, hm.slice(0, 5), d.tz).toISOString();
    const res = await api<{ error?: string }>(`/api/tasks/${id}/reminders`, sendJson("POST", { at }));
    if (!res.ok) return setError(res.data?.error ?? "Could not add that reminder.");
    setNewReminder("");
    setAddingReminder(false);
    setError(null);
    load();
  }

  async function removeReminder(rid: string) {
    await api(`/api/tasks/${id}/reminders`, sendJson("DELETE", { reminder_id: rid }));
    load();
  }

  function addSub() {
    const v = newSub.trim();
    if (!v || subs.length >= 15) return;
    setSubs([...subs, { text: v.slice(0, 80), done: false }]);
    setNewSub("");
  }

  if (error && !d) {
    return (
      <>
        <div className="banner error">{error}</div>
        <Link href="/" className="btn">Back to tasks</Link>
      </>
    );
  }
  if (!d) return <p className="muted">Loading…</p>;

  const upcoming = d.reminders.filter((r) => !r.sent);
  const source = d.message?.transcript || d.message?.original_text;

  return (
    <>
      <div className="topbar">
        <div className="row">
          <Link href="/" className="iconbtn" aria-label="Back">←</Link>
          <h1 style={{ fontSize: "1.3rem" }}>Task &amp; reminders</h1>
        </div>
        <button className="text" onClick={toggleDone}>{d.task.done ? "Mark not done" : "Mark done"}</button>
      </div>

      {d.task.date_check && !date && <div className="banner"><b>Needs date check</b>{d.task.date_check}</div>}

      <div className="card stack">
        <label className="field">
          <span>Task title</span>
          <input type="text" className="title-input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>

        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Sub-items</div>
          <div className="subs">
            {subs.map((s, i) => (
              <div key={i} className={`sub ${s.done ? "done" : ""}`}>
                <button
                  type="button"
                  className={`check ${s.done ? "on" : ""}`}
                  aria-label={s.done ? "Mark not done" : "Mark done"}
                  onClick={() => setSubs(subs.map((x, j) => (j === i ? { ...x, done: !x.done } : x)))}
                >
                  {s.done ? "✓" : ""}
                </button>
                <input type="text" value={s.text} onChange={(e) => setSubs(subs.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))} />
                <button type="button" className="text" aria-label="Remove item" onClick={() => setSubs(subs.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
          </div>
          <div className="row" style={{ marginTop: subs.length ? 8 : 0 }}>
            <input
              type="text"
              value={newSub}
              placeholder="+ Add a sub-item"
              onChange={(e) => setNewSub(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addSub();
                }
              }}
            />
            {newSub.trim() && <button type="button" onClick={addSub}>Add</button>}
          </div>
        </div>
      </div>

      <div className="card stack">
        <div className="grid2">
          <label className="field">
            <span>Due date</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="field">
            <span>Due time</span>
            <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </label>
        </div>

        <div>
          <div className="row between" style={{ marginBottom: 8 }}>
            <span className="eyebrow">Scheduled reminders</span>
            <span className="mono small" style={{ color: "var(--brand)" }}>{upcoming.length} active</span>
          </div>
          {upcoming.length === 0 && <p className="muted small">No reminders scheduled.</p>}
          <div className="chips">
            {upcoming.map((r) => (
              <span key={r.id} className="chip on">
                {fmtInstant(r.at, d.tz)}{" "}
                <button className="text" style={{ padding: "0 0 0 6px", color: "inherit" }} aria-label="Remove reminder" onClick={() => removeReminder(r.id)}>✕</button>
              </span>
            ))}
            {!addingReminder && (
              <button className="chip" onClick={() => setAddingReminder(true)}>🔔 Add reminder</button>
            )}
          </div>
          {addingReminder && (
            <div className="row" style={{ marginTop: 10 }}>
              <input type="datetime-local" value={newReminder} onChange={(e) => setNewReminder(e.target.value)} />
              <button className="primary" onClick={addReminder} disabled={!newReminder}>Add</button>
            </div>
          )}
        </div>
        <p className="muted small">Changing the date or time resets your reminders to the defaults.</p>
      </div>

      {source && (
        <div className="card">
          <div className="row between">
            <b>Source message</b>
            {d.message?.created_at && <span className="mono small muted">{fmtInstant(d.message.created_at, d.tz)}</span>}
          </div>
          <p className="quote">{`“${source}”`}</p>
          <p className="muted small">{d.message?.source === "audio" ? "Voice note, transcript" : "Text message"}</p>
        </div>
      )}

      {error && <div className="banner error">{error}</div>}

      <div className="bottombar">
        <div className="inner">
          <button className="primary" style={{ flex: 2 }} disabled={busy || !title.trim()} onClick={save}>
            {busy ? "Saving…" : "Save changes"}
          </button>
          <button className="text danger" onClick={discard}>Discard</button>
        </div>
      </div>
    </>
  );
}
