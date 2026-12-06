"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, enablePush, fmtInstant, fmtTime, isOverdue, registerServiceWorker, sendJson } from "@/lib/client";
import { formatDateLabel } from "@/lib/time";

type Task = {
  id: string;
  title: string;
  due_date: string | null;
  due_time: string | null;
  done: boolean;
  subtasks: { text: string; done: boolean }[] | null;
  date_check: string | null;
  next_reminder: string | null;
};
type Note = { id: string; summary: string | null; original_text: string | null; transcript: string | null; source: string };
type Overview = {
  today: string;
  tz: string;
  free: { allowed: boolean; used: number; limit: number; days_left: number };
  push_enabled: boolean;
  tasks: Task[];
  notes: Note[];
  pending: { id: string; summary: string | null }[];
};

const TABS = ["Today", "Upcoming", "Notes", "Done"] as const;
type Tab = (typeof TABS)[number];

// Same key as in app/welcome/page.tsx.
const WELCOMED_KEY = "df_welcomed";

function byTime(a: Task, b: Task) {
  return (a.due_time ?? "99:99").localeCompare(b.due_time ?? "99:99");
}

function groupByDate(list: Task[]): [string, Task[]][] {
  const map = new Map<string, Task[]>();
  for (const t of list) {
    const k = t.due_date as string;
    map.set(k, [...(map.get(k) ?? []), t]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([d, ts]): [string, Task[]] => [d, ts.sort(byTime)]);
}

function Home() {
  const router = useRouter();
  const params = useSearchParams();
  const [data, setData] = useState<Overview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => TABS.find((x) => x.toLowerCase() === params.get("tab")) ?? "Today");
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const urlError = params.get("error");

  const load = useCallback(async () => {
    const res = await api<Overview & { error?: string }>("/api/tasks");
    if (res.ok) {
      setData(res.data);
      setLoadError(null);
      // First-time visitors with nothing yet see the welcome screen once.
      try {
        const welcomed = localStorage.getItem(WELCOMED_KEY) === "1";
        if (!welcomed && res.data.tasks.length === 0 && res.data.notes.length === 0) router.replace("/welcome");
      } catch {
        /* ignore */
      }
    } else {
      setLoadError(res.data?.error ?? "Could not load your tasks.");
    }
  }, [router]);

  useEffect(() => {
    registerServiceWorker();
    load();
    // Remember the phone's time zone so dates and reminders use local time.
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    api("/api/settings", sendJson("PATCH", { tz }));
  }, [load]);

  async function toggleDone(t: Task) {
    setData((d) => (d ? { ...d, tasks: d.tasks.map((x) => (x.id === t.id ? { ...x, done: !t.done } : x)) } : d));
    await api(`/api/tasks/${t.id}`, sendJson("PATCH", { done: !t.done }));
    load();
  }

  async function turnOnReminders() {
    setPushMsg(null);
    setPushBusy(true);
    const r = await enablePush();
    setPushBusy(false);
    if (r.ok) {
      setData((d) => (d ? { ...d, push_enabled: true } : d));
      load();
    } else setPushMsg(r.reason);
  }

  const groups = useMemo(() => {
    if (!data) return null;
    const open = data.tasks.filter((t) => !t.done);
    const check = open.filter((t) => !t.due_date && t.date_check);
    const dated = open.filter((t) => t.due_date);
    const overdue = dated.filter((t) => (t.due_date as string) < data.today).sort(byTime);
    const today = dated.filter((t) => t.due_date === data.today).sort(byTime);
    const upcoming = dated.filter((t) => (t.due_date as string) > data.today);
    const noDate = open.filter((t) => !t.due_date && !t.date_check);
    const done = data.tasks.filter((t) => t.done);
    return { open, check, overdue, today, upcoming: groupByDate(upcoming), noDate, done };
  }, [data]);

  function row(t: Task) {
    const items = (t.subtasks ?? []).map((s) => s.text).join(", ");
    const late = !!data && !t.done && isOverdue(t.due_date, data.today);
    const needsCheck = !t.due_date && !!t.date_check;
    return (
      <div key={t.id} className={`task ${t.done ? "done" : ""}`}>
        <button className={`check ${t.done ? "on" : ""}`} aria-label={t.done ? "Mark not done" : "Mark done"} onClick={() => toggleDone(t)}>
          {t.done ? "✓" : ""}
        </button>
        <Link href={`/task/${t.id}`} className="body">
          <div className="row-top">
            <div className="title">{t.title}</div>
            {needsCheck ? (
              <span className="badge-check">Check date</span>
            ) : t.due_time ? (
              <span className="time mono">{fmtTime(t.due_time)}</span>
            ) : null}
          </div>
          <div className="sub-line">
            {needsCheck && t.date_check}
            {late && t.due_date && <span className="overdue">{formatDateLabel(t.due_date)} · overdue</span>}
            {!needsCheck && !late && !t.due_date && "No date"}
            {items && !needsCheck && `${late ? " · " : ""}${items}`}
            {data && t.next_reminder && !t.done && !needsCheck ? ` · 🔔 ${fmtInstant(t.next_reminder, data.tz)}` : ""}
          </div>
        </Link>
      </div>
    );
  }

  const nothingYet = data && data.tasks.length === 0 && data.notes.length === 0;

  return (
    <>
      <div className="home-head">
        <div>
          <h1>{"Don't Forget"}</h1>
          <div className="eyebrow">
            {data ? `${formatDateLabel(data.today)} · ${groups?.open.length ?? 0} active` : " "}
          </div>
        </div>
        {data && (
          <Link href="/profile" className="free-chip mono" aria-label="Free messages left">
            {Math.max(0, data.free.limit - data.free.used)}/{data.free.limit} free
          </Link>
        )}
      </div>

      {urlError && <div className="banner error">{urlError}</div>}
      {loadError && <div className="banner error">{loadError}</div>}

      {data && data.pending.length > 0 && (
        <Link href={`/draft/${data.pending[0].id}`} className="banner" style={{ display: "block" }}>
          <b>A message is waiting for you</b>
          {data.pending[0].summary || "Tap to review it."}
        </Link>
      )}

      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? "active" : ""}`} onClick={() => setTab(t)}>
            {t}
          </button>
        ))}
      </div>

      {!data && !loadError && <p className="muted">Loading…</p>}

      {data && groups && nothingYet && (
        <div className="empty">
          <div className="empty-icon">✓</div>
          <h2>Forward a message to get started</h2>
          <p>
            In WhatsApp, press and hold a message, tap Forward or Share, and choose <b>{"Don't Forget"}</b>.
          </p>
          <p>On iPhone or desktop, tap <b>Create</b> and paste it instead.</p>
          <p className="small" style={{ marginTop: 14 }}>No sign-up needed. Your first {data.free.limit} messages are free.</p>
        </div>
      )}

      {data && groups && !nothingYet && tab === "Today" && (
        <>
          {groups.check.length > 0 && <div className="section-title">Needs date check</div>}
          {groups.check.map(row)}
          {groups.overdue.length > 0 && <div className="section-title">Overdue</div>}
          {groups.overdue.map(row)}
          {groups.today.length > 0 && <div className="section-title">Today · {formatDateLabel(data.today)}</div>}
          {groups.today.map(row)}
          {groups.check.length + groups.overdue.length + groups.today.length === 0 && (
            <div className="empty"><p>Nothing due today.</p></div>
          )}
        </>
      )}

      {data && groups && !nothingYet && tab === "Upcoming" && (
        <>
          {groups.upcoming.length === 0 && groups.noDate.length === 0 && <div className="empty"><p>Nothing coming up.</p></div>}
          {groups.upcoming.map(([date, list]) => (
            <div key={date}>
              <div className="section-title">Scheduled · {formatDateLabel(date)}</div>
              {list.map(row)}
            </div>
          ))}
          {groups.noDate.length > 0 && <div className="section-title">No date</div>}
          {groups.noDate.map(row)}
        </>
      )}

      {data && tab === "Notes" && (
        <>
          {data.notes.length === 0 && <div className="empty"><p>Messages you keep as notes show up here.</p></div>}
          {data.notes.map((n) => (
            <div key={n.id} className="card">
              <b>{n.summary || "Note"}</b>
              <p className="quote">{n.transcript || n.original_text}</p>
              <button
                className="text danger"
                onClick={async () => {
                  await api(`/api/messages/${n.id}`, { method: "DELETE" });
                  load();
                }}
              >
                Delete
              </button>
            </div>
          ))}
        </>
      )}

      {data && groups && tab === "Done" && (
        <>
          {groups.done.length === 0 && <div className="empty"><p>Completed tasks show up here.</p></div>}
          {groups.done.map(row)}
        </>
      )}

      {data && !nothingYet && !data.push_enabled && (
        <p className="muted small" style={{ textAlign: "center", marginTop: 20 }}>
          🔕 Reminders are off.{" "}
          <button className="text link" onClick={turnOnReminders} disabled={pushBusy}>
            {pushBusy ? "Turning on…" : "Turn on"}
          </button>
        </p>
      )}
      {pushMsg && <p className="small" style={{ color: "var(--danger)", textAlign: "center" }}>{pushMsg}</p>}
    </>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<p className="muted">Loading…</p>}>
      <Home />
    </Suspense>
  );
}
