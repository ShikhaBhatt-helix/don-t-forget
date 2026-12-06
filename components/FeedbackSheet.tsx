"use client";

import { useState } from "react";
import { api, sendJson } from "@/lib/client";

export type FeedbackKind = "saved" | "discarded_task" | "discarded_info";

const COPY: Record<FeedbackKind, { icon: string; title: string; ask: string; tags: string[]; placeholder: string }> = {
  saved: {
    icon: "✅",
    title: "Saved. We'll remind you.",
    ask: "How well did we read your message?",
    tags: [],
    placeholder: "Anything we got wrong or could do better? (optional)",
  },
  discarded_task: {
    icon: "🗑️",
    title: "No problem, it's gone.",
    ask: "Help us get better. What was off?",
    tags: ["Not a task", "Wrong title", "Wrong date", "Changed my mind", "Other"],
    placeholder: "Tell us more (optional)",
  },
  discarded_info: {
    icon: "🗑️",
    title: "Discarded.",
    ask: "Was that the right call? Tell us what we got wrong.",
    tags: ["It was a task", "Not useful", "Spam or an ad", "Other"],
    placeholder: "Tell us more (optional)",
  },
};

export default function FeedbackSheet(props: { kind: FeedbackKind; excerpt?: string; onDone: () => void }) {
  const { kind, excerpt, onDone } = props;
  const copy = COPY[kind];
  const [rating, setRating] = useState<number | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  const canSend = rating !== null || tags.length > 0 || comment.trim().length > 0;

  async function send() {
    setBusy(true);
    // Feedback is best effort: never block the user if it fails.
    await api("/api/feedback", sendJson("POST", { kind, rating, tags, comment, excerpt: excerpt?.slice(0, 300) })).catch(() => null);
    setBusy(false);
    onDone();
  }

  return (
    <div className="sheet-backdrop">
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-icon">{copy.icon}</div>
        <h2 style={{ fontSize: "1.25rem" }}>{copy.title}</h2>
        <p className="muted">{copy.ask}</p>

        {kind === "saved" ? (
          <div style={{ margin: "12px 0" }}>
            <div className="chips" style={{ justifyContent: "center" }}>
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" className={`chip ${rating === n ? "on" : ""}`} onClick={() => setRating(n)} aria-pressed={rating === n}>
                  {n}
                </button>
              ))}
            </div>
            <div className="row between small muted" style={{ marginTop: 6 }}>
              <span>Missed it</span>
              <span>Spot on</span>
            </div>
          </div>
        ) : (
          <div className="chips" style={{ justifyContent: "center", margin: "12px 0" }}>
            {copy.tags.map((t) => (
              <button
                key={t}
                type="button"
                className={`chip ${tags.includes(t) ? "on" : ""}`}
                aria-pressed={tags.includes(t)}
                onClick={() => setTags((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]))}
              >
                {t}
              </button>
            ))}
          </div>
        )}

        <textarea rows={2} value={comment} maxLength={1000} placeholder={copy.placeholder} onChange={(e) => setComment(e.target.value)} />

        <div className="stack" style={{ marginTop: 14 }}>
          <button className="primary block" disabled={!canSend || busy} onClick={send}>
            {busy ? "Sending…" : "Send feedback"}
          </button>
          <button className="text block" disabled={busy} onClick={onDone}>
            Skip
          </button>
        </div>
      </div>
    </div>
  );
}
