import { db } from "./supabase.js";
import { check } from "./http.js";

export const DEFAULTS = {
  shop_address: "",
  house_call_fee: 10,
  cancel_hours: 2,
  min_notice_minutes: 60,
  max_days_ahead: 21,
  max_upcoming_per_client: 2,
  slot_step_minutes: 15,
};

export async function getSettings() {
  const rows = check(await db.from("settings").select("key, value"), "Could not load settings");
  const out = { ...DEFAULTS };
  for (const row of rows) out[row.key] = row.value;
  return out;
}
