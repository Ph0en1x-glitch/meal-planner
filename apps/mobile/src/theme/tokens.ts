/** Variant D design tokens. Values are verbatim from the plan's Global Constraints. */
export const tokens = {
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
} as const;

export type ColorToken = keyof typeof tokens;

/** Corner radii used in the mockups (18–27). */
export const radius = {
  sm: 18,
  md: 22,
  pill: 23,
  lg: 27,
} as const;

/** Bottom tab bar height in the mockups (`D-List` nav). */
export const navHeight = 84;

export { font } from "./typography";
