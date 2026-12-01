import { ApiError } from "../../data/errors";

const WRONG_CODE = new Set(["otp_expired", "otp_invalid", "invalid_otp", "invalid_credentials", "token_expired", "invalid_token"]);
const RATE_LIMIT = new Set(["over_email_send_rate_limit", "over_request_rate_limit", "too_many_requests"]);
const BAD_EMAIL = new Set(["email_address_invalid", "validation_failed", "email_address_not_authorized"]);

/** The i18n key for an error from sendEmailCode / verifyEmailCode. */
export function authErrorKey(err: unknown, step: "email" | "code"): string {
  const base = "family.account.errors.";
  if (!(err instanceof ApiError)) return `${base}generic`;
  if (err.code === "offline" || err.code === "network") return `${base}offline`;
  if (RATE_LIMIT.has(err.code) || err.status === 429) return `${base}rateLimit`;
  if (BAD_EMAIL.has(err.code)) return `${base}invalidEmail`;
  if (WRONG_CODE.has(err.code) || (step === "code" && (err.status === 401 || err.status === 403))) return `${base}wrongCode`;
  return `${base}generic`;
}

/** The i18n key for a failed accept_invite call (statuses are handled by the caller). */
export function joinErrorKey(err: unknown): string {
  const base = "family.join.errors.";
  if (!(err instanceof ApiError)) return `${base}generic`;
  if (err.code === "too_many_attempts") return `${base}tooManyAttempts`;
  if (err.code === "account_required") return "family.join.accountFirst";
  if (err.code === "offline" || err.code === "network") return `${base}offline`;
  return `${base}generic`;
}

export const isOfflineError = (err: unknown) => err instanceof ApiError && (err.code === "offline" || err.code === "network");

/** A loose check before sending a code; the server validates the address too. */
export const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s.trim());
