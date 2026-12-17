jest.mock("react-native-worklets", () => require("../menu/testing/reanimatedMock").workletsModule);
jest.mock("react-native-reanimated", () => require("../menu/testing/reanimatedMock").reanimatedModule);
// Join from the family tab with the real resetHouseholdData: old household state must not linger.
jest.mock("@react-native-async-storage/async-storage", () => require("../../data/testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../../data/testing/mocks").netInfoModule);
jest.mock("expo-localization", () => ({ getLocales: () => [{ languageTag: "en-US", languageCode: "en" }] }));
jest.mock("react-native-safe-area-context", () => require("react-native-safe-area-context/jest/mock").default);
jest.mock("../../lib/supabase", () => require("../../data/testing/mocks").supabaseModule);
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock("../../data/api/family", () => ({
  listMembers: jest.fn(),
  setMyName: jest.fn(async () => {}),
  createInvite: jest.fn(async () => "ABCD2345"),
  acceptInvite: jest.fn(async () => {
    const { resetHouseholdData } = require("../../data/reset");
    await resetHouseholdData();
    return { status: "joined", householdId: "h9" };
  }),
  leaveHousehold: jest.fn(),
  revokeInvites: jest.fn(),
  isSoleMember: jest.fn(async () => false),
}));
jest.mock("../../auth/auth", () => {
  const state = { status: "signedIn", userId: "u1", isAnonymous: false, email: "anna@example.com" };
  return { getAuthState: () => state, useAuth: () => state };
});
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
  useLocalSearchParams: () => ({}),
}));

import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { I18nextProvider } from "react-i18next";
import { View } from "react-native";

import { listMembers } from "../../data/api/family";
import { activeQueryClient, queryClientFor } from "../../data/queryClient";
import { resetMocks } from "../../data/testing/mocks";
import { i18n, initI18n } from "../../i18n";
import { FamilyScreen } from "./FamilyScreen";
import { JoinScreen } from "./JoinScreen";

// Unmount, then clear the app client (7-day gcTime timers would keep jest alive).
afterEach(async () => {
  await cleanup();
  activeQueryClient()?.client.clear();
});

it("after joining, the family tab drops the old invite code and refetches the members", async () => {
  resetMocks();
  await initI18n();
  await i18n.changeLanguage("en");
  const me = { userId: "u1", displayName: "Anna", isMe: true, joinedAt: "x" };
  const petr = { userId: "u2", displayName: "Petr", isMe: false, joinedAt: "x" };
  (listMembers as jest.Mock).mockResolvedValueOnce([me]).mockResolvedValue([me, petr]);
  const client = queryClientFor("u1"); // the app's active client, which resetHouseholdData resets
  await render(
    <QueryClientProvider client={client}>
      <I18nextProvider i18n={i18n}>
        <View>
          <FamilyScreen />
          <JoinScreen />
        </View>
      </I18nextProvider>
    </QueryClientProvider>,
  );
  await screen.findByTestId("avatar-u1");
  await fireEvent.press(screen.getByTestId("invite-create"));
  expect(await screen.findByTestId("invite-code")).toHaveTextContent(/ABCD\s?2345/);

  await fireEvent.changeText(screen.getByTestId("join-code"), "WXYZ6789");
  await fireEvent.press(screen.getByTestId("join-submit"));
  await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/menu"));

  await waitFor(() => expect(screen.queryByTestId("invite-code")).toBeNull());
  expect(await screen.findByTestId("avatar-u2")).toBeTruthy();
  expect(listMembers).toHaveBeenCalledTimes(2);
});
