// Pure helpers for linking a WhatsApp number to a browser's device. No database access, so they are unit-tested.
import { randomInt } from "node:crypto";

// No 0/O or 1/I/L, so a code is easy to read and type.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const LINK_CODE_LENGTH = 6;
export const LINK_CODE_TTL_MS = 30 * 60 * 1000;

export function makeLinkCode(pick: (max: number) => number = (n) => randomInt(n)): string {
  let out = "";
  for (let i = 0; i < LINK_CODE_LENGTH; i++) out += ALPHABET[pick(ALPHABET.length)];
  return out;
}

/** "Link K7M2QX" or "link: k7m2qx" gives "K7M2QX". Anything else gives null, so normal messages are never mistaken for a code. */
export function parseLinkCode(text: string | undefined): string | null {
  if (!text) return null;
  const m = text.trim().match(/^link[\s:.-]*([A-Za-z0-9]{6})$/i);
  if (!m) return null;
  const code = (m[1] ?? "").toUpperCase();
  return [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}

/** Digits of a number such as "whatsapp:+14155238886", or null when it is missing or too short. */
export function waDigits(value: string | undefined | null): string | null {
  const d = (value ?? "").replace(/\D/g, "");
  return d.length >= 8 ? d : null;
}

/** The WhatsApp number users forward to, taken from the Twilio sender setting. */
export function whatsappNumber(): string | null {
  return waDigits(process.env.TWILIO_WHATSAPP_FROM);
}

/** A wa.me link opens WhatsApp (iPhone, Android or desktop) with the text ready to send. */
export function waMeUrl(digits: string, text: string): string {
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** "919876543210" gives "+91 •••••• 3210" (keeps the country code and the last four digits). */
export function maskNumber(waId: string): string {
  const d = waId.replace(/\D/g, "");
  if (d.length <= 6) return `+${d}`;
  return `+${d.slice(0, 2)} ${"•".repeat(Math.max(3, d.length - 6))} ${d.slice(-4)}`;
}
