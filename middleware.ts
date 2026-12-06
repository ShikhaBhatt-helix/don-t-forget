import { NextResponse, type NextRequest } from "next/server";

// Gives every visitor an anonymous device id (cookie) on their first page load.
// try/catch so a problem here can never take the whole site down.
export function middleware(req: NextRequest) {
  const res = NextResponse.next();
  try {
    const existing = req.cookies.get("did")?.value;
    if (!existing) {
      const isProd = process.env.NODE_ENV === "production";
      res.cookies.set("did", crypto.randomUUID(), {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? "none" : "lax",
        path: "/",
        maxAge: 60 * 60 * 24 * 365 * 2,
      });
    }
  } catch (e) {
    console.error("middleware error", e);
  }
  return res;
}

export const config = {
  matcher: ["/((?!api|_next|share-target|sw.js|manifest.webmanifest|icon-.*\\.png|favicon.ico).*)"],
};
