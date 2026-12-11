// Safety net for Hindi and Hinglish dates and times, used only when the AI left the date empty.
// Pure code, unit-tested. Handles Devanagari and Roman spellings of today, tomorrow and the day after.
import { addDays } from "./time.ts";

const DEVANAGARI_DIGITS = "०१२३४५६७८९";

export function asciiDigits(s: string): string {
  return s.replace(/[०-९]/g, (d) => String(DEVANAGARI_DIGITS.indexOf(d)));
}

// JavaScript's \b only understands English letters, so word edges are spelled out for any script.
const B = "(?<![\\p{L}\\p{M}])";
const E = "(?![\\p{L}\\p{M}])";
const word = (alternatives: string) => new RegExp(`${B}(?:${alternatives})${E}`, "iu");

// Past-tense endings: "कल गया था" means yesterday, "कल आऊंगी" means tomorrow.
const PAST = word("था|थी|थे|गया|गयी|गई|गए|आया|आयी|आई|किया|चुका|चुकी|tha|thi|the|gaya|gayi|gaye|aaya|aayi|kiya");

const WORDS: { re: RegExp; offset: number }[] = [
  { re: word("परसों|parso|parson"), offset: 2 },
  { re: word("कल|kal"), offset: 1 },
  { re: word("आज|aaj|aj"), offset: 0 },
];

/** "शाम 5 बजे" -> "17:00", "subah 7 baje" -> "07:00". Returns null when no clock time is stated. */
export function hindiTime(text: string): string | null {
  const t = asciiDigits(text);
  const m = t.match(/(?:(सुबह|सवेरे|दोपहर|शाम|रात|subah|savere|dopahar|shaam|sham|raat)\s*)?(\d{1,2})(?::(\d{2}))?\s*(?:बजे|बजकर|baje|bje)/i);
  if (!m) return null;
  let h = Number(m[2]);
  const min = m[3] ? Number(m[3]) : 0;
  if (h > 23 || min > 59) return null;
  const part = (m[1] ?? "").toLowerCase();
  if (/(शाम|sham|shaam|रात|raat)/i.test(part)) {
    if (h < 12) h += 12;
    if (/(रात|raat)/i.test(part) && h === 12) h = 0;
  } else if (/(दोपहर|dopahar)/i.test(part)) {
    if (h < 6) h += 12;
  } else if (/(सुबह|सवेरे|subah|savere)/i.test(part)) {
    if (h === 12) h = 0;
  }
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** Finds one relative day word in the text. Returns null when there is none or the text is ambiguous. */
export function hindiDate(text: string, today: string): string | null {
  const t = asciiDigits(text);
  const hits = WORDS.filter((w) => w.re.test(t));
  if (hits.length !== 1) return null;
  const offset = hits[0].offset;
  // "kal" alone is tomorrow unless the sentence is clearly in the past.
  if (offset > 0 && PAST.test(t)) return null;
  return addDays(today, offset);
}
