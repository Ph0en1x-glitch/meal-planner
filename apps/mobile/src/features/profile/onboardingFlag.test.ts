jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

import AsyncStorage from "@react-native-async-storage/async-storage";

import { getOnboardingDone, markOnboardingDone, ONBOARDING_DONE_KEY, syncOnboardingWithAuth } from "./onboardingFlag";

beforeEach(() => AsyncStorage.clear());

describe("syncOnboardingWithAuth", () => {
  it("forgets onboardingDone when the session is gone", async () => {
    await markOnboardingDone();
    await syncOnboardingWithAuth({ status: "signedOut" });
    expect(getOnboardingDone()).toBe(false);
    expect(await AsyncStorage.getItem(ONBOARDING_DONE_KEY)).toBeNull();
  });

  it("keeps the flag while loading or signed in", async () => {
    await markOnboardingDone();
    await syncOnboardingWithAuth({ status: "loading" });
    await syncOnboardingWithAuth({ status: "signedIn", userId: "u1", isAnonymous: true, email: null });
    expect(getOnboardingDone()).toBe(true);
    expect(await AsyncStorage.getItem(ONBOARDING_DONE_KEY)).toBe("1");
  });
});
