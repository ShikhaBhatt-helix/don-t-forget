import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_SETTINGS, type ReminderSettings } from "./reminders.ts";
import { DEFAULT_TZ, isValidTz } from "./time.ts";

let client: SupabaseClient | null = null;

export function db(): SupabaseClient {
  if (client) return client;
  const rawUrl = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!rawUrl || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
  // Keep only the base address, so a pasted /rest/v1 or dashboard path does not break requests.
  let url = rawUrl;
  try {
    url = new URL(rawUrl).origin;
  } catch {
    throw new Error("SUPABASE_URL is not a valid URL");
  }
  client = createClient(url, key, { auth: { persistSession: false } });
  return client;
}

export type Device = {
  id: string;
  tz: string;
  settings: ReminderSettings;
  messages_used: number;
  created_at: string;
};

/** Creates the device row if it does not exist yet, and returns it. */
export async function ensureDevice(id: string, tz?: string | null): Promise<Device> {
  const supabase = db();
  const { data: existing, error } = await supabase.from("devices").select("*").eq("id", id).maybeSingle();
  if (error) throw error;
  let row = existing;
  if (!row) {
    const { data, error: insertError } = await supabase
      .from("devices")
      .upsert({ id, tz: isValidTz(tz) ? tz : DEFAULT_TZ }, { onConflict: "id" })
      .select("*")
      .single();
    if (insertError) throw insertError;
    row = data;
  }
  return {
    id: row.id,
    tz: isValidTz(row.tz) ? row.tz : DEFAULT_TZ,
    settings: {
      morning_time: row.morning_time ?? DEFAULT_SETTINGS.morning_time,
      evening_before: row.evening_before ?? DEFAULT_SETTINGS.evening_before,
      evening_time: row.evening_time ?? DEFAULT_SETTINGS.evening_time,
    },
    messages_used: row.messages_used ?? 0,
    created_at: row.created_at,
  };
}

export { freeTierStatus, type FreeTierStatus } from "./tier.ts";
