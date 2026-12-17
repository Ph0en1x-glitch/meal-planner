/** Errors surfaced by the data layer. `code` is the server's token where there is one. */
export type ApiErrorCode =
  | "offline" // the device is offline; nothing was sent
  | "network" // the request could not reach the server
  | "bad_request" | "not_replaceable" | "plan_outdated" | "plan_not_found" | "not_found" | "no_household"
  | "not_eligible" // replace/today_reroll with a recipeId that no longer fits
  | "no_recipes" // today_pick/today_reroll: no recipe of the meal passes the allergens and kid mode
  | "unauthorized" | "method_not_allowed" | "internal"
  | "not_authenticated" | "account_required" | "too_many_attempts"
  | (string & {}); // auth error codes (email_exists, otp_expired, over_email_send_rate_limit, ...) and Postgres codes

export class ApiError extends Error {
  override name = "ApiError";
  constructor(
    public readonly code: ApiErrorCode,
    /** HTTP status when known; 0 for a network failure. */
    public readonly status?: number,
    message?: string,
  ) {
    super(message ?? code);
  }
}

type PostgrestLikeError = { code?: string; message?: string } | null | undefined;

const NETWORK_MESSAGE = /network request failed|failed to fetch|fetch failed|networkerror|load failed/i;

/** Map a supabase-js PostgREST/RPC `{ error, status }` to an ApiError. */
export function fromPostgrest(error: PostgrestLikeError, status?: number): ApiError {
  const message = error?.message ?? "";
  if (status === 0 || NETWORK_MESSAGE.test(message)) return new ApiError("network", 0, message);
  // RPCs raise their token as the exception message (SQLSTATE P0001), see docs/backend.md "RPCs".
  if (error?.code === "P0001" && /^[a-z_]+$/.test(message)) return new ApiError(message, status ?? 400);
  return new ApiError(error?.code || "internal", status, message || undefined);
}

type FunctionsLikeError = { name?: string; message?: string; context?: { status?: number; json?: () => Promise<unknown> } };

/**
 * Map a supabase-js `functions.invoke` error to an ApiError: an HTTP error carries the function's
 * `{ error: <token>, message? }` body; a fetch or relay failure is `network`.
 */
export async function fromFunctionsError(error: FunctionsLikeError): Promise<ApiError> {
  if (error.name === "FunctionsHttpError" && error.context) {
    const status = error.context.status;
    let code = "internal";
    try {
      const body = (await error.context.json?.()) as { error?: unknown; message?: unknown } | undefined;
      if (typeof body?.error === "string") code = body.error;
      return new ApiError(code, status, typeof body?.message === "string" ? body.message : undefined);
    } catch {
      return new ApiError(code, status);
    }
  }
  if (error.name === "FunctionsFetchError" || error.name === "FunctionsRelayError") {
    return new ApiError("network", 0, error.message);
  }
  return new ApiError("internal", undefined, error.message);
}

/** Should a queued write be retried later (true) or is it permanently rejected (false)? */
export function isRetryable(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  const s = err.status;
  if (s === undefined || s === 0 || s >= 500) return true;
  return s === 401 || s === 408 || s === 429;
}
