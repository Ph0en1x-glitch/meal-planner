/**
 * The plate "flight" from the home hero to the recipe screen's big plate.
 *
 * Reanimated's `sharedTransitionTag` needs the static feature flag ENABLE_SHARED_ELEMENT_TRANSITIONS,
 * which is compiled into the native binary (off in 4.7, so off in Expo Go). Instead the home screen
 * records where its plate is on screen when it is tapped, and the recipe screen animates its plate
 * from there into place. Navigation never waits for this: without a fresh record the recipe screen
 * just fades its plate in.
 */
export type Rect = { x: number; y: number; width: number; height: number };

/** A record older than this is stale (the tap did not lead to the recipe screen). */
export const FLIGHT_TTL_MS = 1500;

let pending: { recipeId: string; rect: Rect; at: number } | null = null;

/** Home: the tapped plate of `recipeId` is at `rect` (window coordinates). */
export function launchFlight(recipeId: string, rect: Rect, now = Date.now()): void {
  if (!(rect.width > 0 && rect.height > 0)) return;
  pending = { recipeId, rect, at: now };
}

function fresh(recipeId: string, now: number) {
  return pending && pending.recipeId === recipeId && now - pending.at <= FLIGHT_TTL_MS ? pending : null;
}

/** Whether a fresh flight for `recipeId` is waiting (the recipe screen hides its plate until it lands). */
export function hasFlight(recipeId: string, now = Date.now()): boolean {
  return fresh(recipeId, now) !== null;
}

/** Forget any pending flight (tests; sign-out). */
export function resetFlight(): void {
  pending = null;
}

/** The start rect of a fresh flight for `recipeId`, consumed (null when there is none). */
export function takeFlight(recipeId: string, now = Date.now()): Rect | null {
  const f = fresh(recipeId, now);
  pending = null;
  return f ? f.rect : null;
}

/**
 * The transform that puts a plate laid out at `to` over `from` (centre offset and scale).
 * Both rects must be in the same frame with the same origin: `from` is the home plate in window
 * coordinates (`measureInWindow`), `to` is the recipe plate relative to the recipe screen's root view
 * (`measureLayout`). The recipe screen is full-screen at the window's origin once shown, so the two
 * agree, and measuring against the root keeps `to` correct while a screen transition moves the screen.
 */
export function flightStart(from: Rect, to: Rect): { dx: number; dy: number; scale: number } {
  return {
    dx: from.x + from.width / 2 - (to.x + to.width / 2),
    dy: from.y + from.height / 2 - (to.y + to.height / 2),
    scale: to.width > 0 ? from.width / to.width : 1,
  };
}
