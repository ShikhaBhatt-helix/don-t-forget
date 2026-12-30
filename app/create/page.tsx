"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";
import { canRecord, MAX_RECORD_SECONDS, startRecording, type Recording } from "@/lib/recorder";

type Mode = "idle" | "recording" | "working";
type Via = "text" | "voice" | "upload";
type Failure = { message: string; canPlain: boolean };
type ProcessReply = { draft_id?: string; limit?: boolean; error?: string; code?: "busy" | "timeout" | "other" };

/** How long we wait for the AI before offering a retry or a plain reminder. */
const AI_WAIT_MS = 20000;
/** After this long, tell the person we are still working. */
const SLOW_HINT_MS = 8000;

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
  const [failure, setFailure] = useState<Failure | null>(null);
  const [slow, setSlow] = useState(false);
  const [via, setVia] = useState<Via>("text");
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<Recording | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startedRef = useRef(0);
  // The last thing we tried to read, so "Try again" sends the same message or voice note.
  const lastRef = useRef<{ text: string; file: File | null; via: Via } | null>(null);

  useEffect(() => {
    setMicOk(canRecord());
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      recRef.current?.cancel();
    };
  }, []);

  function tz(): string {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  async function submit(file?: File | null, from: Via = "text") {
    setError(null);
    setFailure(null);
    if (!file && !text.trim()) {
      setError("Type or paste a message, or record a voice note first.");
      return;
    }
    lastRef.current = { text: text.trim(), file: file ?? null, via: file ? from : "text" };
    await run();
  }

  /** Sends the last message to the AI, giving up after 20 seconds. */
  async function run() {
    const last = lastRef.current;
    if (!last) return;
    setError(null);
    setFailure(null);
    setVia(last.via);
    setMode("working");
    setSlow(false);

    const form = new FormData();
    if (last.text) form.set("text", last.text);
    if (last.file) form.set("audio", last.file);
    form.set("tz", tz());

    const canPlain = !last.file && !!last.text;
    const ctrl = new AbortController();
    const giveUp = setTimeout(() => ctrl.abort(), AI_WAIT_MS);
    const slowHint = setTimeout(() => setSlow(true), SLOW_HINT_MS);
    let res: { ok: boolean; status: number; data: ProcessReply | null };
    try {
      res = await api<ProcessReply>("/api/process", { method: "POST", body: form, signal: ctrl.signal });
    } catch {
      setMode("idle");
      setFailure({
        message: ctrl.signal.aborted ? "This is taking longer than usual." : "Could not reach the server. Check your connection.",
        canPlain,
      });
      return;
    } finally {
      clearTimeout(giveUp);
      clearTimeout(slowHint);
      setSlow(false);
    }

    if (res.ok && res.data?.draft_id) {
      router.push(`/draft/${res.data.draft_id}`);
      return;
    }
    setMode("idle");
    if (res.data?.limit) {
      router.push("/limit");
      return;
    }
    // Busy or too slow: a retry usually works, and the person can still keep their own words.
    if (res.data?.code === "busy" || res.data?.code === "timeout") {
      setFailure({ message: res.data.error ?? "The AI service is busy right now.", canPlain });
      return;
    }
    setError(res.data?.error ?? "Something went wrong. Please try again.");
  }

  /** Keeps the person's own words as the task (no AI) and opens the review screen to pick a date. */
  async function savePlain() {
    const last = lastRef.current;
    if (!last?.text) return;
    setError(null);
    setMode("working");
    const form = new FormData();
    form.set("text", last.text);
    form.set("plain", "1");
    form.set("tz", tz());
    const res = await api<ProcessReply>("/api/process", { method: "POST", body: form }).catch(() => null);
    if (res?.ok && res.data?.draft_id) {
      router.push(`/draft/${res.data.draft_id}`);
      return;
    }
    setMode("idle");
    setError(res?.data?.error ?? "Could not save your reminder. Please try again.");
  }

  async function startVoice() {
    setError(null);
    setFailure(null);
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
    await submit(file, "voice");
  }

  function cancelVoice() {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    recRef.current?.cancel();
    recRef.current = null;
    setMode("idle");
  }

  const busy = mode === "working";
  // While one option is being read, the other two are greyed out.
  const dim = (section: Via): CSSProperties => (busy && via !== section ? { opacity: 0.45 } : {});

  return (
    <>
      <div className="topbar">
        <div>
          <h1>Create</h1>
        </div>
      </div>

      <div className="card stack">
        {mode !== "recording" && (
          <div className="stack" style={dim("text")}>
            <h2 style={{ margin: 0 }}>1. Make a task</h2>
            <label className="field">
              <span>Message</span>
              <textarea
                value={text}
                disabled={busy}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type or paste a message in English or Hindi. For example: Pay the electricity bill tomorrow at 5 pm"
              />
            </label>
            <button className="primary block" disabled={busy} onClick={() => submit(null)}>
              {busy && via === "text" ? <span className="spinner" /> : null} {busy && via === "text" ? "Reading…" : "Make a task"}
            </button>
            {busy && slow && (
              <p className="muted small" style={{ textAlign: "center", margin: 0 }} role="status">
                Still reading. This can take up to 20 seconds.
              </p>
            )}
          </div>
        )}

        {micOk && (
          <div className="rec" style={dim("voice")}>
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
              <>
                <h2 style={{ margin: "0 0 8px" }}>2. Record a voice note</h2>
                <button className="block" disabled={busy} onClick={startVoice}>
                  🎤 {busy && via === "voice" ? "Reading…" : "Record a voice note"}
                </button>
              </>
            )}
          </div>
        )}

        {mode !== "recording" && (
          <div className="stack" style={dim("upload")}>
            <h2 style={{ margin: 0 }}>{micOk ? "3. " : "2. "}Upload a voice note</h2>
            <button className="block upload-btn" disabled={busy} onClick={() => fileRef.current?.click()}>
              <span aria-hidden="true">⬆</span> {busy && via === "upload" ? "Reading…" : "Upload a voice note"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="audio/*,.opus,.ogg,.m4a,.mp3,.aac,.wav"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) submit(f, "upload");
              }}
            />
          </div>
        )}

        {failure && mode !== "recording" && (
          <div className="banner error" role="alert">
            <b>{failure.message}</b>
            <div className="stack" style={{ marginTop: 10 }}>
              <button className="primary block" disabled={busy} onClick={run}>
                Try again
              </button>
              {failure.canPlain && (
                <button className="block" disabled={busy} onClick={savePlain}>
                  Save as plain reminder
                </button>
              )}
            </div>
            {failure.canPlain && (
              <p className="small" style={{ margin: "8px 0 0" }}>
                A plain reminder keeps your words as they are. You pick the date next.
              </p>
            )}
          </div>
        )}
        {error && <p className="small" style={{ color: "var(--danger)" }}>{error}</p>}
      </div>

      <p className="muted small" style={{ textAlign: "center" }}>
        On Android you can install the app. Then you can share a text message directly to the app by clicking Share → Forward → selecting {"Don't Forget"}.
      </p>
    </>
  );
}
