"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, enablePush } from "@/lib/client";

type Status = { available: boolean; linked: boolean; masked: string | null; number: string | null };
type LinkInfo = { code: string; expiresAt: string; number: string; linkUrl: string; joinUrl: string | null };
type PushState = "idle" | "busy" | "on" | "error";

const CACHE_KEY = "df_wa_status";

function readCache(): Status | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as Status) : null;
  } catch {
    return null;
  }
}

function writeCache(s: Status) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

const betaPill = (
  <span
    style={{
      marginLeft: 8,
      padding: "2px 8px",
      borderRadius: 999,
      fontSize: "0.7rem",
      fontWeight: 600,
      verticalAlign: "middle",
      border: "1px solid var(--brand)",
      color: "var(--brand)",
    }}
  >
    Beta
  </span>
);

// Button + sheet that links this browser to a WhatsApp number. Renders nothing when linking is
// not set up on the server or the device is already linked. The sheet also asks to turn on
// notifications, because that is how the app says "message added" after something is forwarded.
export default function LinkWhatsApp({
  label = "Link WhatsApp",
  className = "",
  onLinked,
}: {
  label?: string;
  className?: string;
  onLinked?: () => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [info, setInfo] = useState<LinkInfo | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linked, setLinked] = useState(false);
  const [push, setPush] = useState<PushState>("idle");
  const [pushMsg, setPushMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    // Show the last known state straight away, then refresh it, so the button does not pop in late.
    const cached = readCache();
    if (cached) setStatus(cached);
    api<Status>("/api/wa/status").then((r) => {
      if (r.ok) {
        setStatus(r.data);
        writeCache(r.data);
      }
    });
  }, []);

  const stop = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

  async function turnOnNotifications() {
    setPush("busy");
    setPushMsg(null);
    const r = await enablePush();
    if (r.ok) setPush("on");
    else {
      setPush("error");
      setPushMsg(r.reason);
    }
  }

  async function begin() {
    setError(null);
    setBusy(true);
    const r = await api<LinkInfo & { error?: string }>("/api/wa/link", { method: "POST" });
    setBusy(false);
    if (!r.ok) {
      setError(r.data?.error ?? "Could not start linking.");
      setOpen(true);
      return;
    }
    setInfo(r.data);
    setLinked(false);
    setOpen(true);

    // If notifications were already allowed, make sure this device is subscribed without asking again.
    setPush("idle");
    setPushMsg(null);
    try {
      if (typeof Notification !== "undefined" && Notification.permission === "granted") {
        enablePush().then((p) => setPush(p.ok ? "on" : "idle"));
      }
    } catch {
      /* ignore */
    }

    stop();
    timer.current = setInterval(async () => {
      const s = await api<Status>("/api/wa/status");
      if (s.ok && s.data.linked) {
        stop();
        setStatus(s.data);
        writeCache(s.data);
        setLinked(true);
      }
    }, 3000);
  }

  function close() {
    stop();
    setOpen(false);
    if (linked) onLinked?.();
  }

  if (!status || !status.available) return null;
  if (status.linked && !open) return null;

  return (
    <>
      <button className={className} onClick={begin} disabled={busy}>
        {busy ? "Please wait…" : label}
        {!busy && betaPill}
      </button>

      {open && (
        <div className="sheet-backdrop" onClick={close}>
          <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            {linked ? (
              <>
                <div className="sheet-icon" aria-hidden="true">✅</div>
                <h2>WhatsApp linked</h2>
                <p className="muted">
                  Forward a text message to {status.number ?? "our number"} on WhatsApp. You will get a notification here when it is added.
                </p>
                {push !== "on" && (
                  <p className="muted small" style={{ marginTop: 8 }}>
                    Notifications are off, so open the app to see what you forwarded.
                  </p>
                )}
                <button className="primary block" style={{ marginTop: 16 }} onClick={close}>
                  Done
                </button>
              </>
            ) : error || !info ? (
              <>
                <h2>Could not link</h2>
                <p className="muted">{error ?? "Something went wrong."}</p>
                <button className="block" style={{ marginTop: 16 }} onClick={close}>
                  Close
                </button>
              </>
            ) : (
              <>
                <div className="sheet-icon" aria-hidden="true">💬</div>
                <h2>Link WhatsApp{betaPill}</h2>
                <p className="muted">
                  Beta: forward text messages here. For voice notes, record them in the app. Works on iPhone and Android.
                </p>

                <div className="step">
                  <b>Turn on notifications</b>
                  <p className="muted small" style={{ margin: "0 0 8px" }}>
                    We tell you here when a forwarded message is added.
                  </p>
                  {push === "on" ? (
                    <p className="small" style={{ color: "var(--brand)" }}>✓ Notifications are on</p>
                  ) : (
                    <button className="block" onClick={turnOnNotifications} disabled={push === "busy"}>
                      {push === "busy" ? "Please wait…" : "Turn on notifications"}
                    </button>
                  )}
                  {pushMsg && <p className="small" style={{ color: "var(--danger)", marginTop: 6 }}>{pushMsg}</p>}
                </div>

                {info.joinUrl && (
                  <div className="step">
                    <b>Join (first time only)</b>
                    <a className="btn block" href={info.joinUrl} target="_blank" rel="noopener noreferrer">
                      Open WhatsApp and send the join message
                    </a>
                  </div>
                )}

                <div className="step">
                  <b>Send your code</b>
                  <div className="code-box">Link {info.code}</div>
                  <a className="btn primary block" href={info.linkUrl} target="_blank" rel="noopener noreferrer">
                    Open WhatsApp
                  </a>
                  <p className="muted small" style={{ marginTop: 8 }}>
                    Or send “Link {info.code}” to {info.number} yourself. The code works for 30 minutes.
                  </p>
                </div>

                <div className="wa-wait muted small">
                  <span className="spinner" aria-hidden="true" /> Waiting for your message…
                </div>
                <button className="text block" onClick={close}>
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
