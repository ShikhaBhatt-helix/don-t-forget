import { after } from "next/server";
import { appUrl, handleWaMessage } from "@/lib/wa-flow";
import { makeTwilioTransport, parseTwilioForm, verifyTwilioSignature } from "@/lib/twilio";

export const runtime = "nodejs";
export const maxDuration = 60;

const EMPTY_TWIML = () => new Response("<Response/>", { status: 200, headers: { "Content-Type": "text/xml" } });

// Quick check that the route is deployed.
export async function GET() {
  return new Response("ok");
}

// Twilio posts every incoming WhatsApp message here (form-encoded).
export async function POST(req: Request) {
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  if (!token) return new Response("TWILIO_AUTH_TOKEN is not set", { status: 500 });

  const params = Object.fromEntries(new URLSearchParams(await req.text()));
  // Must be exactly the URL saved in the Twilio console.
  const url = process.env.TWILIO_WEBHOOK_URL?.trim() || `${appUrl()}/api/twilio`;
  if (!verifyTwilioSignature(url, params, req.headers.get("x-twilio-signature"), token)) {
    return new Response("Bad signature", { status: 403 });
  }

  const message = parseTwilioForm(params);
  if (message) {
    // Replies and downloads are signed as the account that received this message.
    const transport = makeTwilioTransport(params.AccountSid);
    // Answer Twilio straight away and do the AI work afterwards.
    after(async () => {
      try {
        await handleWaMessage(message, transport);
      } catch (e) {
        console.error("twilio message failed", e);
      }
    });
  }
  return EMPTY_TWIML();
}
