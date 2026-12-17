jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("../../data/api/catalog", () => require("./testing/catalogMock").catalogModule);
jest.mock("../../data/api/profile", () => ({ updateProfile: jest.fn(async () => {}), getProfile: jest.fn() }));
jest.mock("../../data/api/plan", () => ({ generatePlan: jest.fn(async () => ({ id: "p1" })), getPlan: jest.fn(async () => null) }));

let mockAuthStatus: "signedOut" | "signedIn" = "signedOut";
jest.mock("../../auth/auth", () => ({
  signInAnonymously: jest.fn(async () => {
    mockAuthStatus = "signedIn";
  }),
  getAuthState: () =>
    mockAuthStatus === "signedIn"
      ? { status: "signedIn", userId: "u1", isAnonymous: true, email: null }
      : { status: "signedOut" },
}));

let mockOnline = true;
jest.mock("../../data/offlineQueue", () => ({ useOnline: () => mockOnline, isOnline: () => mockOnline }));

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock("expo-router", () => ({ useRouter: () => mockRouter, router: mockRouter }));

import AsyncStorage from "@react-native-async-storage/async-storage";
import { fireEvent, screen, waitFor } from "@testing-library/react-native";

import { signInAnonymously } from "../../auth/auth";
import { ApiError } from "../../data/errors";
import en from "../../i18n/en.json";
import { generatePlan, getPlan } from "../../data/api/plan";
import { MENU_MODE_KEY, resetMenuModeForTests, takeTodayQuestionsRequest } from "../today/menuMode";
import { updateProfile } from "../../data/api/profile";
import { renderWithProviders } from "./testing/render";
import { catalogModule } from "./testing/catalogMock";
import { getDraft, resetDraft, setDraft } from "./onboardingDraft";
import { onboardingDoneKey, resetOnboardingFlagForTests } from "./onboardingFlag";
import { OnboardingStepScreen } from "./onboarding/OnboardingStepScreen";
import { StartScreen } from "./onboarding/StartScreen";

beforeEach(async () => {
  jest.clearAllMocks();
  mockAuthStatus = "signedOut";
  mockOnline = true;
  resetDraft();
  resetOnboardingFlagForTests();
  resetMenuModeForTests();
  await AsyncStorage.clear();
  catalogModule.getAllergyGroups.mockResolvedValue([]);
  catalogModule.getStores.mockResolvedValue([]);
});

describe("start screen", () => {
  it("'Start' signs in anonymously and begins onboarding", async () => {
    await renderWithProviders(<StartScreen />);
    await fireEvent.press(screen.getByTestId("onboarding-start"));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith("/onboarding/household"));
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
  });

  it("'I have a family code' routes to family/join", async () => {
    await renderWithProviders(<StartScreen />);
    await fireEvent.press(screen.getByTestId("onboarding-family-code"));
    expect(mockRouter.push).toHaveBeenCalledWith("/family/join");
    expect(signInAnonymously).not.toHaveBeenCalled();
  });
});

describe("steps", () => {
  it("shows progress and moves to the next step", async () => {
    await renderWithProviders(<OnboardingStepScreen section="household" />);
    expect(screen.getByTestId("onboarding-progress")).toHaveTextContent(/1\D+5/);
    await fireEvent.press(screen.getByTestId("onboarding-next"));
    expect(mockRouter.push).toHaveBeenCalledWith("/onboarding/meals");
  });

  it("skipping a step drops its answers so server defaults apply", async () => {
    setDraft({ meal_types: ["lunch", "dinner"], cooks_per_week: 5, adults: 2 });
    await renderWithProviders(<OnboardingStepScreen section="meals" />);
    await fireEvent.press(screen.getByTestId("onboarding-skip"));
    expect(getDraft()).toEqual({ adults: 2 });
    expect(mockRouter.push).toHaveBeenCalledWith("/onboarding/allergies");
  });
});

