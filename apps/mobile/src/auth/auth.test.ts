jest.mock("../lib/supabase", () => require("../data/testing/mocks").supabaseModule);

import { mockSupabase, resetMocks } from "../data/testing/mocks";
import { sendEmailCode, verifyEmailCode } from "./auth";

const anonSession = { user: { id: "u1", is_anonymous: true, email: "" } };

beforeEach(() => {
  resetMocks();
  mockSupabase.auth.updateUser.mockResolvedValue({ data: { user: {} }, error: null });
  mockSupabase.auth.signInWithOtp.mockResolvedValue({ data: {}, error: null });
  mockSupabase.auth.verifyOtp.mockResolvedValue({ data: { session: {} }, error: null });
});

describe("sendEmailCode", () => {
  it("upgrades an anonymous user with updateUser, passing the email and data.lang", async () => {
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: anonSession }, error: null });
    await sendEmailCode(" Ana@Example.com ", "cs");
    expect(mockSupabase.auth.updateUser).toHaveBeenCalledTimes(1);
    const [attrs] = mockSupabase.auth.updateUser.mock.calls[0] as unknown as [{ email: string; data: { lang: string } }];
    expect(attrs).toEqual({ email: "ana@example.com", data: { lang: "cs" } });
    expect(mockSupabase.auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("signs a signed-out user in with signInWithOtp and data.lang", async () => {
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await sendEmailCode("ana@example.com", "ru");
    expect(mockSupabase.auth.signInWithOtp).toHaveBeenCalledWith({
      email: "ana@example.com",
      options: { shouldCreateUser: true, data: { lang: "ru" } },
    });
    expect(mockSupabase.auth.updateUser).not.toHaveBeenCalled();
  });

  it("throws an ApiError carrying the auth error code", async () => {
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: anonSession }, error: null });
    mockSupabase.auth.updateUser.mockResolvedValue({ data: {}, error: { code: "email_exists", status: 422, message: "x" } });
    await expect(sendEmailCode("a@b.cz", "en")).rejects.toMatchObject({ name: "ApiError", code: "email_exists" });
  });
});

describe("verifyEmailCode", () => {
  it("uses type email_change when upgrading an anonymous user", async () => {
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: anonSession }, error: null });
    await verifyEmailCode("ana@example.com", " 123456 ");
    expect(mockSupabase.auth.verifyOtp).toHaveBeenCalledWith({ email: "ana@example.com", token: "123456", type: "email_change" });
  });

  it("uses type email for a signed-out user", async () => {
    mockSupabase.auth.getSession.mockResolvedValue({ data: { session: null }, error: null });
    await verifyEmailCode("ana@example.com", "654321");
    expect(mockSupabase.auth.verifyOtp).toHaveBeenCalledWith({ email: "ana@example.com", token: "654321", type: "email" });
  });
});
