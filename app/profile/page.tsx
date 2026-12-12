"use client";

import { useCallback, useEffect, useState } from "react";
import LinkWhatsApp from "@/components/LinkWhatsApp";
import { api, sendJson } from "@/lib/client";

type Free = { allowed: boolean; used: number; limit: number };
type WaStatus = { available: boolean; linked: boolean; masked: string | null; number: string | null };

export default function ProfilePage() {
  const [free, setFree] = useState<Free | null>(null);
  const [wa, setWa] = useState<WaStatus | null>(null);
  const [asking, setAsking] = useState(false);
  const [email, setEmail] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadWa = useCallback(() => {
    api<WaStatus>("/api/wa/status").then((r) => {
      if (r.ok) setWa(r.data);
    });
  }, []);

  useEffect(() => {
    api<{ free: Free }>("/api/tasks").then((r) => {
      if (r.ok) setFree(r.data.free);
    });
    loadWa();
  }, [loadWa]);

  async function notify() {
    setError(null);
    setBusy(true);
    const r = await api<{ error?: string }>("/api/waitlist", sendJson("POST", { email }));
    setBusy(false);
    if (r.ok) setDone(true);
    else setError(r.data?.error ?? "Could not save your email.");
  }

  async function unlink() {
    if (!window.confirm("Unlink WhatsApp? Your saved tasks stay.")) return;
    const r = await api("/api/wa/unlink", { method: "POST" });
    if (r.ok) loadWa();
  }

  const left = free ? Math.max(0, free.limit - free.used) : 0;

  return (
    <>
      <div className="topbar">
        <div>
          <div className="eyebrow">{"Don't Forget"}</div>
          <h1>Profile</h1>
        </div>
      </div>

      <div className="card">
        <b>Guest</b>
        <p className="muted small">Your tasks are saved on this device. Sign-in is coming later.</p>
      </div>

      {wa?.available && (
        <div className="card">
          <b>WhatsApp</b>
          {wa.linked ? (
            <>
              <p className="muted small">
                Linked to {wa.masked}. Forward any text message to {wa.number} and it shows up here. For voice notes, record them in the app.
              </p>
              <button className="block" style={{ marginTop: 10 }} onClick={unlink}>
                Unlink WhatsApp
              </button>
            </>
          ) : (
            <>
              <p className="muted small">
                Link your WhatsApp to forward text messages to {wa.number}. For voice notes, record them in the app. Works on iPhone and Android.
              </p>
              <div style={{ marginTop: 10 }}>
                <LinkWhatsApp className="primary block" onLinked={loadWa} />
              </div>
            </>
          )}
        </div>
      )}

      {free && free.limit <= 0 && (
        <div className="card">
          <b>Messages added</b>
          <p className="muted small">There is no limit right now. Your saved tasks and reminders always keep working.</p>
        </div>
      )}

      {free && free.limit > 0 && (
        <div className="card">
          <div className="row between">
            <b>Free messages</b>
            <span className="mono small" style={{ color: "var(--brand)" }}>{left} of {free.limit} left</span>
          </div>
          <div className="meter">
            <div className="meter-fill" style={{ width: `${Math.min(100, (free.used / free.limit) * 100)}%` }} />
          </div>
          <p className="muted small">{free.used} {free.used === 1 ? "message" : "messages"} used. Your saved tasks and reminders always keep working.</p>

          {done ? (
            <div className="banner ok" style={{ marginBottom: 0 }}>
              <b>Thanks!</b>We will email you when paid plans open.
            </div>
          ) : asking ? (
            <div className="stack" style={{ marginTop: 12 }}>
              <label className="field">
                <span>Your email</span>
                <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
              </label>
              <button className="primary block" disabled={busy || !email.trim()} onClick={notify}>
                {busy ? "Saving…" : "Notify me"}
              </button>
              {error && <p className="small" style={{ color: "var(--danger)" }}>{error}</p>}
            </div>
          ) : (
            <button className="block" style={{ marginTop: 12 }} onClick={() => setAsking(true)}>
              I am interested in a paid plan
            </button>
          )}
        </div>
      )}
    </>
  );
}
