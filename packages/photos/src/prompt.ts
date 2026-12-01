export const PROMPT_TEMPLATE =
  "Overhead top-down food photograph of {description}, served in a single round white ceramic plate centered on a plain solid flat medium blue background (#3B6EA5), the whole plate fully visible with generous blue margin on all sides, soft natural daylight from the top left, gentle soft shadow under the plate, appetizing, realistic home-cooked look, everything on the plate, nothing outside the plate, no text, no hands, no cutlery, no props";

export function buildPrompt(description: string): string {
  return PROMPT_TEMPLATE.replace("{description}", () => description);
}
