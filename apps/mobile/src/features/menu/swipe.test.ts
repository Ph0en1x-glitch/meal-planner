import { releaseTarget } from "./swipe";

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
