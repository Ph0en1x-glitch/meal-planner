export const PROMPT_TEMPLATE =
  "Overhead top-down food photograph of {description}, served in a single round white ceramic plate centered on a pure white background, soft natural daylight from the top left, gentle soft shadow under the plate, appetizing, realistic home-cooked look, no text, no hands, no cutlery, no props";

export function buildPrompt(description: string): string {
  return PROMPT_TEMPLATE.replace("{description}", () => description);
}
