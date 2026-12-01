import { getAuthState } from "../../auth/auth";
import { supabase } from "../../lib/supabase";
import { ApiError, fromPostgrest } from "../errors";
import { resetHouseholdData } from "../reset";

export interface Member { userId: string; displayName: string | null; isMe: boolean; joinedAt: string }
export type AcceptInviteResult =
  | { status: "joined"; householdId: string }
  | { status: "invite_not_found" }
  | { status: "invite_expired" };

async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error, status } = await supabase.rpc(fn, args);
  if (error) throw fromPostgrest(error, status);
  return data as T;
}

export async function listMembers(): Promise<Member[]> {
  const rows = await rpc<{ user_id: string; display_name: string | null; is_me: boolean; joined_at: string }[]>(
    "household_member_list",
  );
  return (rows ?? []).map((r) => ({ userId: r.user_id, displayName: r.display_name, isMe: r.is_me, joinedAt: r.joined_at }));
}

/** Set the caller's display name (trimmed, 1..40 characters; the server enforces it too). */
export async function setMyName(name: string): Promise<void> {
  const auth = getAuthState();
  if (auth.status !== "signedIn") throw new ApiError("not_authenticated", 401);
  const { error, status } = await supabase
    .from("household_members")
    .update({ display_name: name.trim() })
    .eq("user_id", auth.userId);
  if (error) throw fromPostgrest(error, status);
}

/** An 8-character code valid for 7 days. Raises account_required for an anonymous user. */
export function createInvite(): Promise<string> {
  return rpc<string>("create_invite");
}

/**
 * Join a household. Confirm first when isSoleMember(): the old solo household is deleted.
 * On success the local queue and caches of the old household are reset.
 */
export async function acceptInvite(code: string): Promise<AcceptInviteResult> {
  const r = await rpc<{ status: string; household_id?: string }>("accept_invite", { p_code: code.trim() });
  if (r.status === "joined") {
    await resetHouseholdData();
    return { status: "joined", householdId: r.household_id ?? "" };
  }
  return { status: r.status === "invite_expired" ? "invite_expired" : "invite_not_found" };
}

/** Leave to a new solo household (returns its id). Confirm first when isSoleMember(). Resets local data. */
export async function leaveHousehold(): Promise<string> {
  const id = await rpc<string>("leave_household");
  await resetHouseholdData();
  return id;
}

/** Delete every invite of the household; returns how many. */
export function revokeInvites(): Promise<number> {
  return rpc<number>("revoke_invites");
}

export async function isSoleMember(): Promise<boolean> {
  return (await listMembers()).length <= 1;
}
