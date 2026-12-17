jest.mock("react-native-worklets", () => require("../menu/testing/reanimatedMock").workletsModule);
jest.mock("react-native-reanimated", () => require("../menu/testing/reanimatedMock").reanimatedModule);
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/catalog", () => require("../profile/testing/catalogMock").catalogModule);
jest.mock("../../data/api/profile", () => ({ updateProfile: jest.fn(async () => {}), getProfile: jest.fn() }));
jest.mock("../../data/reset", () => ({ resetHouseholdData: jest.fn(async () => {}) }));
jest.mock("../../data/api/family", () => ({
  listMembers: jest.fn(),
  setMyName: jest.fn(async () => {}),
  createInvite: jest.fn(async () => "ABCD2345"),
  acceptInvite: jest.fn(),
  leaveHousehold: jest.fn(async () => "h2"),
  revokeInvites: jest.fn(async () => 1),
  isSoleMember: jest.fn(async () => false),
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("../../data/api/plan", () => ({ getPlan: jest.fn(async () => null), generatePlan: jest.fn(async () => ({ id: "p-new" })) }));

// A tiny auth store so screens re-render when a verify upgrades the user, like the real module.
type MockAuth =
  | { status: "signedOut" }
  | { status: "signedIn"; userId: string; isAnonymous: boolean; email: string | null };
let mockAuth: MockAuth = { status: "signedIn", userId: "u1", isAnonymous: true, email: null };
const mockAuthListeners = new Set<() => void>();
function mockSetAuth(next: MockAuth) {
  mockAuth = next;
  mockAuthListeners.forEach((l) => l());
}
jest.mock("../../auth/auth", () => {
  const { useSyncExternalStore } = require("react");
  const subscribe = (l: () => void) => {
    mockAuthListeners.add(l);
    return () => mockAuthListeners.delete(l);
  };
  return {
    getAuthState: () => mockAuth,
    useAuth: () => useSyncExternalStore(subscribe, () => mockAuth, () => mockAuth),
    signInAnonymously: jest.fn(async () => {}),
    sendEmailCode: jest.fn(async () => {}),
    verifyEmailCode: jest.fn(async (email: string, _code: string, _mode: string) => {
      mockSetAuth({ status: "signedIn", userId: "u1", isAnonymous: false, email });
    }),
    signOut: jest.fn(async () => {}),
  };
});

let mockParams: Record<string, string> = {};
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true), setParams: jest.fn() };
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
  useLocalSearchParams: () => mockParams,
}));

import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Clipboard from "expo-clipboard";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react-native";
import { Linking, Share } from "react-native";

import { sendEmailCode, verifyEmailCode } from "../../auth/auth";
import { ApiError } from "../../data/errors";
import { acceptInvite, createInvite, isSoleMember, leaveHousehold, listMembers, setMyName } from "../../data/api/family";
import { generatePlan, getPlan } from "../../data/api/plan";
import { getProfile, updateProfile } from "../../data/api/profile";
import { resetHouseholdData } from "../../data/reset";
import { i18n } from "../../i18n";
import { PROFILE_DEFAULTS } from "../profile/defaults";
import { useGateOnboardingDone } from "../profile/existingHousehold";
import { finishOnboarding } from "../profile/finishOnboarding";
import { StartScreen } from "../profile/onboarding/StartScreen";
import { onboardingDoneKey, resetOnboardingFlagForTests } from "../profile/onboardingFlag";
import { FEEDBACK_EMAIL } from "../../config/feedback";
import { howtoSeenKey, resetHowtoFlagForTests } from "../howto/howtoFlag";
import { MENU_MODE_KEY, resetMenuModeForTests } from "../today/menuMode";
import { renderWithProviders } from "../profile/testing/render";
import { AboutScreen } from "./AboutScreen";
import { AccountScreen } from "./AccountScreen";
import { FamilyScreen } from "./FamilyScreen";
import { JoinScreen } from "./JoinScreen";
import { initials } from "../../components/MemberAvatars";
import { SettingsScreen } from "./SettingsScreen";

