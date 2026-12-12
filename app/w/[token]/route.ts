import { NextResponse } from "next/server";
import { getDeviceId, setDeviceCookie } from "@/lib/device";
import { adoptWaDevice, linkSecret } from "@/lib/wa-flow";
import { verifyLinkToken } from "@/lib/whatsapp";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ token: string }> };

// The link sent in the WhatsApp reply. It signs the visitor in as the device that owns the draft
// (merging with this browser's existing account if there is one) and opens the review screen.
export async function GET(req: Request, ctx: Ctx) {
  const { token } = await ctx.params;
  const home = (message: string) =>
    NextResponse.redirect(new URL(`/?error=${encodeURIComponent(message)}`, req.url), 303);

  let verified: { deviceId: string; draftId: string } | null = null;
  try {
    verified = verifyLinkToken(token, linkSecret());
  } catch (e) {
    console.error("link secret missing", e);
    return home("Could not open the link. Please try again.");
  }
  if (!verified) return home("This link has expired. Forward the message to WhatsApp again.");

  try {
    const deviceId = await adoptWaDevice(getDeviceId(req), verified.deviceId);
    const res = NextResponse.redirect(new URL(`/draft/${verified.draftId}`, req.url), 303);
    setDeviceCookie(res, deviceId);
    return res;
  } catch (e) {
    console.error("opening review link failed", e);
    return home("Could not open the link. Please try again.");
  }
}
