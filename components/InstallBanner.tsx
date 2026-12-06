"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };

const KEY = "df_install_dismissed_at";
const WEEK = 7 * 24 * 60 * 60 * 1000;

/**
 * Registers the service worker on every page load (browsers only offer "Install" once one is
 * registered) and shows an install banner on the home and profile screens.
 * The browser's install event is captured by a tiny script in the layout (it can fire before React
 * is ready) and picked up here from window.__dfInstall.
 */
export default function InstallBanner() {
  const path = usePathname();
  const [evt, setEvt] = useState<InstallEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [manual, setManual] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (navigator as unknown as { standalone?: boolean }).standalone === true;
    let dismissedAt = 0;
    try {
      dismissedAt = Number(localStorage.getItem(KEY) || 0);
    } catch {
      /* ignore */
    }
    if (standalone || Date.now() - dismissedAt < WEEK) return;

    setHidden(false);
    setIos(/iphone|ipad|ipod/i.test(navigator.userAgent));

    const w = window as unknown as { __dfInstall?: InstallEvent };
    if (w.__dfInstall) setEvt(w.__dfInstall);
    const onReady = () => w.__dfInstall && setEvt(w.__dfInstall);
    const onInstalled = () => {
      setEvt(null);
      setHidden(true);
    };
    window.addEventListener("df-install-ready", onReady);
    window.addEventListener("appinstalled", onInstalled);

    // If the browser never offers a one-tap install, show manual steps instead.
    const timer = setTimeout(() => setManual(true), 2500);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("df-install-ready", onReady);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  function dismiss() {
    setHidden(true);
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
  }

  async function install() {
    if (!evt) return;
    await evt.prompt();
    const choice = await evt.userChoice.catch(() => null);
    setEvt(null);
    (window as unknown as { __dfInstall?: InstallEvent }).__dfInstall = undefined;
    if (choice?.outcome === "accepted") setHidden(true);
  }

  if (hidden || (path !== "/" && path !== "/profile")) return null;
  if (!evt && !ios && !manual) return null;

  return (
    <div className="card row between install-banner">
      <div>
        <b>Install Don&apos;t Forget</b>
        <p className="muted small" style={{ margin: "2px 0 0" }}>
          {evt
            ? "Add it to your device for quick access and reminders."
            : ios
              ? "Tap Share, then “Add to Home Screen”."
              : "Open your browser menu (⋮) and choose “Install app” or “Add to Home screen”."}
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
