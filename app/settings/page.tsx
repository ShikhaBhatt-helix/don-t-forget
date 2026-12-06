"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, enablePush, sendJson } from "@/lib/client";

type Settings = { morning_time: string; evening_before: boolean; evening_time: string };

export default function SettingsPage() {
  const [s, setS] = useState<Settings | null>(null);
  const [tz, setTz] = useState("");
  const [saved, setSaved] = useState(false);
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  useEffect(() => {
    api<{ settings: Settings; tz: string }>("/api/settings").then((r) => {
      if (r.ok) {
        setS(r.data.settings);
        setTz(r.data.tz);
      }
    });
  }, []);

  async function save(next: Settings) {
    setS(next);
    setSaved(false);
    const r = await api("/api/settings", sendJson("PATCH", next));
    setSaved(r.ok);
  }

  async function turnOn() {
    setPushMsg(null);
    setPushBusy(true);
    const r = await enablePush();
    setPushBusy(false);
    setPushMsg(r.ok ? "Reminders are on. A test notification is on its way." : r.reason);
  }

  if (!s) return <p className="muted">Loading…</p>;

  return (
    <>
      <div className="topbar">
        <div className="row">
          <Link href="/" className="iconbtn" aria-label="Back">←</Link>
          <h1 style={{ fontSize: "1.3rem" }}>Settings</h1>
        </div>
      </div>

      <div className="card stack">
        <h2>Default reminders</h2>
        <label className="field">
          <span>Morning of the due day</span>
          <input type="time" value={s.morning_time} onChange={(e) => e.target.value && save({ ...s, morning_time: e.target.value })} />
        </label>
        <div className="chips">
          <button className={`chip ${s.evening_before ? "on" : ""}`} onClick={() => save({ ...s, evening_before: !s.evening_before })}>
            Evening before: {s.evening_before ? "on" : "off"}
          </button>
        </div>
        {s.evening_before && (
          <label className="field">
            <span>Evening time</span>
            <input type="time" value={s.evening_time} onChange={(e) => e.target.value && save({ ...s, evening_time: e.target.value })} />
          </label>
        )}
        {saved && <p className="muted small">Saved.</p>}
      </div>

      <div className="card stack">
        <h2>Notifications</h2>
        <p className="muted">Reminders arrive as notifications, even when the app is closed.</p>
        <button className="primary" onClick={turnOn} disabled={pushBusy}>
          {pushBusy ? "Turning on…" : "Turn on reminders"}
        </button>
        {pushMsg && <p className="small">{pushMsg}</p>}
      </div>

      <p className="muted small" style={{ textAlign: "center" }}>Time zone: {tz}</p>
    </>
  );
}
