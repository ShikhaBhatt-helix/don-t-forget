// Twilio WhatsApp adapter: webhook signature check, inbound parsing, sending and voice-note download.
// Pure helpers plus fetch calls; no database access, so it is unit-tested.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { WaInbound, WaTransport } from "./whatsapp.ts";

/** Twilio signs the exact webhook URL plus every form field (sorted by name) with HMAC-SHA1. */
export function twilioSignature(url: string, params: Record<string, string>, authToken: string): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  return createHmac("sha1", authToken).update(data).digest("base64");
}

export function verifyTwilioSignature(
  url: string,
  params: Record<string, string>,
  header: string | null,
  authToken: string
): boolean {
  if (!header || !authToken) return false;
  const expected = Buffer.from(twilioSignature(url, params, authToken));
  const got = Buffer.from(header);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

/** Turns Twilio's form fields into the same shape used for Meta messages. */
export function parseTwilioForm(params: Record<string, string>): WaInbound | null {
  const id = params.MessageSid || params.SmsMessageSid || "";
  const from = (params.From || "").replace(/^whatsapp:/, "").replace(/\D/g, "");
  if (!id || !from) return null;

  const numMedia = Number.parseInt(params.NumMedia || "0", 10) || 0;
  if (numMedia > 0) {
    const mediaType = params.MediaContentType0 || "";
    const kind = mediaType.split("/")[0] || "media";
    const item: WaInbound = { id, from, type: kind === "audio" ? "audio" : kind };
    if (kind === "audio" && params.MediaUrl0) {
      item.mediaUrl = params.MediaUrl0;
      item.mediaType = mediaType;
    }
    return item;
  }
  return { id, from, type: "text", text: params.Body ?? "" };
}

const SID_RE = /^AC[0-9a-zA-Z]{32}$/;

/**
 * Account ID and auth token for Twilio API calls. The account that sent the webhook (already
 * proven by its signature) wins over the environment setting, so a mismatched TWILIO_ACCOUNT_SID
 * cannot break replies.
 */
function creds(accountSid?: string): { sid: string; token: string } {
  const fromWebhook = accountSid && SID_RE.test(accountSid) ? accountSid : undefined;
  const sid = fromWebhook || process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  if (!sid || !token) throw new Error("TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN are not set");
  return { sid, token };
}

function basic(sid: string, token: string): string {
  return `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`;
}

const short = (s?: string) => (s ? `${s.slice(0, 4)}…${s.slice(-4)}` : "none");

/** Short, readable piece of a Twilio error body (code and message), for logs. */
function brief(body: string): string {
  const code = body.match(/<Code>(\d+)<\/Code>/)?.[1] ?? body.match(/"code":\s*(\d+)/)?.[1];
  const msg = body.match(/<Message>([^<]*)<\/Message>/)?.[1] ?? body.match(/"message":\s*"([^"]*)"/)?.[1];
  return code || msg ? `${code ?? "?"} ${msg ?? ""}`.trim() : body.replace(/\s+/g, " ").slice(0, 120);
}

/** A transport that signs API calls with the account that received the message (falls back to the env setting). */
export function makeTwilioTransport(accountSid?: string): WaTransport {
  return {
    async sendText(to, body) {
      const { sid, token } = creds(accountSid);
      const from = process.env.TWILIO_WHATSAPP_FROM?.trim();
      if (!from) throw new Error("TWILIO_WHATSAPP_FROM is not set");
      // Some Twilio senders reject a plain Body (error 21654, "ContentSid Required"). When a text
      // content template with one variable ({{1}}) is configured, send the message through it.
      const contentSid = process.env.TWILIO_CONTENT_SID?.trim();
      const text = body.slice(0, 1500);
      const params = new URLSearchParams({
        From: from.startsWith("whatsapp:") ? from : `whatsapp:${from}`,
        To: `whatsapp:+${to}`,
      });
      if (contentSid) {
        params.set("ContentSid", contentSid);
        params.set("ContentVariables", JSON.stringify({ "1": text }));
      } else {
        params.set("Body", text);
      }
      const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: "POST",
        headers: { Authorization: basic(sid, token), "Content-Type": "application/x-www-form-urlencoded" },
        body: params,
      });
      if (!res.ok) console.error("Twilio send failed", res.status, (await res.text().catch(() => "")).slice(0, 300));
    },

    // Twilio has no read receipts for WhatsApp.
    async markRead() {},

    async downloadAudio(m) {
      if (!m.mediaUrl) throw new Error("no media url");
      const mediaUrl = m.mediaUrl;
      const urlSid = mediaUrl.match(/Accounts\/(AC[0-9a-zA-Z]{32})/)?.[1];
      const token = process.env.TWILIO_AUTH_TOKEN?.trim();
      if (!token) throw new Error("TWILIO_AUTH_TOKEN is not set");

      // Accounts to try for the login: the media owner, the webhook sender, then the configured one.
      // A parent account's token can read a subaccount's media, so any of them may be the one that works.
      const logins = [urlSid, accountSid, process.env.TWILIO_ACCOUNT_SID?.trim()]
        .filter((s, i, all): s is string => !!s && SID_RE.test(s) && all.indexOf(s) === i)
        .map((sid) => ({ sid, token }));

      // Twilio answers with a redirect to a CDN address. Send the login to Twilio-owned hosts only,
      // and follow redirects by hand because fetch drops the login when the host changes.
      const isTwilioHost = (h: string) => h.endsWith("twilio.com") || h.endsWith("twiliocdn.com");
      const fetchMedia = async (login?: { sid: string; token: string }) => {
        let url = new URL(mediaUrl);
        const headers = (u: URL): Record<string, string> =>
          login && isTwilioHost(u.hostname) ? { Authorization: basic(login.sid, login.token) } : {};
        let res = await fetch(url, { headers: headers(url), redirect: "manual" });
        for (let hop = 0; hop < 4 && res.status >= 300 && res.status < 400; hop++) {
          const next = res.headers.get("location");
          if (!next) break;
          url = new URL(next, url);
          res = await fetch(url, { headers: headers(url), redirect: "manual" });
        }
        return { res, url };
      };

      const notes: string[] = [];
      let result: { res: Response; url: URL } | undefined;
      for (const login of logins) {
        const r = await fetchMedia(login);
        if (r.res.ok) {
          result = r;
          break;
        }
        notes.push(`login ${short(login.sid)} ${r.res.status} ${brief(await r.res.text().catch(() => ""))}`);
        // Only a refused login is worth retrying with another account.
        if (r.res.status !== 401 && r.res.status !== 403) break;
      }
      // Media on some accounts is public, so as a last try, ask without any login.
      if (!result) {
        const r = await fetchMedia();
        if (r.res.ok) result = r;
        else notes.push(`no login ${r.res.status} ${brief(await r.res.text().catch(() => ""))}`);
      }
      if (!result) {
        throw new Error(
          `media download failed; media account ${short(urlSid)}, token length ${token.length}; ${notes.join("; ")}`
        );
      }
      const mimeType = m.mediaType || result.res.headers.get("content-type") || "audio/ogg";
      return { bytes: await result.res.arrayBuffer(), mimeType };
    },
  };
}

export const twilioTransport: WaTransport = makeTwilioTransport();
