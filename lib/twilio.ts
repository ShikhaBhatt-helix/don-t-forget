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

/**
 * Account ID and auth token for Twilio API calls. The account that sent the webhook (already
 * proven by its signature) wins over the environment setting, so a mismatched TWILIO_ACCOUNT_SID
 * cannot break replies or voice-note downloads.
 */
function creds(accountSid?: string): { sid: string; token: string } {
  const fromWebhook = accountSid && /^AC[0-9a-zA-Z]{32}$/.test(accountSid) ? accountSid : undefined;
  const sid = fromWebhook || process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  if (!sid || !token) throw new Error("TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN are not set");
  return { sid, token };
}

function basic(sid: string, token: string): string {
  return `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`;
}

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
      // The media address names the account that owns the file; use that account for the login.
      const urlSid = m.mediaUrl.match(/Accounts\/(AC[0-9a-zA-Z]{32})/)?.[1];
      const { sid, token } = creds(urlSid || accountSid);
      // Twilio answers with a redirect to a CDN address. Send the login to Twilio-owned hosts only,
      // and follow redirects by hand because fetch drops the login when the host changes.
      const isTwilioHost = (h: string) => h.endsWith("twilio.com") || h.endsWith("twiliocdn.com");
      const fetchMedia = async (withLogin: boolean) => {
        let url = new URL(m.mediaUrl as string);
        const headers = (u: URL): Record<string, string> =>
          withLogin && isTwilioHost(u.hostname) ? { Authorization: basic(sid, token) } : {};
        let res = await fetch(url, { headers: headers(url), redirect: "manual" });
        for (let hop = 0; hop < 4 && res.status >= 300 && res.status < 400; hop++) {
          const next = res.headers.get("location");
          if (!next) break;
          url = new URL(next, url);
          res = await fetch(url, { headers: headers(url), redirect: "manual" });
        }
        return { res, url };
      };

      // First try with the login. Media on some accounts is public, so if that is refused, try without.
      const first = await fetchMedia(true);
      let { res, url } = first;
      let firstNote = "";
      if (res.status === 401 || res.status === 403) {
        firstNote = `with login ${res.status} ${brief(await res.text().catch(() => ""))}`;
        ({ res, url } = await fetchMedia(false));
      }
      if (!res.ok) {
        const short = (s?: string) => (s ? `${s.slice(0, 4)}…${s.slice(-4)}` : "none");
        const second = `${firstNote ? "no login " : ""}${res.status} ${brief(await res.text().catch(() => ""))}`;
        throw new Error(
          `media download failed at ${url.hostname}; media account ${short(urlSid)}, used account ${short(sid)}, token length ${token.length}; ${firstNote ? `${firstNote}; ` : ""}${second}`
        );
      }
      const mimeType = m.mediaType || res.headers.get("content-type") || "audio/ogg";
      return { bytes: await res.arrayBuffer(), mimeType };
    },
  };
}

export const twilioTransport: WaTransport = makeTwilioTransport();
