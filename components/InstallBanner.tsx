"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const KEY = "df_install_dismissed";

/**
 * Registers the service worker on every page load (browsers only offer "Install" once one is
 * registered) and shows an install banner on the home and profile screens.
 */
export default function InstallBanner() {
  const path = usePathname();
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    let dismissed = false;
    try {
      dismissed = localStorage.getItem(KEY) === "1";
    } catch {
      /* ignore */
    }
    if (standalone || dismissed) return;

    setHidden(false);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setEvt(e as InstallEvent);
    };
    const onInstalled = () => {
      setEvt(null);
      setHidden(true);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function dismiss() {
    setHidden(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* ignore */
    }
  }

  async function install() {
    if (!evt) return;
    await evt.prompt();
    const choice = await evt.userChoice.catch(() => null);
    setEvt(null);
    if (choice?.outcome === "accepted") setHidden(true);
  }

  if (hidden || (path !== "/" && path !== "/profile")) return null;
  if (!evt && !ios) return null;

  return (
    <div className="card row between install-banner">
      <div>
        <b>Install Don&apos;t Forget</b>
        <p className="muted small" style={{ margin: "2px 0 0" }}>
          {evt ? "Add it to your device for quick access and reminders." : "Tap Share, then “Add to Home Screen”."}
        </p>
      </div>
      <div className="row">
        {evt && (
          <button type="button" className="primary" onClick={install}>
            Install
          </button>
        )}
        <button type="button" className="text" aria-label="Dismiss" onClick={dismiss}>
          ✕
        </button>
      </div>
    </div>
  );
}
