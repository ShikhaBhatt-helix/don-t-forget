// Small helpers used by the browser pages.
import { formatDateLabel, relativeDayLabel } from "./time.ts";

export async function api<T = any>(path: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(path, { credentials: "include", ...init });
  let data: any = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data };
}

export function sendJson(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

/** "09:00" -> "9:00 am" */
export function fmtTime(hhmm: string | null | undefined): string {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  const suffix = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

export function dueText(date: string | null, time: string | null, today: string): string {
  if (!date) return "No date";
  const day = relativeDayLabel(date, today);
  return time ? `${day}, ${fmtTime(time)}` : day;
}

export function isOverdue(date: string | null, today: string): boolean {
  return !!date && date < today;
}

export function fmtInstant(iso: string, tz: string): string {
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return `${formatDateLabel(day)}, ${fmtTime(time)}`;
}

export function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function isIos(): boolean {
  const ua = navigator.userAgent;
  // iPads running iPadOS 13+ report themselves as a Mac but have a touch screen.
  return /iphone|ipad|ipod/i.test(ua) || (/Macintosh/i.test(ua) && navigator.maxTouchPoints > 1);
}

/** iOS version as a number like 16.4, or null when not on iOS. */
export function iosVersion(): number | null {
  if (!isIos()) return null;
  const m = navigator.userAgent.match(/OS (\d+)[_.](\d+)/);
  return m ? Number(m[1]) + Number(m[2]) / 100 : null;
}

export function isStandalone(): boolean {
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

export async function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js");
  } catch {
    return null;
  }
}

export type PushResult = { ok: true } | { ok: false; reason: string };

/** Asks permission, subscribes this browser to push and tells the server. */
export async function enablePush(): Promise<PushResult> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
    const ios = iosVersion();
    if (ios !== null && ios < 16.04) {
      return { ok: false, reason: "Reminder notifications on iPhone need iOS 16.4 or later. Your tasks still work; update iOS to get reminders." };
    }
    if (isIos() && !isStandalone()) {
      return { ok: false, reason: "On iPhone, tap Share, then Add to Home Screen, and open the app from there to turn on reminders." };
    }
    return { ok: false, reason: "This browser does not support reminders." };
  }
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!key) return { ok: false, reason: "Reminders are not configured on the server yet." };

  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { ok: false, reason: "Notifications are blocked. Allow them in your browser settings and try again." };

  const reg = (await registerServiceWorker()) ?? (await navigator.serviceWorker.ready);
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) as BufferSource });
  }
  const res = await api("/api/push/subscribe", sendJson("POST", { ...sub.toJSON(), test: true }));
  return res.ok ? { ok: true } : { ok: false, reason: "Could not save your reminder setup. Please try again." };
}
