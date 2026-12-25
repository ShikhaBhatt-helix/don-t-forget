// Rules for when to ask for feedback. Pure, so it is unit-tested.

/** True for 1, 2, 3, 5, 8, 13, 21, 34, ... */
export function isFibonacci(n: number): boolean {
  if (!Number.isInteger(n) || n < 1) return false;
  const isSquare = (x: number) => {
    const r = Math.round(Math.sqrt(x));
    return r * r === x;
  };
  return isSquare(5 * n * n + 4) || isSquare(5 * n * n - 4);
}

/**
 * After a successful save: count it, and ask for feedback on the 1st, 2nd, 3rd, 5th, 8th, 13th ... save,
 * unless the person has already sent success feedback once (skipping does not count as sending).
 */
export function decideSuccessFeedback(previousSaves: number, alreadySent: boolean): { count: number; ask: boolean } {
  const count = Math.max(0, Math.floor(previousSaves) || 0) + 1;
  return { count, ask: !alreadySent && isFibonacci(count) };
}

// ---- Owner alert text (pure, so it is unit-tested) ----

export type FeedbackInfo = {
  kind: string;
  rating: number | null;
  tags: string[];
  comment: string | null;
  excerpt: string | null;
};

const KIND_LABEL: Record<string, string> = {
  saved: "Saved a task",
  discarded_task: "Discarded a task",
  discarded_info: "Discarded a message",
};

/** One short text for a phone: what happened, the rating, tags, the comment and the message it was about. */
export function formatFeedbackAlert(f: FeedbackInfo): string {
  const parts: string[] = [KIND_LABEL[f.kind] ?? f.kind];
  if (f.rating !== null) parts.push(`${f.rating}/5`);
  if (f.tags.length) parts.push(f.tags.join(", "));
  let text = `Don't Forget feedback: ${parts.join(" · ")}`;
  if (f.comment) text += `\n"${f.comment.replace(/\s+/g, " ").slice(0, 300)}"`;
  if (f.excerpt) text += `\nAbout: ${f.excerpt.replace(/\s+/g, " ").slice(0, 120)}`;
  return text.slice(0, 600);
}
