"use client";

import Link from "next/link";
import { useState } from "react";
import { api, sendJson } from "@/lib/client";

export default function LimitPage() {
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
        </div>
      </div>
      <div className="card soft stack">
        <h1 style={{ fontSize: "1.4rem" }}>You have used your free messages</h1>
        <p>Your saved tasks and reminders keep working. Paid plans are coming soon.</p>
        {done ? (
          <p><b>Thanks! We will email you when plans open.</b></p>
        ) : (
          <>
            <label className="field">
              <span>Email me when plans open</span>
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
