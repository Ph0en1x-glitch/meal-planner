import { Unbounded_600SemiBold } from "@expo-google-fonts/unbounded/600SemiBold";
import { Unbounded_700Bold } from "@expo-google-fonts/unbounded/700Bold";
import { Manrope_400Regular } from "@expo-google-fonts/manrope/400Regular";
import { Manrope_500Medium } from "@expo-google-fonts/manrope/500Medium";
import { Manrope_600SemiBold } from "@expo-google-fonts/manrope/600SemiBold";
import { Manrope_700Bold } from "@expo-google-fonts/manrope/700Bold";
import { Manrope_800ExtraBold } from "@expo-google-fonts/manrope/800ExtraBold";

/**
 * Font family names as registered with expo-font. In React Native each weight is its own
 * family, so pick the family instead of setting `fontWeight`.
 * Headings: Unbounded 600/700. Body: Manrope 400–800.
 */
export const font = {
  heading: "Unbounded_600SemiBold",
  headingBold: "Unbounded_700Bold",
  body: "Manrope_400Regular",
  bodyMedium: "Manrope_500Medium",
  bodySemiBold: "Manrope_600SemiBold",
  bodyBold: "Manrope_700Bold",
  bodyExtraBold: "Manrope_800ExtraBold",
} as const;

/** The map passed to `useFonts` in the root layout. Keys must equal the names in `font`. */
export const fontAssets = {
  [font.heading]: Unbounded_600SemiBold,
  [font.headingBold]: Unbounded_700Bold,
  [font.body]: Manrope_400Regular,
  [font.bodyMedium]: Manrope_500Medium,
  [font.bodySemiBold]: Manrope_600SemiBold,
  [font.bodyBold]: Manrope_700Bold,
  [font.bodyExtraBold]: Manrope_800ExtraBold,
};
