import { NextResponse } from "next/server";

export const DEVICE_COOKIE = "did";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const [k, ...rest] = part.trim().split("=");
    if (k === name) return decodeURIComponent(rest.join("="));
  }
  return null;
}

export function getDeviceId(req: Request): string | null {
  const v = readCookie(req, DEVICE_COOKIE);
  return v && UUID_RE.test(v) ? v : null;
}

export function newDeviceId(): string {
  return crypto.randomUUID();
}

const isProd = process.env.NODE_ENV === "production";

/**
 * SameSite=None (with Secure) so the cookie is still sent when Android's share sheet posts the
 * shared message to /share-target. Locally (http) it falls back to Lax.
 */
export function setDeviceCookie(res: NextResponse, id: string) {
  res.cookies.set(DEVICE_COOKIE, id, {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? "none" : "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365 * 2,
  });
}

/** Returns the caller's device id, or an error response when there is none. */
export function requireDeviceId(req: Request): { id: string } | { error: NextResponse } {
  const id = getDeviceId(req);
  if (!id) return { error: NextResponse.json({ error: "No device. Open the app once and try again." }, { status: 401 }) };
  return { id };
}
