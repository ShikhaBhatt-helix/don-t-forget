"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/client";

type Status = { available: boolean; linked: boolean; masked: string | null; number: string | null };
type LinkInfo = { code: string; expiresAt: string; number: string; linkUrl: string; joinUrl: string | null };

// Button + sheet that links this browser to a WhatsApp number. Renders nothing when linking is
// not set up on the server or the device is already linked.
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
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    api<Status>("/api/wa/status").then((r) => {
      if (r.ok) setStatus(r.data);
    });
  }, []);

  const stop = useCallback(() => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => stop, [stop]);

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
    stop();
    timer.current = setInterval(async () => {
      const s = await api<Status>("/api/wa/status");
      if (s.ok && s.data.linked) {
        stop();
        setStatus(s.data);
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
      </button>

      {open && (
        <div className="sheet-backdrop" onClick={close}>
          <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            {linked ? (
              <>
                <div className="sheet-icon" aria-hidden="true">✅</div>
                <h2>WhatsApp linked</h2>
                <p className="muted">
                  Forward any text or voice note to {status.number ?? "our number"} on WhatsApp. It shows up here for you to review.
                </p>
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
                <h2>Link WhatsApp</h2>
                <p className="muted">Works on iPhone and Android. Open WhatsApp and send one message.</p>

                {info.joinUrl && (
                  <div className="step">
                    <b>Step 1: join (first time only)</b>
                    <a className="btn block" href={info.joinUrl} target="_blank" rel="noopener noreferrer">
                      Open WhatsApp and send the join message
                    </a>
                  </div>
                )}

                <div className="step">
                  <b>{info.joinUrl ? "Step 2: send your code" : "Send this code"}</b>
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
