"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client";

export default function CreatePage() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function submit(file?: File | null) {
    setError(null);
    if (!file && !text.trim()) {
      setError("Paste a message or choose a voice note first.");
      return;
    }
    setBusy(true);
    const form = new FormData();
    if (text.trim()) form.set("text", text.trim());
    if (file) form.set("audio", file);
    form.set("tz", Intl.DateTimeFormat().resolvedOptions().timeZone);
    const res = await api<{ draft_id?: string; limit?: boolean; error?: string }>("/api/process", { method: "POST", body: form });
    setBusy(false);
    if (res.ok && res.data.draft_id) router.push(`/draft/${res.data.draft_id}`);
    else if (res.data?.limit) router.push("/limit");
    else setError(res.data?.error ?? "Something went wrong. Please try again.");
  }

  return (
    <>
      <div className="topbar">
        <div>
          <div className="eyebrow">{"Don't Forget"}</div>
          <h1>Create</h1>
        </div>
      </div>

      <div className="card stack">
        <label className="field">
          <span>Paste a WhatsApp message</span>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Kal maid nahi aayegi, Sunday bhi chhutti" />
        </label>
        <button className="primary block" disabled={busy} onClick={() => submit(null)}>
          {busy ? <span className="spinner" /> : null} {busy ? "Reading…" : "Make a task"}
        </button>
        <p className="muted small" style={{ textAlign: "center" }}>or</p>
        <button className="block" disabled={busy} onClick={() => fileRef.current?.click()}>Upload a voice note</button>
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
        {error && <p className="small" style={{ color: "var(--danger)" }}>{error}</p>}
      </div>

      <p className="muted small" style={{ textAlign: "center" }}>
        On Android you can also share straight from WhatsApp: hold a message, tap Forward or Share, and choose {"Don't Forget"}.
      </p>
    </>
  );
}
