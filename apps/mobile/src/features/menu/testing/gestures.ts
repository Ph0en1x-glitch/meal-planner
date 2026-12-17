/**
 * Drives the gesture callbacks the mocked GestureDetector hands to its child (`testGesture`, see
 * `reanimatedMock`). Each helper plays a gesture's lifecycle the way gesture-handler would: a pan
 * that crosses its activation offset gets begin → activate → update → deactivate → finalize; a
 * touch that never activates it (a tap) only gets begin → finalize.
 */
import { act } from "@testing-library/react-native";

/** A rendered host element (only its props are read). */
type ReactTestInstance = { props: Record<string, unknown> };

type Callback = (e: Record<string, unknown>) => void;
type Config = Partial<Record<"onBegin" | "onActivate" | "onUpdate" | "onDeactivate" | "onFinalize", Callback>> & Record<string, unknown>;
type MockGesture = { type: string; config?: Config; gestures?: MockGesture[] };

function flatten(g: MockGesture | undefined): MockGesture[] {
  if (!g) return [];
  return g.gestures ? g.gestures.flatMap(flatten) : [g];
}

/** The single gestures under `el`'s detector (composed gestures flattened). */
export function gesturesOf(el: ReactTestInstance): MockGesture[] {
  return flatten(el.props.testGesture as MockGesture | undefined);
}

function find(el: ReactTestInstance, kind: "tap" | "panX" | "panY"): Config {
  const g = gesturesOf(el).find((x) =>
    kind === "tap" ? x.type === "tap"
      : x.type === "pan" && (kind === "panX" ? "activeOffsetX" in (x.config ?? {}) : "activeOffsetY" in (x.config ?? {})));
  if (!g?.config) throw new Error(`no ${kind} gesture on ${String(el.props.testID ?? "element")}`);
  return g.config;
}

const call = (cb: Callback | undefined, e: Record<string, unknown>) => cb?.({ handlerTag: 1, ...e });

/** A tap at (x, y) in the detector's coordinates. */
export async function tap(el: ReactTestInstance, x: number, y: number) {
  const c = find(el, "tap");
  const e = { x, y, absoluteX: x, absoluteY: y };
  await act(async () => {
    call(c.onBegin, e);
    call(c.onActivate, e);
    call(c.onDeactivate, { ...e, canceled: false });
    call(c.onFinalize, { ...e, canceled: false });
  });
}

/** A touch the pan saw but never activated on (what every tap looks like to the pan). */
export async function touchWithoutPan(el: ReactTestInstance, axis: "x" | "y" = "x") {
  const c = find(el, axis === "x" ? "panX" : "panY");
  await act(async () => {
    call(c.onBegin, { translationX: 0, translationY: 0 });
    call(c.onFinalize, { translationX: 0, translationY: 0, velocityX: 0, velocityY: 0, canceled: true });
  });
}

/** A pan along `axis` that activates and is released at `translation` with `velocity`. */
export async function pan(el: ReactTestInstance, axis: "x" | "y", translation: number, velocity = 0) {
  const c = find(el, axis === "x" ? "panX" : "panY");
  const e = axis === "x"
    ? { translationX: translation, translationY: 0, velocityX: velocity, velocityY: 0 }
    : { translationX: 0, translationY: translation, velocityX: 0, velocityY: velocity };
  await act(async () => {
    call(c.onBegin, { translationX: 0, translationY: 0 });
    call(c.onActivate, { translationX: 0, translationY: 0 });
    call(c.onUpdate, e);
    call(c.onDeactivate, { ...e, canceled: false });
    call(c.onFinalize, { ...e, canceled: false });
  });
}
