"use client";

import { useRouter } from "next/navigation";
import InstallButton from "@/components/InstallButton";

// Page files may only export the page itself, so the key is a plain constant (also used in app/page.tsx).
const WELCOMED_KEY = "df_welcomed";

export default function WelcomePage() {
  const router = useRouter();

  function start() {
    try {
      localStorage.setItem(WELCOMED_KEY, "1");
    } catch {
      /* ignore */
    }
    router.replace("/");
  }

  return (
    <div className="welcome">
      <div>
        <div className="logo" aria-hidden="true">⏰</div>
        <h1>{"Don't Forget"}</h1>
        <p className="muted" style={{ fontSize: "1rem", marginTop: 8 }}>
          Forward the WhatsApp text and voice notes in English, Hindi, or Hinglish and turn them into clear tasks with
          deadlines and reminders.
        </p>

        <div className="card" style={{ marginTop: 22 }}>
          <div className="feature">
            <span className="dot" aria-hidden="true">↗</span>
            <span>
              <b>Forward in two taps</b>
              <span className="muted">Share any text or voice note directly from WhatsApp.</span>
            </span>
          </div>
          <div className="feature">
            <span className="dot" aria-hidden="true">✦</span>
            <span>
              <b>Summarize &amp; extract tasks</b>
              <span className="muted">Groceries, bills, or school notices get deadlines automatically.</span>
            </span>
          </div>
          <div className="feature">
            <span className="dot" aria-hidden="true">🔔</span>
            <span>
              <b>Remind on your schedule</b>
              <span className="muted">Choose when to be nudged, before the due date or on the day.</span>
            </span>
          </div>
        </div>
      </div>

      <div style={{ textAlign: "center" }}>
        <button className="primary block" style={{ padding: "14px 18px", fontSize: "1.05rem" }} onClick={start}>
          Try now
        </button>
                <div style={{ marginTop: 10 }}>
          <InstallButton className="block" />
        </div>
        <p className="muted small" style={{ marginTop: 12 }}>10 free messages. No sign-up needed.</p>
      </div>
    </div>
  );
}
