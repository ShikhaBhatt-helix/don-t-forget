// Message cap rules. Kept free of database code so it can be unit-tested.
import type { Device } from "./db.ts";

export type FreeTierStatus = {
  allowed: boolean;
  used: number;
  limit: number;
  days_left: number;
};

/**
 * Message cap. FREE_MESSAGES is optional: unset or 0 means unlimited (the current setting). Set it to a
 * number (for example 10) to bring the cap back. FREE_DAYS > 0 also expires the allowance after that many days.
 * `limit` is 0 when there is no cap, and the screens hide the counter in that case.
 */
export function freeTierStatus(device: Pick<Device, "messages_used" | "created_at">, now: Date = new Date()): FreeTierStatus {
  const limit = Math.max(0, Number(process.env.FREE_MESSAGES ?? 0) || 0);
  const days = Number(process.env.FREE_DAYS ?? 0) || 0;
  const ageDays = (now.getTime() - new Date(device.created_at).getTime()) / 86400000;
  const daysLeft = days > 0 ? Math.max(0, Math.ceil(days - ageDays)) : 0;
  return {
    allowed: (limit <= 0 || device.messages_used < limit) && (days <= 0 || ageDays <= days),
    used: device.messages_used,
    limit,
    days_left: daysLeft,
  };
}
