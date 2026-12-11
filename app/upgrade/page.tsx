"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, sendJson } from "@/lib/client";

type Free = { allowed: boolean; used: number; limit: number };

export default function UpgradePage() {
  const [free, setFree] = useState<Free | null>(null);
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ free: Free }>("/api/tasks").then((r) => {
      if (r.ok) setFree(r.data.free);
    });
  }, []);

  async function join() {
    setError(null);
    const r = await api<{ error?: string }>("/api/waitlist", sendJson("POST", { email }));
    if (r.ok) setDone(true);
    else setError(r.data?.error ?? "Could not save your email.");
  }

  return (
    <>
      <div className="topbar">
        <div className="row">
          <Link href="/" className="iconbtn" aria-label="Back">←</Link>
          <h1 style={{ fontSize: "1.3rem" }}>Upgrade</h1>
        </div>
      </div>

      {free && free.limit > 0 && (
        <div className="card">
          <div className="eyebrow">Your free messages</div>
          <div className="due-big">
            {Math.max(0, free.limit - free.used)} <span className="due-sub">of {free.limit} left</span>
          </div>
          <div className="meter">
            <div className="meter-fill" style={{ width: `${Math.min(100, (free.used / free.limit) * 100)}%` }} />
          </div>
          <p className="muted small">Your saved tasks and reminders always keep working.</p>
        </div>
      )}

      <div className="card soft stack">
        <h2 style={{ fontSize: "1.2rem", margin: 0 }}>Paid plans are coming soon</h2>
        <p>
          {"We're"} still building payments. Leave your email and {"we'll"} tell you the moment plans open, so you can keep
          turning WhatsApp messages into tasks.
        </p>
        {done ? (
          <p><b>Thanks! We will email you when plans open.</b></p>
        ) : (
          <>
            <label className="field">
              <span>Your email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
            </label>
            <button className="primary" onClick={join} disabled={!email.trim()}>Notify me</button>
            {error && <p className="small" style={{ color: "var(--danger)" }}>{error}</p>}
          </>
        )}
      </div>

      <Link href="/" className="btn block" style={{ width: "100%" }}>Back to my tasks</Link>
    </>
  );
}
