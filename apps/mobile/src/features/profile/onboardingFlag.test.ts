jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);

import AsyncStorage from "@react-native-async-storage/async-storage";

import { getAuthState, handleAuthEvent, resetAuthStateForTests } from "../../auth/auth";
import {
  clearOnboardingDone,
  followSignOut,
  getOnboardingDone,
  LEGACY_ONBOARDING_DONE_KEY,
  loadOnboardingDone,
  markOnboardingDone,
  onboardingDoneKey,
  resetOnboardingFlagForTests,
} from "./onboardingFlag";

const session = (id: string) => ({ access_token: "a", refresh_token: "r", user: { id, is_anonymous: true, email: "" } });

beforeEach(async () => {
  await AsyncStorage.clear();
  resetOnboardingFlagForTests();
  resetAuthStateForTests();
});

describe("onboarding flag, per user", () => {
  it("is stored under mp.onboardingDone.<userId>, and users do not share it", async () => {
    await markOnboardingDone("u1");
    expect(await AsyncStorage.getItem(onboardingDoneKey("u1"))).toBe("1");
    await loadOnboardingDone("u2");
    expect(getOnboardingDone("u1")).toBe(true);
    expect(getOnboardingDone("u2")).toBe(false);
  });

  it("is false while signed out and null while not read yet", async () => {
    expect(getOnboardingDone(null)).toBe(false);
    expect(getOnboardingDone("u9")).toBeNull();
  });

  it("adopts the legacy global flag for the first user that reads it", async () => {
    await AsyncStorage.setItem(LEGACY_ONBOARDING_DONE_KEY, "1");
    await loadOnboardingDone("u1");
    expect(getOnboardingDone("u1")).toBe(true);
    expect(await AsyncStorage.getItem(onboardingDoneKey("u1"))).toBe("1");
    expect(await AsyncStorage.getItem(LEGACY_ONBOARDING_DONE_KEY)).toBeNull();
  });

  it("clearOnboardingDone clears only that user", async () => {
    await markOnboardingDone("u1");
    await markOnboardingDone("u2");
    await clearOnboardingDone("u1");
    expect(getOnboardingDone("u1")).toBe(false);
    expect(await AsyncStorage.getItem(onboardingDoneKey("u2"))).toBe("1");
  });

  it("is kept through a transient INITIAL_SESSION(null) while the session is still stored", async () => {
    const stop = followSignOut();
    await handleAuthEvent("SIGNED_IN", session("u1") as never);
    await markOnboardingDone();
    const { mockState, TEST_AUTH_STORAGE_KEY } = require("../../data/testing/mocks");
    mockState.storage.set(TEST_AUTH_STORAGE_KEY, JSON.stringify(session("u1")));

    await handleAuthEvent("INITIAL_SESSION", null);

    expect(getAuthState()).toMatchObject({ status: "signedIn", userId: "u1" });
    expect(getOnboardingDone()).toBe(true);
    expect(await AsyncStorage.getItem(onboardingDoneKey("u1"))).toBe("1");
    stop();
    mockState.storage.clear();
  });

  it("is cleared by an explicit sign-out", async () => {
    const stop = followSignOut();
    await handleAuthEvent("SIGNED_IN", session("u1") as never);
    await markOnboardingDone();

    await handleAuthEvent("SIGNED_OUT", null);
    await new Promise((r) => setTimeout(r, 0));

    expect(getAuthState()).toEqual({ status: "signedOut" });
    expect(getOnboardingDone("u1")).toBe(false);
    expect(await AsyncStorage.getItem(onboardingDoneKey("u1"))).toBeNull();
    stop();
  });
});
