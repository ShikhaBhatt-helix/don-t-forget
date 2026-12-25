// Tells the app owner when someone sends feedback, so it is seen the same day.
// Every channel is optional and switched on by environment variables; a failure never reaches the person
// who sent the feedback.
import { db } from "./db.ts";
import { sendToDevice } from "./push.ts";
import { formatFeedbackAlert, type FeedbackInfo } from "./feedback.ts";
import { makeTwilioTransport } from "./twilio.ts";

function digits(v: string | undefined): string {
  return (v ?? "").replace(/\D/g, "");
}

/** Devices to push to: OWNER_DEVICE_ID, plus the device linked to OWNER_PHONE on WhatsApp. */
async function ownerDeviceIds(phone: string): Promise<string[]> {
  const ids = new Set<string>();
  const fixed = process.env.OWNER_DEVICE_ID?.trim();
  if (fixed) ids.add(fixed);
  if (phone) {
    const { data } = await db().from("devices").select("id").eq("wa_id", phone);
    for (const d of data ?? []) ids.add(d.id as string);
  }
  return [...ids];
}

/**
 * Sends the alert on every channel that is set up:
 *  1. Push notification to the owner's installed app (works today, free).
 *  2. SMS to OWNER_PHONE, when TWILIO_SMS_FROM is set (a Twilio phone number that can send SMS).
 *  3. WhatsApp to OWNER_PHONE, when OWNER_ALERT_WHATSAPP=1 (the Twilio sandbox may refuse this).
 */
export async function alertOwnerOfFeedback(f: FeedbackInfo, fromDeviceId?: string): Promise<void> {
  const phone = digits(process.env.OWNER_PHONE);
  const body = formatFeedbackAlert(f);

  const tasks: Promise<unknown>[] = [];

  tasks.push(
    (async () => {
      const ids = await ownerDeviceIds(phone);
      if (ids.length === 0) console.error("owner alert: no owner device found. Set OWNER_PHONE (linked on WhatsApp) or OWNER_DEVICE_ID");
      for (const id of ids) {
        // Sent even when the owner is the one testing, so the setup can be checked.
        await sendToDevice(id, { title: "New feedback", body: body.slice(0, 160), url: "/" });
        console.log("owner alert: push sent to", id, id === fromDeviceId ? "(own test)" : "");
      }
    })()
  );

  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  const smsFrom = process.env.TWILIO_SMS_FROM?.trim();
  if (phone && sid && token && smsFrom) {
    tasks.push(
      (async () => {
        const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({ From: smsFrom, To: `+${phone}`, Body: body.slice(0, 600) }),
        });
        if (!res.ok) console.error("owner SMS failed", res.status, (await res.text().catch(() => "")).slice(0, 200));
      })()
    );
  }

  if (phone && process.env.OWNER_ALERT_WHATSAPP === "1") {
    tasks.push(makeTwilioTransport().sendText(phone, body));
  }

  const results = await Promise.allSettled(tasks);
  for (const r of results) if (r.status === "rejected") console.error("owner alert failed", r.reason);
}