describe("finish", () => {
  it("signs in if needed, writes the profile, generates a plan, then opens the menu", async () => {
    setDraft({ adults: 2, children: ["3-7"], meal_types: ["lunch", "dinner"], cooks_per_week: 5, blocked_group_ids: ["gluten"] });
    await renderWithProviders(<OnboardingStepScreen section="budget" />);
    await fireEvent.press(screen.getByTestId("budget-plus"));
    await fireEvent.press(screen.getByTestId("onboarding-next"));

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/menu"));
    expect(updateProfile).toHaveBeenCalledWith({
      adults: 2,
      children: ["3-7"],
      meal_types: ["lunch", "dinner"],
      cooks_per_week: 5,
      blocked_group_ids: ["gluten"],
      weekly_budget_czk: 1600,
    });
    const signIn = (signInAnonymously as jest.Mock).mock.invocationCallOrder[0]!;
    const update = (updateProfile as jest.Mock).mock.invocationCallOrder[0]!;
    const generate = (generatePlan as jest.Mock).mock.invocationCallOrder[0]!;
    expect(signIn).toBeLessThan(update);
    expect(update).toBeLessThan(generate);
    expect(await AsyncStorage.getItem(onboardingDoneKey("u1"))).toBe("1");
  });

  it("«What to cook today» saves the profile, opens today's questions and never makes a week", async () => {
    setDraft({ adults: 2, blocked_group_ids: ["gluten"] });
    await renderWithProviders(<OnboardingStepScreen section="budget" />);
    expect(screen.getByTestId("onboarding-next")).toHaveTextContent(en.onboarding.finish);
    await fireEvent.press(screen.getByTestId("onboarding-today"));

    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/menu"));
    expect(signInAnonymously).toHaveBeenCalledTimes(1);
    expect(updateProfile).toHaveBeenCalledWith({ adults: 2, blocked_group_ids: ["gluten"] });
    expect(generatePlan).not.toHaveBeenCalled();
    expect(getPlan).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(MENU_MODE_KEY)).toBe("today");
    expect(takeTodayQuestionsRequest()).toBe(true);
    expect(await AsyncStorage.getItem(onboardingDoneKey("u1"))).toBe("1");
  });

  it("the week finish sets the menu to the week", async () => {
    await AsyncStorage.setItem(MENU_MODE_KEY, "today");
    await renderWithProviders(<OnboardingStepScreen section="budget" />);
    await fireEvent.press(screen.getByTestId("onboarding-next"));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/menu"));
    expect(await AsyncStorage.getItem(MENU_MODE_KEY)).toBe("week");
    expect(takeTodayQuestionsRequest()).toBe(false);
  });

  it("only the last step offers «What to cook today»", async () => {
    await renderWithProviders(<OnboardingStepScreen section="household" />);
    expect(screen.queryByTestId("onboarding-today")).toBeNull();
  });

  it("does not sign in again when already signed in, and shows an error without leaving on failure", async () => {
    mockAuthStatus = "signedIn";
    (generatePlan as jest.Mock).mockRejectedValueOnce(new ApiError("internal", 500));
    await renderWithProviders(<OnboardingStepScreen section="budget" />);
    await fireEvent.press(screen.getByTestId("onboarding-next"));
    expect(await screen.findByTestId("onboarding-error")).toHaveTextContent(en.onboarding.error);
    expect(signInAnonymously).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(onboardingDoneKey("u1"))).toBeNull();
  });

  it("disables finishing while offline and says why, without calling the server", async () => {
    mockOnline = false;
    await renderWithProviders(<OnboardingStepScreen section="budget" />);
    expect(screen.getByTestId("onboarding-offline")).toHaveTextContent(en.onboarding.errorOffline);
    expect(screen.getByTestId("onboarding-next")).toBeDisabled();
    expect(screen.getByTestId("onboarding-today")).toBeDisabled();
    expect(screen.queryByTestId("onboarding-skip")).toBeNull();
    await fireEvent.press(screen.getByTestId("onboarding-next"));
    expect(updateProfile).not.toHaveBeenCalled();
    expect(signInAnonymously).not.toHaveBeenCalled();
  });

  it("keeps earlier steps usable offline", async () => {
    mockOnline = false;
    await renderWithProviders(<OnboardingStepScreen section="household" />);
    expect(screen.queryByTestId("onboarding-offline")).toBeNull();
    expect(screen.getByTestId("onboarding-next")).toBeEnabled();
  });

  it("shows the offline message when the connection drops mid-request", async () => {
    mockAuthStatus = "signedIn";
    (generatePlan as jest.Mock).mockRejectedValueOnce(new ApiError("network", 0));
    await renderWithProviders(<OnboardingStepScreen section="budget" />);
    await fireEvent.press(screen.getByTestId("onboarding-next"));
    expect(await screen.findByTestId("onboarding-error")).toHaveTextContent(en.onboarding.errorOffline);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});
