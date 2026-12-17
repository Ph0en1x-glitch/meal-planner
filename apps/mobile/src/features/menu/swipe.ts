/**
 * The hero plate's geometry and feel, shared by the week carousel (PlateHero) and the dish of the
 * day (TodayPlate): a 300-high stage around a 236 plate (`D-Home`).
 */
export const HERO_HEIGHT = 300;
export const PLATE_SIZE = 236;
export const SPRING = { damping: 18, stiffness: 170, mass: 0.9 } as const;
/** A tap may move this far (pt); more is a pan or a scroll, never a tap (Android: a swipe must not open the recipe). */
export const TAP_MAX_DISTANCE = 10;
/** How long «Вернуть» stays up after a replace or reroll, and a hint or error stays up. */
export const UNDO_MS = 6000;
export const MESSAGE_MS = 3500;

/**
 * The pull-down's hitSlop: only a pull that starts on the centre plate counts, so one on the side
 * plates or the stage's corners scrolls the page.
 */
export function plateHitSlop(width: number) {
  const side = -(width / 2 - PLATE_SIZE / 2);
  const band = -(HERO_HEIGHT - PLATE_SIZE) / 2;
  return { left: side, right: side, top: band, bottom: band };
}

/** How far (share of a step) or how fast (pt/s) a release must go to move to the neighbour. */
export const STEP_THRESHOLD = 0.25;
export const VELOCITY_THRESHOLD = 600;

/**
 * Where a released swipe settles: `base` is the slot it started on, `moved` how far the carousel was
 * dragged (in slots; positive = towards the next slot), `velocityX` the finger's speed (pt/s;
 * negative = leftwards = towards the next slot). A fast flick decides the direction, even against
 * the drag; otherwise a quarter step does. One step at most, clamped to `0..count-1`.
 */
export function releaseTarget(base: number, moved: number, velocityX: number, count: number): number {
  "worklet";
  let to = base;
  if (velocityX < -VELOCITY_THRESHOLD) to = base + 1;
  else if (velocityX > VELOCITY_THRESHOLD) to = base - 1;
  else if (moved > STEP_THRESHOLD) to = base + 1;
  else if (moved < -STEP_THRESHOLD) to = base - 1;
  return Math.min(Math.max(count - 1, 0), Math.max(0, to));
}

/**
 * A tap that lands this soon after a pan that really moved the plate is dropped (a finger lifting
 * off a flick can register as a tap on some devices). Only pans that activated count: a plain tap
 * also ends the pans (finalize without activation), and counting those swallowed every tap on
 * Android, where the tap arrives after the pan's finalize.
 */
export const TAP_AFTER_PAN_MS = 300;

export function tapAllowed(lastPanEnd: number | null, now: number): boolean {
  return lastPanEnd === null || now - lastPanEnd >= TAP_AFTER_PAN_MS;
}

/** Whether (x, y), in stage coordinates, is on the centre plate (a circle of `plate` centred on the stage). */
export function hitsPlate(x: number, y: number, width: number, plate: number, height: number): boolean {
  "worklet";
  const dx = x - width / 2;
  const dy = y - height / 2;
  const r = plate / 2;
  return dx * dx + dy * dy <= r * r;
}

/** How far (pt) or how fast (pt/s) a downward pull must go to replace the dish. */
export const DOWN_THRESHOLD = 90;
export const DOWN_VELOCITY = 800;

/** Whether a released downward pull counts as "replace" (a fast flick down wins over a short pull). */
export function releaseDown(translationY: number, velocityY: number): boolean {
  "worklet";
  if (velocityY < -DOWN_VELOCITY) return false;
  return translationY >= DOWN_THRESHOLD || velocityY > DOWN_VELOCITY;
}

export type SwipeDownAction = "replace" | "leftover" | "empty" | "offline" | "none";

/**
 * What a swipe down on the plate does: a cook or a quick meal is replaced (a cook's leftovers
 * follow it on the server), and only online. A leftover or empty slot springs back with a hint.
 */
export function swipeDownAction(slot: { kind: string; recipeId: string | null } | null | undefined, online: boolean): SwipeDownAction {
  if (!slot) return "none";
  if (slot.kind === "leftover" && slot.recipeId) return "leftover";
  if ((slot.kind !== "cook" && slot.kind !== "quick") || !slot.recipeId) return "empty";
  return online ? "replace" : "offline";
}
