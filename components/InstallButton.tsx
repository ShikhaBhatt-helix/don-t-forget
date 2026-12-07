"use client";

import { useEffect, useState } from "react";

type InstallEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};
type Win = Window & { __dfInstall?: InstallEvent };

/**
 * Shows an "Install app" button only when the browser says the app is installable
 * (Chrome and Edge). If it never appears, the browser does not consider the site installable.
 * app/layout.tsx captures the browser event early, so it is not missed before this mounts.
 */
export default function InstallButton({ className = "chip" }: { className?: string }) {
  const [evt, setEvt] = useState<InstallEvent | null>(null);

  useEffect(() => {
    const w = window as Win;
    if (w.__dfInstall) setEvt(w.__dfInstall);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      w.__dfInstall = e as InstallEvent;
      setEvt(e as InstallEvent);
    };
    const onInstalled = () => {
      w.__dfInstall = undefined;
      setEvt(null);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!evt) return null;
  const ev = evt;

  async function install() {
    try {
      await ev.prompt();
      await ev.userChoice;
    } catch {
      /* ignore */
    }
    (window as Win).__dfInstall = undefined;
    setEvt(null);
  }

  return (
    <button type="button" className={className} onClick={install}>
      Install app
    </button>
  );
}
