import { NextResponse } from "next/server";
import { getDeviceId, newDeviceId, setDeviceCookie } from "@/lib/device";
import { handleIncoming } from "@/lib/messages";

export const runtime = "nodejs";
export const maxDuration = 60;

// Android's share sheet posts here (see share_target in public/manifest.webmanifest).
export async function POST(req: Request) {
  let deviceId = getDeviceId(req);
  const isNew = !deviceId;
  if (!deviceId) deviceId = newDeviceId();

  const redirect = (path: string) => {
    const res = NextResponse.redirect(new URL(path, req.url), 303);
    if (isNew) setDeviceCookie(res, deviceId!);
    return res;
  };

  try {
    const form = await req.formData();
    const parts = ["title", "text", "url"]
      .map((k) => form.get(k))
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0);
    // Android often repeats the same text in both title and text.
    const text = Array.from(new Set(parts)).join("\n");

    let audio: { bytes: ArrayBuffer; name: string; type: string } | undefined;
    const file = form.get("audio");
    if (file instanceof File && file.size > 0) {
      audio = { bytes: await file.arrayBuffer(), name: file.name, type: file.type };
    }

    const result = await handleIncoming({ deviceId, text, audio });
    if (result.kind === "draft") return redirect(`/draft/${result.id}`);
    if (result.kind === "limit") return redirect("/limit");
    return redirect(`/?error=${encodeURIComponent(result.message)}`);
  } catch (e) {
    console.error("share-target failed", e);
    return redirect(`/?error=${encodeURIComponent("Could not read the shared message. Please try again.")}`);
  }
}

export async function GET(req: Request) {
  return NextResponse.redirect(new URL("/", req.url), 303);
}
