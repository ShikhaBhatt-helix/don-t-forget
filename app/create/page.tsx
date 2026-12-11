"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { canRecord, MAX_RECORD_SECONDS, startRecording, type Recording } from "@/lib/recorder";

type Mode = "idle" | "recording" | "working";

function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function CreatePage() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [mode, setMode] = useState<Mode>("idle");
  const [seconds, setSeconds] = useState(0);
  const [micOk, setMicOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<Recording | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedRef = useRef(0);

  useEffect(() => {
    setMicOk(canRecord());
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      recRef.current?.cancel();
    };
  }, []);

  async function submit(file?: File | null) {
    setError(null);
    if (!file && !text.trim()) {
      setError("Type or paste a message, or record a voice note first.");
      return;
    }
    setMode("working");
    const form = new FormData();
    if (text.trim()) form.set("text", text.trim());
    if (file) form.set("audio", file);
    form.set("tz", Intl.DateTimeFormat().resolvedOptions().timeZone);
    const res = await api<{ draft_id?: string; limit?: boolean; error?: string }>("/api/process", { method: "POST", body: form });
    if (res.ok && res.data.draft_id) {
      router.push(`/draft/${res.data.draft_id}`);
      return;
    }
    setMode("idle");
    if (res.data?.limit) router.push("/limit");
    else setError(res.data?.error ?? "Something went wrong. Please try again.");
  }

  async function startVoice() {
    setError(null);
    try {
      recRef.current = await startRecording();
    } catch {
      setError("Could not use the microphone. Allow microphone access in your browser settings and try again.");
      return;
    }
    startedRef.current = Date.now();
    setSeconds(0);
    setMode("recording");
    timerRef.current = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startedRef.current) / 1000);
      setSeconds(elapsed);
      if (elapsed >= MAX_RECORD_SECONDS) finishVoice();
    }, 500);
  }

  async function finishVoice() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) return;
    const file = await rec.stop();
    if (file.size < 4000) {
      setMode("idle");
      setError("That recording was too short. Hold on a little longer and try again.");
      return;
    }
    await submit(file);
  }

  function cancelVoice() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    recRef.current?.cancel();
    recRef.current = null;
    setMode("idle");
  }

  const busy = mode === "working";

  return (
    <>
      <div className="topbar">
        <div>
          <div className="eyebrow">{"Don't Forget"}</div>
          <h1>Create</h1>
        </div>
      </div>

      <div className="card stack">
        {micOk && (
          <div className="rec">
            {mode === "recording" ? (
              <>
                <div className="rec-live" role="status" aria-live="polite">
                  <span className="rec-dot" aria-hidden="true" />
                  <span className="mono">Recording {clock(seconds)}</span>
                  <span className="muted small">max {clock(MAX_RECORD_SECONDS)}</span>
                </div>
                <div className="row">
                  <button className="primary" style={{ flex: 1 }} onClick={finishVoice}>Done, make a task</button>
                  <button className="text" onClick={cancelVoice}>Cancel</button>
                </div>
              </>
            ) : (
              <button className="primary block" disabled={busy} onClick={startVoice}>
                🎤 {busy ? "Reading…" : "Record a voice note"}
              </button>
            )}
            <p className="muted small" style={{ textAlign: "center", margin: "8px 0 0" }}>
              Speak in English, Hindi or Hinglish. Mention the date and time if you have them.
            </p>
          </div>
        )}

        {mode !== "recording" && (
          <>
            {micOk && <p className="muted small" style={{ textAlign: "center" }}>or type or paste a message</p>}
            <label className="field">
              <span>Message</span>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="For example: Pay the electricity bill tomorrow at 5 pm"
              />
            </label>
            <button className={micOk ? "block" : "primary block"} disabled={busy} onClick={() => submit(null)}>
              {busy ? <span className="spinner" /> : null} {busy ? "Reading…" : "Make a task"}
            </button>
            <button className="block upload-btn" disabled={busy} onClick={() => fileRef.current?.click()}>
              <span aria-hidden="true">⬆</span> Upload a saved voice note
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*,.opus,.ogg,.m4a,.mp3,.aac,.wav"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) submit(f);
              }}
            />
          </>
        )}
        {error && <p className="small" style={{ color: "var(--danger)" }}>{error}</p>}
      </div>

      <p className="muted small" style={{ textAlign: "center" }}>
        On Android you can also share a text or voice note straight from WhatsApp: hold a message, tap Forward or Share, and choose {"Don't Forget"}.
      </p>
    </>
  );
}
