jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/plan", () => ({ getPlan: jest.fn(async () => null) }));
jest.mock("../../data/api/today", () => ({ todayGet: jest.fn(async () => null) }));
jest.mock("../../auth/auth", () => ({
  getAuthState: () => ({ status: "signedIn", userId: "u9", isAnonymous: false, email: "a@b.cz" }),
  useAuth: jest.fn(),
}));

import AsyncStorage from "@react-native-async-storage/async-storage";

import { getPlan } from "../../data/api/plan";
import { todayGet } from "../../data/api/today";
import { adoptExistingHousehold } from "../profile/existingHousehold";
import { onboardingDoneKey, resetOnboardingFlagForTests } from "../profile/onboardingFlag";

beforeEach(async () => {
  jest.clearAllMocks();
  (getPlan as jest.Mock).mockResolvedValue(null);
  (todayGet as jest.Mock).mockResolvedValue(null);
  resetOnboardingFlagForTests();
  await AsyncStorage.clear();
});

it("a today-only household (no week, a dish of the day) counts as set up", async () => {
  (todayGet as jest.Mock).mockResolvedValue({ recipeId: "r1" });
  await expect(adoptExistingHousehold()).resolves.toBe(true);
  expect(await AsyncStorage.getItem(onboardingDoneKey("u9"))).toBe("1");
});

it("a household with neither a week nor a dish of the day is not; a plan skips the today check", async () => {
  await expect(adoptExistingHousehold()).resolves.toBe(false);
  (todayGet as jest.Mock).mockRejectedValue(new Error("offline"));
  await expect(adoptExistingHousehold()).resolves.toBe(false);
  (getPlan as jest.Mock).mockResolvedValue({ id: "p1" });
  (todayGet as jest.Mock).mockClear();
  await expect(adoptExistingHousehold()).resolves.toBe(true);
  expect(todayGet).not.toHaveBeenCalled();
});
