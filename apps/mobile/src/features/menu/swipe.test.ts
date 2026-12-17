import { DOWN_THRESHOLD, DOWN_VELOCITY, hitsPlate, releaseDown, releaseTarget, swipeDownAction, TAP_AFTER_PAN_MS, tapAllowed } from "./swipe";

describe("releaseTarget", () => {
  it("stays put under the distance threshold with a slow release", () => {
    expect(releaseTarget(3, 0.2, 0, 7)).toBe(3);
    expect(releaseTarget(3, -0.2, 100, 7)).toBe(3);
  });
  it("moves one step past a quarter step", () => {
    expect(releaseTarget(3, 0.3, 0, 7)).toBe(4);
    expect(releaseTarget(3, -0.3, 0, 7)).toBe(2);
  });
  it("moves on a fast flick even when the drag is short", () => {
    expect(releaseTarget(3, 0.05, -800, 7)).toBe(4);
    expect(releaseTarget(3, -0.05, 800, 7)).toBe(2);
  });
  it("lets a fast flick opposite to the drag win", () => {
    expect(releaseTarget(3, 0.4, 900, 7)).toBe(2);
    expect(releaseTarget(3, -0.4, -900, 7)).toBe(4);
  });
  it("stops at the ends", () => {
    expect(releaseTarget(0, -0.5, 0, 7)).toBe(0);
    expect(releaseTarget(6, 0.5, -900, 7)).toBe(6);
    expect(releaseTarget(0, 0.9, 0, 1)).toBe(0);
  });
});

describe("tapAllowed", () => {
  it("allows a tap when no pan has ended", () => {
    expect(tapAllowed(null, 1_000)).toBe(true);
  });
  it("rejects a tap right after a pan that actually moved the plate", () => {
    expect(tapAllowed(1_000, 1_000 + TAP_AFTER_PAN_MS - 1)).toBe(false);
  });
  it("allows a tap once the guard window has passed", () => {
    expect(tapAllowed(1_000, 1_000 + TAP_AFTER_PAN_MS)).toBe(true);
  });
});

describe("hitsPlate", () => {
  // A 390-wide stage: the plate's centre is at (195, 150), radius PLATE_SIZE / 2.
  it("accepts a touch on the centre plate", () => {
    expect(hitsPlate(195, 150, 390, 236, 300)).toBe(true);
    expect(hitsPlate(195 + 110, 150, 390, 236, 300)).toBe(true);
  });
  it("rejects a touch on a side plate or the stage corners", () => {
    expect(hitsPlate(20, 150, 390, 236, 300)).toBe(false);
    expect(hitsPlate(195 + 100, 150 + 100, 390, 236, 300)).toBe(false);
  });
});

describe("swipeDownAction", () => {
  const cook = { kind: "cook" as const, recipeId: "r1" };
  it("replaces a cook when online", () => {
    expect(swipeDownAction(cook, true)).toBe("replace");
  });
  it("is blocked offline", () => {
    expect(swipeDownAction(cook, false)).toBe("offline");
  });
  it("replaces a quick meal like a cook", () => {
    expect(swipeDownAction({ kind: "quick", recipeId: "r1" }, true)).toBe("replace");
    expect(swipeDownAction({ kind: "quick", recipeId: "r1" }, false)).toBe("offline");
  });
  it("hints for leftovers and empty slots", () => {
    expect(swipeDownAction({ kind: "leftover", recipeId: "r1" }, true)).toBe("leftover");
    expect(swipeDownAction({ kind: "empty", recipeId: null }, true)).toBe("empty");
    expect(swipeDownAction({ kind: "leftover", recipeId: "r1" }, false)).toBe("leftover");
    expect(swipeDownAction({ kind: "cook", recipeId: null }, true)).toBe("empty");
  });
  it("does nothing without a slot", () => {
    expect(swipeDownAction(null, true)).toBe("none");
  });
});

describe("releaseDown", () => {
  it("needs a long enough pull or a fast flick down", () => {
    expect(releaseDown(DOWN_THRESHOLD - 1, 0)).toBe(false);
    expect(releaseDown(DOWN_THRESHOLD, 0)).toBe(true);
    expect(releaseDown(30, DOWN_VELOCITY + 1)).toBe(true);
    expect(releaseDown(DOWN_THRESHOLD + 40, -DOWN_VELOCITY - 1)).toBe(false);
  });
});