const anna = { userId: "u1", displayName: "Anna", isMe: true, joinedAt: "2026-11-01T00:00:00Z" };
const petr = { userId: "u2", displayName: "Petr Novák", isMe: false, joinedAt: "2026-11-02T00:00:00Z" };

beforeEach(async () => {
  jest.clearAllMocks();
  mockParams = {};
  mockAuth = { status: "signedIn", userId: "u1", isAnonymous: true, email: null };
  await AsyncStorage.clear();
  resetOnboardingFlagForTests();
  resetHowtoFlagForTests();
  resetMenuModeForTests();
  (getPlan as jest.Mock).mockResolvedValue(null);
  (listMembers as jest.Mock).mockResolvedValue([anna]);
  (isSoleMember as jest.Mock).mockResolvedValue(false);
  (getProfile as jest.Mock).mockResolvedValue({ household_id: "h1", favorite_recipe_ids: [], ...PROFILE_DEFAULTS });
});

async function enterEmailAndCode(email = "anna@example.com", code = "123456") {
  await fireEvent.changeText(await screen.findByTestId("account-email"), email);
  await fireEvent.press(screen.getByTestId("account-send"));
  await fireEvent.changeText(await screen.findByTestId("account-code"), code);
  await fireEvent.press(screen.getByTestId("account-verify"));
}

