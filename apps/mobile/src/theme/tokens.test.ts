import { tokens, font, radius, navHeight } from "./tokens";

describe("design tokens (variant D)", () => {
  it("match the Global Constraints table exactly", () => {
    expect(tokens).toEqual({
      bg: "#FFFFFF",
      ink: "#1D2618",
      muted: "#5B6654",
      olive: "#4E7A26",
      oliveDark: "#3B5E1C",
      oliveSoft: "#EEF4E6",
      tomato: "#D9480F",
      tomatoSoft: "#FDE8DF",
      tomatoInk: "#9A3412",
      line: "#E3E8DE",
      chip: "#F4F5F2",
      plateFood: "#F1E3CC",
    });
  });

  it("names the heading and body font families", () => {
    expect(font.heading).toMatch(/^Unbounded_/);
    expect(font.headingBold).toMatch(/^Unbounded_/);
    expect(font.body).toMatch(/^Manrope_/);
    expect(font.bodyExtraBold).toMatch(/^Manrope_/);
  });

  it("keeps radii in 18–27 and the nav 84 high", () => {
    for (const r of Object.values(radius)) {
      expect(r).toBeGreaterThanOrEqual(18);
      expect(r).toBeLessThanOrEqual(27);
    }
    expect(navHeight).toBe(84);
  });
});
