import webpush from "web-push";
import { db } from "./db.ts";

let configured = false;

/** Accepts "mailto:x@y.com", "mail to:x@y.com", a bare email, or an https URL, and returns a valid VAPID subject. */
function vapidSubject(): string {
  const raw = (process.env.VAPID_SUBJECT || "").trim().replace(/\s+/g, "");
  if (!raw) return "https://dont-forget-task.vercel.app";
  if (/^https:\/\//i.test(raw)) return raw;
  const email = raw.replace(/^mail\s*to:?/i, "").replace(/^mailto:/i, "");
  return email.includes("@") ? `mailto:${email}` : "https://dont-forget-task.vercel.app";
}

function configure() {
  if (configured) return;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) throw new Error("VAPID keys are not set (run npm run gen-vapid)");
  webpush.setVapidDetails(vapidSubject(), pub, priv);
  configured = true;
}

export type PushPayload = { title: string; body: string; taskId?: string; url?: string };

/** Sends a push notification to every browser registered for a device. Returns how many were delivered. */
export async function sendToDevice(deviceId: string, payload: PushPayload): Promise<number> {
  configure();
  const supabase = db();
  const { data: subs, error } = await supabase
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("device_id", deviceId);
  if (error) throw error;

  let delivered = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify(payload),
        { TTL: 60 * 60 * 12 }
      );
      delivered++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) {
        await supabase.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
      } else {
        console.error("push failed", status, (e as Error).message);
      }
    }
  }
  return delivered;
}
