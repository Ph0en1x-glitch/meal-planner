import { gateRedirect } from "./routeGate";

const signedIn = { status: "signedIn", userId: "u1", isAnonymous: true, email: null } as const;
const signedOut = { status: "signedOut" } as const;

describe("gateRedirect", () => {
  it("waits while auth or the onboarding flag is loading", () => {
    expect(gateRedirect({ status: "loading" }, false, ["(tabs)", "menu"])).toBeNull();
    expect(gateRedirect(signedIn, null, ["(tabs)", "menu"])).toBeNull();
  });

  it("sends signed-out users to onboarding", () => {
    expect(gateRedirect(signedOut, true, ["(tabs)", "menu"])).toBe("/onboarding");
    expect(gateRedirect(signedOut, true, [])).toBe("/onboarding");
  });

  it("sends users who have not finished onboarding to onboarding", () => {
    expect(gateRedirect(signedIn, false, ["(tabs)", "list"])).toBe("/onboarding");
  });

  it("leaves users inside onboarding or on family/join alone", () => {
    expect(gateRedirect(signedOut, false, ["onboarding"])).toBeNull();
    expect(gateRedirect(signedIn, false, ["onboarding", "meals"])).toBeNull();
    expect(gateRedirect(signedOut, false, ["family", "join"])).toBeNull();
  });

  it("sends onboarded users away from onboarding to the tabs", () => {
    expect(gateRedirect(signedIn, true, ["onboarding"])).toBe("/menu");
    expect(gateRedirect(signedIn, true, ["(tabs)", "menu"])).toBeNull();
    expect(gateRedirect(signedIn, true, ["family", "join"])).toBeNull();
  });
});
