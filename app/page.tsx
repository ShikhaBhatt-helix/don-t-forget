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
type Overview = {
  today: string;
  tz: string;
  free: { allowed: boolean; used: number; limit: number; days_left: number };
  push_enabled: boolean;
  tasks: Task[];
  pending: { id: string; summary: string | null }[];
};

const TABS = ["Today", "Upcoming", "Done"] as const;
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
        if (!welcomed && res.data.tasks.length === 0) router.replace("/welcome");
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

  const nothingYet = data && data.tasks.length === 0;

  return (
    <>
      <div className="home-head">