describe("invite", () => {
  it("routes an anonymous user to the account step instead of creating an invite", async () => {
    await renderWithProviders(<FamilyScreen />);
    await fireEvent.press(await screen.findByTestId("invite-create"));
    expect(mockRouter.push).toHaveBeenCalledWith("/family/account?next=invite");
    expect(createInvite).not.toHaveBeenCalled();
  });

  it("account step (email → code) then creates the invite and shows the code with share", async () => {
    mockParams = { next: "invite" };
    const share = jest.spyOn(Share, "share").mockResolvedValue({ action: "sharedAction" } as never);
    await renderWithProviders(<AccountScreen />);
    await fireEvent.changeText(screen.getByTestId("account-email"), " Anna@Example.com ");
    await fireEvent.press(screen.getByTestId("account-send"));
    expect(sendEmailCode).toHaveBeenCalledWith("Anna@Example.com", "en", "upgrade");
    expect(await screen.findByText(/Anna@Example.com/)).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId("account-code"), "123456");
    await fireEvent.press(screen.getByTestId("account-verify"));
    expect(verifyEmailCode).toHaveBeenCalledWith("Anna@Example.com", "123456", "upgrade");

    expect(await screen.findByTestId("invite-code")).toHaveTextContent(/ABCD\s?2345/);
    expect(createInvite).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId("invite-share"));
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("ABCD2345") }));
    await fireEvent.press(screen.getByTestId("invite-copy"));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("ABCD2345");
  });

  it("after an upgrade, a lingering account_required shows an error instead of opening the account step again", async () => {
    mockParams = { next: "invite" };
    mockAuth = { status: "signedIn", userId: "u1", isAnonymous: false, email: "anna@example.com" };
    (createInvite as jest.Mock).mockRejectedValueOnce(new ApiError("account_required", 400));
    await renderWithProviders(<AccountScreen />);
    expect(await screen.findByTestId("invite-error")).toHaveTextContent(i18n.t("family.invite.accountPending"));
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it("the signIn email screen says an unknown email creates a new account", async () => {
    mockParams = { mode: "signIn" };
    await renderWithProviders(<AccountScreen />);
    expect(screen.getByText(i18n.t("family.account.emailSubtitleSignIn"))).toBeTruthy();
    expect(i18n.t("family.account.emailSubtitleSignIn")).toMatch(/new account/i);
  });

  it("a signed-in user creates the invite right on the family tab", async () => {
    mockAuth = { status: "signedIn", userId: "u1", isAnonymous: false, email: "anna@example.com" };
    await renderWithProviders(<FamilyScreen />);
    await fireEvent.press(await screen.findByTestId("invite-create"));
    expect(await screen.findByTestId("invite-code")).toHaveTextContent(/ABCD\s?2345/);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it("the code step has a 60 s resend timer", async () => {
    jest.useFakeTimers();
    try {
      await renderWithProviders(<AccountScreen />);
      await fireEvent.changeText(screen.getByTestId("account-email"), "anna@example.com");
      await fireEvent.press(screen.getByTestId("account-send"));
      const resend = await screen.findByTestId("account-resend");
      expect(resend).toBeDisabled();
      expect(resend).toHaveTextContent(/60/);
      await act(async () => {
        jest.advanceTimersByTime(60_000);
      });
      expect(screen.getByTestId("account-resend")).toBeEnabled();
      await fireEvent.press(screen.getByTestId("account-resend"));
      expect(sendEmailCode).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it("email_exists on upgrade offers signIn after a warning that this phone's data is replaced", async () => {
    (sendEmailCode as jest.Mock).mockRejectedValueOnce(new ApiError("email_exists", 422));
    await renderWithProviders(<AccountScreen />);
    await fireEvent.changeText(screen.getByTestId("account-email"), "anna@example.com");
    await fireEvent.press(screen.getByTestId("account-send"));
    await fireEvent.press(await screen.findByTestId("account-sign-in-instead"));
    expect(screen.getByTestId("confirm-dialog")).toHaveTextContent(/replaced/i);
    await fireEvent.press(screen.getByTestId("confirm-ok"));
    await waitFor(() => expect(sendEmailCode).toHaveBeenLastCalledWith("anna@example.com", "en", "signIn"));
    await fireEvent.changeText(await screen.findByTestId("account-code"), "654321");
    await fireEvent.press(screen.getByTestId("account-verify"));
    await waitFor(() => expect(verifyEmailCode).toHaveBeenCalledWith("anna@example.com", "654321", "signIn"));
    await waitFor(() => expect(resetHouseholdData).toHaveBeenCalledTimes(1));
  });

  it("a wrong code shows a localized message", async () => {
    (verifyEmailCode as jest.Mock).mockRejectedValueOnce(new ApiError("otp_expired", 403));
    await renderWithProviders(<AccountScreen />);
    await enterEmailAndCode();
    expect(await screen.findByTestId("account-error")).toHaveTextContent(i18n.t("family.account.errors.wrongCode"));
  });
});

describe("join with a code", () => {
  beforeEach(() => {
    mockAuth = { status: "signedIn", userId: "u1", isAnonymous: false, email: "anna@example.com" };
  });

  it("an anonymous user first saves an account (upgrade), then enters the code", async () => {
    mockAuth = { status: "signedIn", userId: "u1", isAnonymous: true, email: null };
    (acceptInvite as jest.Mock).mockResolvedValue({ status: "joined", householdId: "h9" });
    await renderWithProviders(<JoinScreen />);
    expect(screen.queryByTestId("join-code")).toBeNull();
    await enterEmailAndCode();
    expect(verifyEmailCode).toHaveBeenCalledWith("anna@example.com", "123456", "upgrade");
    await fireEvent.changeText(await screen.findByTestId("join-code"), "abcd-2345");
    await fireEvent.press(screen.getByTestId("join-submit"));
    await waitFor(() => expect(acceptInvite).toHaveBeenCalledWith("ABCD2345"));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/menu"));
    expect(await AsyncStorage.getItem(onboardingDoneKey("u1"))).toBe("1");
  });

  it("warns a sole member that their own settings and menu will be deleted", async () => {
    (isSoleMember as jest.Mock).mockResolvedValue(true);
    (getPlan as jest.Mock).mockResolvedValue({ id: "p-mine" });
    (acceptInvite as jest.Mock).mockResolvedValue({ status: "joined", householdId: "h9" });
    await renderWithProviders(<JoinScreen />);
    await fireEvent.changeText(screen.getByTestId("join-code"), "ABCD2345");
    await fireEvent.press(screen.getByTestId("join-submit"));
    await screen.findByTestId("confirm-dialog");
    expect(screen.getByText(i18n.t("family.join.soleBody"))).toBeTruthy();
    expect(acceptInvite).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("confirm-ok"));
    await waitFor(() => expect(acceptInvite).toHaveBeenCalledWith("ABCD2345"));
  });

  it("skips the warning when the sole member's household has no plan", async () => {
    (isSoleMember as jest.Mock).mockResolvedValue(true);
    (acceptInvite as jest.Mock).mockResolvedValue({ status: "joined", householdId: "h9" });
    await renderWithProviders(<JoinScreen />);
    await fireEvent.changeText(screen.getByTestId("join-code"), "ABCD2345");
    await fireEvent.press(screen.getByTestId("join-submit"));
    await waitFor(() => expect(acceptInvite).toHaveBeenCalledWith("ABCD2345"));
    expect(screen.queryByTestId("confirm-dialog")).toBeNull();
  });

  it("cancelling the warning does not join", async () => {
    (isSoleMember as jest.Mock).mockResolvedValue(true);
    (getPlan as jest.Mock).mockResolvedValue({ id: "p-mine" });
    await renderWithProviders(<JoinScreen />);
    await fireEvent.changeText(screen.getByTestId("join-code"), "ABCD2345");
    await fireEvent.press(screen.getByTestId("join-submit"));
    await fireEvent.press(await screen.findByTestId("confirm-cancel"));
    expect(acceptInvite).not.toHaveBeenCalled();
  });

  it.each([
    ["invite_not_found", "family.join.errors.notFound"],
    ["invite_expired", "family.join.errors.expired"],
  ])("status %s shows a localized message", async (status, key) => {
    (acceptInvite as jest.Mock).mockResolvedValue({ status });
    await renderWithProviders(<JoinScreen />, { lang: "cs" });
    await fireEvent.changeText(screen.getByTestId("join-code"), "ABCD2345");
    await fireEvent.press(screen.getByTestId("join-submit"));
    expect(await screen.findByTestId("join-error")).toHaveTextContent(i18n.t(key, { lng: "cs" }));
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("account_required shows that a family needs an account", async () => {
    (acceptInvite as jest.Mock).mockRejectedValue(new ApiError("account_required", 400));
    await renderWithProviders(<JoinScreen />);
    await fireEvent.changeText(screen.getByTestId("join-code"), "ABCD2345");
    await fireEvent.press(screen.getByTestId("join-submit"));
    expect(await screen.findByTestId("join-error")).toHaveTextContent(i18n.t("family.join.accountFirst"));
  });

  it("too_many_attempts shows a localized message", async () => {
    (acceptInvite as jest.Mock).mockRejectedValue(new ApiError("too_many_attempts", 400));
    await renderWithProviders(<JoinScreen />, { lang: "ru" });
    await fireEvent.changeText(screen.getByTestId("join-code"), "ABCD2345");
    await fireEvent.press(screen.getByTestId("join-submit"));
    expect(await screen.findByTestId("join-error")).toHaveTextContent(i18n.t("family.join.errors.tooManyAttempts", { lng: "ru" }));
  });
});

describe("leave", () => {
  it("confirms, then leaves the household (which resets caches)", async () => {
    mockAuth = { status: "signedIn", userId: "u1", isAnonymous: false, email: "anna@example.com" };
    (listMembers as jest.Mock).mockResolvedValue([anna, petr]);
    await AsyncStorage.setItem(onboardingDoneKey("u1"), "1");
    await renderWithProviders(<FamilyScreen />);
    await fireEvent.press(await screen.findByTestId("family-leave"));
    expect(await screen.findByTestId("confirm-dialog")).toBeTruthy();
    expect(leaveHousehold).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId("confirm-ok"));
    await waitFor(() => expect(leaveHousehold).toHaveBeenCalledTimes(1));
    // The real leaveHousehold resets queue and caches; afterwards onboarding starts again.
    await waitFor(async () => expect(await AsyncStorage.getItem(onboardingDoneKey("u1"))).toBeNull());
    expect(screen.queryByTestId("family-leave-error")).toBeNull();
  });

  it("cancel does not leave", async () => {
    mockAuth = { status: "signedIn", userId: "u1", isAnonymous: false, email: "anna@example.com" };
    (listMembers as jest.Mock).mockResolvedValue([anna, petr]);
    await renderWithProviders(<FamilyScreen />);
    await fireEvent.press(await screen.findByTestId("family-leave"));
    expect(screen.getByText(i18n.t("family.leave.body"))).toBeTruthy();
    await fireEvent.press(await screen.findByTestId("confirm-cancel"));
    await waitFor(() => expect(screen.queryByTestId("confirm-dialog")).toBeNull());
    expect(leaveHousehold).not.toHaveBeenCalled();
  });

  it("does not report a failed leave when only clearing the onboarding flag fails", async () => {
    mockAuth = { status: "signedIn", userId: "u1", isAnonymous: false, email: "anna@example.com" };
    (listMembers as jest.Mock).mockResolvedValue([anna, petr]);
    const flag = require("../profile/onboardingFlag") as typeof import("../profile/onboardingFlag");
    const removeItem = jest.spyOn(flag, "clearOnboardingDone").mockRejectedValue(new Error("disk"));
    try {
      await renderWithProviders(<FamilyScreen />);
      await fireEvent.press(await screen.findByTestId("family-leave"));
      await fireEvent.press(await screen.findByTestId("confirm-ok"));
      await waitFor(() => expect(leaveHousehold).toHaveBeenCalledTimes(1));
      await act(async () => {});
      expect(removeItem).toHaveBeenCalled();
      expect(screen.queryByTestId("family-leave-error")).toBeNull();
    } finally {
      removeItem.mockRestore();
    }
  });
});

describe("name and avatars", () => {
  it("initials: first letters of up to two words", () => {
    expect(initials("Anna")).toBe("A");
    expect(initials("petr novák")).toBe("PN");
    expect(initials("  ")).toBe("?");
    expect(initials(null)).toBe("?");
  });

  it("shows initials and saves my name with setMyName", async () => {
    (listMembers as jest.Mock).mockResolvedValue([anna, petr]);
    await renderWithProviders(<FamilyScreen />);
    expect(await screen.findByTestId("avatar-u1")).toHaveTextContent("A");
    expect(screen.getByTestId("avatar-u2")).toHaveTextContent("PN");
    await fireEvent.changeText(screen.getByTestId("family-name"), "  Anička ");
    await fireEvent.press(screen.getByTestId("family-name-save"));
    await waitFor(() => expect(setMyName).toHaveBeenCalledWith("Anička"));
  });
});

describe("settings", () => {
  it("lists the profile sections and opens one as a ProfileForm that saves a patch", async () => {
    await renderWithProviders(<SettingsScreen />);
    for (const s of ["household", "meals", "allergies", "tastes", "budget"]) {
      expect(screen.getByTestId(`settings-${s}`)).toBeTruthy();
    }
    await fireEvent.press(screen.getByTestId("settings-budget"));
    expect(mockRouter.push).toHaveBeenCalledWith("/family/settings?section=budget");
  });

  it("a section screen edits the profile with ProfileForm and saves only the change", async () => {
    mockParams = { section: "budget" };
    await renderWithProviders(<SettingsScreen />);
    await fireEvent.press(await screen.findByTestId("budget-plus"));
    await fireEvent.press(screen.getByTestId("settings-save"));
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ weekly_budget_czk: 1600 }));
  });

  it("mounts ProfileForm only after the saved profile loaded, so the household mode matches it", async () => {
    mockParams = { section: "household" };
    let resolve!: (row: unknown) => void;
    (getProfile as jest.Mock).mockReturnValue(new Promise((r) => (resolve = r)));
    await renderWithProviders(<SettingsScreen />);
    expect(screen.getByTestId("settings-loading")).toBeTruthy();
    expect(screen.queryByTestId("household-solo")).toBeNull();
    await act(async () => {
      resolve({ household_id: "h1", favorite_recipe_ids: [], ...PROFILE_DEFAULTS, adults: 2 });
    });
    expect(await screen.findByTestId("household-family")).toBeChecked();
    expect(screen.getByTestId("adults")).toHaveTextContent(/2/);
  });

  it("the language switch applies immediately", async () => {
    await renderWithProviders(<SettingsScreen />);
    expect(screen.getByText(i18n.t("family.settings.title", { lng: "en" }))).toBeTruthy();
    await fireEvent.press(screen.getByTestId("language-cs"));
    expect(await screen.findByText(i18n.t("family.settings.title", { lng: "cs" }))).toBeTruthy();
    expect(i18n.language).toBe("cs");
  });
});

describe("about", () => {
  it("credits Open Food Facts (ODbL) with both links", async () => {
    const open = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined as never);
    await renderWithProviders(<AboutScreen />);
    expect(screen.getByText("Data from Open Food Facts (ODbL)")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("about-off"));
    expect(open).toHaveBeenCalledWith("https://world.openfoodfacts.org");
    await fireEvent.press(screen.getByTestId("about-odbl"));
    expect(open).toHaveBeenCalledWith("https://opendatacommons.org/licenses/odbl/1-0/");
  });
});

describe("an email user whose household is already set up (flag not set)", () => {
  const existingPlan = { id: "p-existing" };
  beforeEach(() => {
    mockAuth = { status: "signedIn", userId: "u7", isAnonymous: false, email: "petr@example.com" };
  });

  it("Back from the join code step, then 'Начать' opens the menu instead of onboarding", async () => {
    (getPlan as jest.Mock).mockResolvedValue(existingPlan);
    await renderWithProviders(<JoinScreen />, { lang: "ru" });
    await fireEvent.press(screen.getByTestId("header-back"));
    expect(mockRouter.back).toHaveBeenCalled();
    screen.unmount();

    await renderWithProviders(<StartScreen />, { lang: "ru" });
    await fireEvent.press(screen.getByText(i18n.t("onboarding.start.start", { lng: "ru" })));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/menu"));
    expect(mockRouter.push).not.toHaveBeenCalledWith("/onboarding/household");
    expect(await AsyncStorage.getItem(onboardingDoneKey("u7"))).toBe("1");
  });

  it("'Начать' still starts onboarding when the household has no plan", async () => {
    await renderWithProviders(<StartScreen />, { lang: "ru" });
    await fireEvent.press(screen.getByTestId("onboarding-start"));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/onboarding/household"));
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it("after a reinstall the gate treats a household with a plan as onboarded", async () => {
    let answer: (p: unknown) => void = () => {};
    (getPlan as jest.Mock).mockReturnValue(new Promise((r) => (answer = r)));
    const { renderHook } = require("@testing-library/react-native") as typeof import("@testing-library/react-native");
    const { result } = await renderHook(() => useGateOnboardingDone());
    expect(result.current).toBeNull(); // checking, the gate covers the screen
    await act(async () => answer(existingPlan));
    await waitFor(() => expect(result.current).toBe(true));
    expect(await AsyncStorage.getItem(onboardingDoneKey("u7"))).toBe("1");
  });

  it("the gate keeps onboarding for an email user without a plan, and never checks for anonymous users", async () => {
    const { renderHook } = require("@testing-library/react-native") as typeof import("@testing-library/react-native");
    const { result } = await renderHook(() => useGateOnboardingDone());
    await waitFor(() => expect(result.current).toBe(false));
    expect(getPlan).toHaveBeenCalledTimes(1);

    (getPlan as jest.Mock).mockClear();
    mockAuth = { status: "signedIn", userId: "u8", isAnonymous: true, email: null };
    const anon = await renderHook(() => useGateOnboardingDone());
    await waitFor(() => expect(anon.result.current).toBe(false));
    expect(getPlan).not.toHaveBeenCalled();
  });

  it("finishOnboarding keeps an existing plan unless a new one is asked for", async () => {
    (getPlan as jest.Mock).mockResolvedValue(existingPlan);
    await finishOnboarding();
    expect(generatePlan).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(onboardingDoneKey("u7"))).toBe("1");

    await finishOnboarding({ newPlan: true });
    expect(generatePlan).toHaveBeenCalledTimes(1);
  });
});

describe("how to use", () => {
  it("reopens the week tutorial from the family tab, even after it was seen", async () => {
    await AsyncStorage.setItem(howtoSeenKey("week", "u1"), "1");
    await renderWithProviders(<FamilyScreen />);
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
    await fireEvent.press(await screen.findByTestId("family-howto"));
    expect(screen.getByTestId("howto-step-swipe")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("howto-next"));
    expect(screen.getByTestId("howto-step-tap")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("howto-skip"));
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
    // Opened again, it starts from the first screen.
    await fireEvent.press(screen.getByTestId("family-howto"));
    expect(screen.getByTestId("howto-step-swipe")).toBeTruthy();
  });

  it("shows the today tutorial when the Меню tab is in the today mode", async () => {
    await AsyncStorage.setItem(MENU_MODE_KEY, "today");
    await renderWithProviders(<FamilyScreen />);
    await act(async () => {});
    await fireEvent.press(await screen.findByTestId("family-howto"));
    expect(screen.getByTestId("howto-step-ask")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("howto-next"));
    await fireEvent.press(screen.getByTestId("howto-start"));
    expect(screen.queryByTestId("howto-overlay")).toBeNull();
    expect(await AsyncStorage.getItem(howtoSeenKey("today", "u1"))).toBe("1");
  });
});

describe("questions and suggestions", () => {
  const decoded = (url: string) => {
    const [, query = ""] = url.split("?");
    return Object.fromEntries(query.split("&").map((kv) => kv.split("=")).map(([k, v]) => [k, decodeURIComponent(v ?? "")]));
  };

  it("opens a mail to the feedback address with the subject and the version / platform block", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await renderWithProviders(<FamilyScreen />);
    await fireEvent.press(await screen.findByTestId("family-feedback"));
    expect(openURL).toHaveBeenCalledTimes(1);
    const url = openURL.mock.calls[0]![0];
    expect(url.startsWith(`mailto:${FEEDBACK_EMAIL}?`)).toBe(true);
    const { subject, body } = decoded(url);
    expect(subject).toBe("Raciona — question or suggestion");
    expect(body).toMatch(/^\n\n\n— Service information —\nApp: .+\nPlatform: (iOS .+|Android .*API \d+\)?)\nLanguage: en$/);
  });

  it("in Russian, the subject is in Russian", async () => {
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await renderWithProviders(<FamilyScreen />, { lang: "ru" });
    await fireEvent.press(await screen.findByTestId("family-feedback"));
    const { subject, body } = decoded(openURL.mock.calls[0]![0]);
    expect(subject).toBe("Raciona — вопрос или предложение");
    expect(body).toContain("Language: ru");
  });

  it("when no mail app opens, a dialog shows the address and copies it", async () => {
    jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("No activity found"));
    await renderWithProviders(<FamilyScreen />);
    await fireEvent.press(await screen.findByTestId("family-feedback"));
    const dialog = await screen.findByTestId("confirm-dialog");
    expect(within(dialog).getByText("Couldn't open your mail app")).toBeTruthy();
    expect(within(dialog).getByText(new RegExp(FEEDBACK_EMAIL.replace(/\./g, "\\.")))).toBeTruthy();
    await fireEvent.press(within(dialog).getByText("Copy"));
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith(FEEDBACK_EMAIL);
    expect(screen.queryByTestId("confirm-dialog")).toBeNull();
  });

  it("does not show the dialog when the mail app opened", async () => {
    jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
    await renderWithProviders(<FamilyScreen />);
    await fireEvent.press(await screen.findByTestId("family-feedback"));
    await act(async () => {});
    expect(screen.queryByTestId("confirm-dialog")).toBeNull();
    expect(Clipboard.setStringAsync).not.toHaveBeenCalled();
  });
});
