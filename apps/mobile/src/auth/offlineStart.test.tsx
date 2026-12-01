// Offline cold start with an expired access token: auth-js fails the refresh and emits
// INITIAL_SESSION(null), but the session is still in storage. The app must stay signed in.
jest.mock("@react-native-async-storage/async-storage", () => require("../data/testing/mocks").asyncStorageModule);
jest.mock("@react-native-community/netinfo", () => require("../data/testing/mocks").netInfoModule);
jest.mock("../lib/supabase", () => require("../data/testing/mocks").supabaseModule);

import { dehydrate, QueryClient, useQuery } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";

import { ApiError } from "../data/errors";
import { activeQueryClient, CACHE_BUSTER, cacheKey, queryKeys } from "../data/queryClient";
import { mockState, mockSupabase, resetMocks, TEST_AUTH_STORAGE_KEY } from "../data/testing/mocks";
import { onboardingDoneKey, resetOnboardingFlagForTests, useOnboardingDone } from "../features/profile/onboardingFlag";
import { gateRedirect } from "../features/profile/routeGate";
import { authStateForEvent, resetAuthStateForTests, useAuth } from "./auth";
import { AuthProvider } from "./AuthProvider";

type Callback = (event: string, session: unknown) => void;
let emit: Callback = () => {};

const storedSession = {
  access_token: "expired",
  refresh_token: "r1",
  expires_at: 1,
  user: { id: "u1", is_anonymous: false, email: "anna@example.com" },
};

function persistCache(userId: string, plan: unknown) {
  const qc = new QueryClient();
  qc.setQueryData(queryKeys.plan(), plan);
  const payload = { buster: CACHE_BUSTER, timestamp: Date.now(), clientState: dehydrate(qc) };
  mockState.storage.set(cacheKey(userId), JSON.stringify(payload));
  qc.clear();
}

function Probe() {
  const auth = useAuth();
  const done = useOnboardingDone();
  const plan = useQuery({
    queryKey: queryKeys.plan(),
    queryFn: async (): Promise<{ id: string } | null> => {
      throw new ApiError("offline", 0);
    },
    retry: false,
  });
  return (
    <>
      <Text testID="auth">{auth.status === "signedIn" ? `in:${auth.userId}:${auth.email}` : auth.status}</Text>
      <Text testID="flag">{String(done)}</Text>
      <Text testID="gate">{String(gateRedirect(auth, done, ["(tabs)", "menu"]))}</Text>
      <Text testID="plan">{plan.data?.id ?? "none"}</Text>
    </>
  );
}

beforeEach(() => {
  resetMocks();
  resetAuthStateForTests();
  resetOnboardingFlagForTests();
  mockSupabase.auth.onAuthStateChange.mockImplementation(((cb: Callback) => {
    emit = cb;
    return { data: { subscription: { unsubscribe: jest.fn() } } };
  }) as never);
});

// Unmount, then clear the app client (7-day gcTime timers would keep jest alive).
const clients = new Set<QueryClient>();
beforeEach(() => {
  const qc = require("../data/queryClient") as typeof import("../data/queryClient");
  const real = qc.queryClientFor;
  jest.spyOn(qc, "queryClientFor").mockImplementation((id) => {
    const c = real(id);
    clients.add(c);
    return c;
  });
});
afterEach(async () => {
  await cleanup();
  activeQueryClient()?.client.clear();
  clients.forEach((c) => c.clear());
  clients.clear();
  jest.restoreAllMocks();
});

it("stays signed in with the stored user, keeps the flag and shows the cached menu", async () => {
  mockState.storage.set(TEST_AUTH_STORAGE_KEY, JSON.stringify(storedSession));
  mockState.storage.set(onboardingDoneKey("u1"), "1");
  persistCache("u1", { id: "plan-cached" });

  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await act(async () => emit("INITIAL_SESSION", null));

  expect(await screen.findByText("in:u1:anna@example.com")).toBeTruthy();
  expect(await screen.findByText("plan-cached")).toBeTruthy();
  expect(screen.getByTestId("flag")).toHaveTextContent("true");
  expect(screen.getByTestId("gate")).toHaveTextContent("null"); // no redirect to onboarding
  expect(mockState.storage.get(onboardingDoneKey("u1"))).toBe("1");
});

it("an explicit SIGNED_OUT signs the user out even though a session was stored", async () => {
  mockState.storage.set(TEST_AUTH_STORAGE_KEY, JSON.stringify(storedSession));
  await render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
  await act(async () => emit("INITIAL_SESSION", null));
  expect(await screen.findByText("in:u1:anna@example.com")).toBeTruthy();

  await act(async () => emit("SIGNED_OUT", null));

  expect(await screen.findByText("signedOut")).toBeTruthy();
  expect(screen.getByTestId("gate")).toHaveTextContent("/onboarding");
});

describe("authStateForEvent", () => {
  it("maps INITIAL_SESSION(null) with empty storage to signedOut", async () => {
    expect(await authStateForEvent("INITIAL_SESSION", null)).toEqual({ status: "signedOut" });
  });

  it("uses the stored user's isAnonymous and email", async () => {
    mockState.storage.set(TEST_AUTH_STORAGE_KEY, JSON.stringify({ ...storedSession, user: { id: "u2", is_anonymous: true } }));
    expect(await authStateForEvent("INITIAL_SESSION", null)).toEqual({
      status: "signedIn",
      userId: "u2",
      isAnonymous: true,
      email: null,
    });
  });

  it("ignores unreadable storage", async () => {
    mockState.storage.set(TEST_AUTH_STORAGE_KEY, "{not json");
    expect(await authStateForEvent("TOKEN_REFRESHED", null)).toEqual({ status: "signedOut" });
  });

  it("prefers the session from the event", async () => {
    const s = { user: { id: "u3", is_anonymous: false, email: "x@y.cz" } };
    expect(await authStateForEvent("SIGNED_IN", s as never)).toMatchObject({ userId: "u3", email: "x@y.cz" });
  });
});
