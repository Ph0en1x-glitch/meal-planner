import { expect, it } from "vitest";
import { buildPrompt } from "../src/prompt.js";

it("fills the template exactly", () => {
  expect(buildPrompt("lentil soup")).toBe(
    "Overhead top-down food photograph of lentil soup, served in a single round white ceramic plate centered on a pure white background, soft natural daylight from the top left, gentle soft shadow under the plate, appetizing, realistic home-cooked look, no text, no hands, no cutlery, no props",
  );
});
it("does not interpret $ patterns in the description", () => {
  expect(buildPrompt("a $& b")).toContain("photograph of a $& b,");
});
