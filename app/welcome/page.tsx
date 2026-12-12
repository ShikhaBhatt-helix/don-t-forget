"use client";

import { useRouter } from "next/navigation";
import InstallButton from "@/components/InstallButton";
import LinkWhatsApp from "@/components/LinkWhatsApp";
import { passGate } from "@/lib/gate";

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
    passGate();
    router.replace("/");
  }

  return (
    <div className="welcome">
      <div>
        <div className="logo" aria-hidden="true">⏰</div>
        <h1>{"Don't Forget"}</h1>
        <p className="muted" style={{ fontSize: "1rem", marginTop: 8 }}>
          Turn messages and voice notes in English, हिन्दी or Hinglish into tasks with due dates and reminders.
        </p>

        <div className="card" style={{ marginTop: 22 }}>
          <div className="feature">
            <span className="dot" aria-hidden="true">✎</span>
            <span>
              <b>Type, paste or speak</b>
              <span className="muted">On any phone or computer, type or paste a message, or record a voice note in the app.</span>
            </span>
          </div>
          <div className="feature">
            <span className="dot" aria-hidden="true">↗</span>
            <span>
              <b>Forward from WhatsApp</b>
              <span className="muted">Link WhatsApp once, then forward any text message to our number. Voice notes: record them in the app. Works on iPhone and Android. On Android you can also share straight from WhatsApp into the app.</span>
            </span>
          </div>
          <div className="feature">
            <span className="dot" aria-hidden="true">🔔</span>
            <span>
              <b>Reminders on your schedule</b>
              <span className="muted">Pick when to be nudged. On iPhone, add the app to your Home Screen first (iOS 16.4 or later).</span>
            </span>
          </div>
        </div>
      </div>

      <div style={{ textAlign: "center" }}>
        <button className="primary block" style={{ padding: "14px 18px", fontSize: "1.05rem" }} onClick={start}>
          Try now
        </button>
        <div style={{ marginTop: 10 }}>
          <LinkWhatsApp className="block" onLinked={start} />
        </div>
        <div style={{ marginTop: 10 }}>
          <InstallButton className="block" />
        </div>
        <p className="muted small" style={{ marginTop: 12 }}>No sign-up needed.</p>
      </div>
    </div>
  );
}
