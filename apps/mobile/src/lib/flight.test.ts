import { flightStart, hasFlight, launchFlight, resetFlight, takeFlight } from "./flight";

afterEach(() => resetFlight());

describe("plate flight", () => {
  const rect = { x: 77, y: 300, width: 236, height: 236 };

  it("hands a fresh rect to the matching recipe once", () => {
    launchFlight("r1", rect, 1000);
    expect(hasFlight("r2", 1100)).toBe(false);
    expect(hasFlight("r1", 1100)).toBe(true);
    expect(takeFlight("r1", 1200)).toEqual(rect);
    expect(takeFlight("r1", 1200)).toBeNull();
  });

  it("drops a stale rect", () => {
    launchFlight("r1", rect, 1000);
    expect(takeFlight("r1", 5000)).toBeNull();
  });

  it("computes the start offset and scale between the two plates", () => {
    expect(flightStart(rect, { x: 75, y: 120, width: 240, height: 240 })).toEqual({ dx: 0, dy: 178, scale: 236 / 240 });
  });
});

describe("resetFlight", () => {
  it("forgets a pending flight", () => {
    launchFlight("r1", { x: 0, y: 0, width: 10, height: 10 }, 1000);
    resetFlight();
    expect(hasFlight("r1", 1001)).toBe(false);
  });
});
