jest.mock("../lib/supabase", () => require("../data/testing/mocks").supabaseModule);

import { mockSupabase, resetMocks } from "../data/testing/mocks";
import { sendEmailCode, verifyEmailCode } from "./auth";

const anonSession = { user: { id: "u1", is_anonymous: true, email: "" } };
const asAnonymous = () => mockSupabase.auth.getSession.mockResolvedValue({ data: { session: anonSession }, error: null });
const asSignedOut = () => mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });

beforeEach(() => {
  resetMocks();
  mockSupabase.auth.updateUser.mockResolvedValue({ data: { user: {} }, error: null });
  mockSupabase.auth.signInWithOtp.mockResolvedValue({ data: {}, error: null });
  mockSupabase.auth.verifyOtp.mockResolvedValue({ data: { session: {} }, error: null });
});

describe("upgrade (anonymous user keeps its id and data)", () => {
  it("sends with updateUser, passing the email and data.lang", async () => {
    asAnonymous();
    await sendEmailCode(" Ana@Example.com ", "cs", "upgrade");
    expect(mockSupabase.auth.updateUser).toHaveBeenCalledTimes(1);
    const [attrs] = mockSupabase.auth.updateUser.mock.calls[0] as unknown as [{ email: string; data: { lang: string } }];
    expect(attrs).toEqual({ email: "ana@example.com", data: { lang: "cs" } });
    expect(mockSupabase.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("verifies with type email_change", async () => {
    asAnonymous();
    await verifyEmailCode("ana@example.com", " 123456 ", "upgrade");
    expect(mockSupabase.auth.verifyOtp).toHaveBeenCalledWith({ email: "ana@example.com", token: "123456", type: "email_change" });
  });

  it("maps an existing account to ApiError('email_exists'), by code or by the legacy message", async () => {
    asAnonymous();
    mockSupabase.auth.updateUser.mockResolvedValueOnce({ data: {}, error: { code: "email_exists", status: 422, message: "x" } });
    await expect(sendEmailCode("a@b.cz", "en", "upgrade")).rejects.toMatchObject({ name: "ApiError", code: "email_exists" });
    mockSupabase.auth.updateUser.mockResolvedValueOnce({
      data: {},
      error: { status: 422, message: "A user with this email address has already been registered" },
    });
    await expect(sendEmailCode("a@b.cz", "en", "upgrade")).rejects.toMatchObject({ code: "email_exists" });
  });

  it("refuses to upgrade a user who is not anonymous", async () => {
    asSignedOut();
    await expect(sendEmailCode("a@b.cz", "en", "upgrade")).rejects.toMatchObject({ code: "not_anonymous" });
    expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
  });
});

describe("signIn (I already have an account)", () => {
  it("uses signInWithOtp and verifyOtp type email while an anonymous session exists, without signing out", async () => {
    asAnonymous();
    await sendEmailCode("ana@example.com", "ru", "signIn");
    expect(mockSupabase.auth.signInWithOtp).toHaveBeenCalledWith({
      email: "ana@example.com",
      options: { shouldCreateUser: true, data: { lang: "ru" } },
    });
    await verifyEmailCode("ana@example.com", "654321", "signIn");
    expect(mockSupabase.auth.verifyOtp).toHaveBeenCalledWith({ email: "ana@example.com", token: "654321", type: "email" });
    expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
    expect(mockSupabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("works for a signed-out user", async () => {
    asSignedOut();
    await sendEmailCode("ana@example.com", "en", "signIn");
    await verifyEmailCode("ana@example.com", "111111", "signIn");
    expect(mockSupabase.auth.verifyOtp).toHaveBeenCalledWith({ email: "ana@example.com", token: "111111", type: "email" });
  });
});
