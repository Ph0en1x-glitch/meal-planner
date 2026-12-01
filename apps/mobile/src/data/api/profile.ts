import { supabase } from "../../lib/supabase";
import { ApiError, fromPostgrest } from "../errors";
import { type HouseholdProfileRow, PROFILE_UPDATABLE } from "../types";

/** The caller's household profile (RLS scopes the table to the caller's household). */
export async function getProfile(): Promise<HouseholdProfileRow> {
  const { data, error, status } = await supabase.from("household_profile").select("*").single();
  if (error) throw fromPostgrest(error, status);
  const row = data as HouseholdProfileRow;
  return { ...row, weekly_budget_czk: Number(row.weekly_budget_czk) };
}

/** Update the profile. Columns without an update grant (household_id) are ignored. */
export async function updateProfile(patch: Partial<HouseholdProfileRow>): Promise<void> {
  const update: Record<string, unknown> = {};
  for (const k of PROFILE_UPDATABLE) if (patch[k] !== undefined) update[k] = patch[k];
  if (Object.keys(update).length === 0) return;
  const hh = await supabase.rpc("my_household_id");
  if (hh.error) throw fromPostgrest(hh.error, hh.status);
  if (!hh.data) throw new ApiError("no_household", 409);
  const { error, status } = await supabase.from("household_profile").update(update).eq("household_id", hh.data as string);
  if (error) throw fromPostgrest(error, status);
}
