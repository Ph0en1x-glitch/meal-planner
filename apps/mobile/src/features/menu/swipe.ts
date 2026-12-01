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
