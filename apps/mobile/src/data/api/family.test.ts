jest.mock("../../lib/supabase", () => require("../testing/mocks").supabaseModule);
jest.mock("../reset", () => ({ resetHouseholdData: jest.fn(async () => {}) }));

import { resetHouseholdData } from "../reset";
import { mockState, mockSupabase, resetMocks } from "../testing/mocks";
import { acceptInvite, leaveHousehold } from "./family";

beforeEach(() => resetMocks());

it("acceptInvite resets household data only when joined", async () => {
  mockState.rpcResults.push({ data: { status: "invite_expired" } });
  await expect(acceptInvite(" abcd1234 ")).resolves.toEqual({ status: "invite_expired" });
  expect(resetHouseholdData).not.toHaveBeenCalled();
  expect(mockSupabase.rpc).toHaveBeenLastCalledWith("accept_invite", { p_code: "abcd1234" });

  mockState.rpcResults.push({ data: { status: "joined", household_id: "h2" } });
  await expect(acceptInvite("abcd1234")).resolves.toEqual({ status: "joined", householdId: "h2" });
  expect(resetHouseholdData).toHaveBeenCalledTimes(1);
});

it("leaveHousehold resets household data on success, not on error", async () => {
  mockState.rpcResults.push({ data: null, error: { code: "P0001", message: "not_authenticated" }, status: 400 });
  await expect(leaveHousehold()).rejects.toMatchObject({ code: "not_authenticated" });
  expect(resetHouseholdData).not.toHaveBeenCalled();
  mockState.rpcResults.push({ data: "h3" });
  await expect(leaveHousehold()).resolves.toBe("h3");
  expect(resetHouseholdData).toHaveBeenCalledTimes(1);
});
