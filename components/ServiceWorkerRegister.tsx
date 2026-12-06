"use client";

import { useEffect } from "react";

/**
 * Registers the service worker on every page load. Browsers only show their own install button
 * (in the address bar) once a service worker and the manifest are in place. Renders nothing.
 */
export default function ServiceWorkerRegister() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
