import { useEffect, useState } from "react";
import { Image, type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import Animated from "react-native-reanimated";

import type { Recipe } from "../../data/api/catalog";
import { photoUrl } from "../../data/photos";
import { EmptyPlate } from "./EmptyPlate";

export type PlateRecipe = Pick<Recipe, "id" | "photoPath">;
export type PlateShadow = "hero" | "soft" | "none";

export type PlateProps = {
  /** The dish; null draws an empty plate. A recipe without a photo draws a plate with a food-coloured centre. */
  recipe: PlateRecipe | null;
  /** Diameter in points. */
  size: number;
  /** Which photo rendition to load (default: `full` above 160 pt, else `thumb`). */
  photo?: "thumb" | "full";
  /** hero: the big `D-Home` plate shadow; soft: side and mini plates; none. */
  shadow?: PlateShadow;
  testID?: string;
  style?: StyleProp<ViewStyle>;
};

/** The shared-transition tag of a recipe's plate (home → recipe screen). */
export const plateTag = (recipeId: string) => `plate-${recipeId}`;

/**
 * A round plate seen from above: the recipe's transparent photo (the app draws the shadow), or a
 * drawn plate when there is no photo or it fails to load. Exposes
 * `sharedTransitionTag={`plate-${recipeId}`}` so the recipe screen can fly it into its big plate.
 */
export function Plate({ recipe, size, photo, shadow = "soft", testID, style }: PlateProps) {
  const uri = recipe ? photoUrl(recipe.photoPath, photo ?? (size > 160 ? "full" : "thumb")) : null;
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  useEffect(() => setState("loading"), [uri]);
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <Animated.View
      testID={testID}
      sharedTransitionTag={recipe ? plateTag(recipe.id) : undefined}
      style={[round, shadow !== "none" && { boxShadow: shadowFor(size, shadow) }, style]}
    >
      {!uri || state !== "loaded" ? (
        <EmptyPlate size={size} variant={recipe ? "food" : "empty"} style={StyleSheet.absoluteFill} />
      ) : null}
      {uri && state !== "failed" ? (
        <Image
          key={uri}
          source={{ uri }}
          style={[round, state !== "loaded" && styles.hidden]}
          onLoad={() => setState("loaded")}
          onError={() => setState("failed")}
          accessibilityIgnoresInvertColors
        />
      ) : null}
    </Animated.View>
  );
}

/**
 * `D-Home` shadows: 0 22 44 / .18 on the 236 hero; soft ones run from 0 4 10 / .12 (38 mini plates)
 * to 0 14 30 / .12 (150 side plates).
 */
function shadowFor(size: number, kind: Exclude<PlateShadow, "none">): string {
  if (kind === "hero") {
    const k = size / 236;
    return `0px ${Math.round(22 * k)}px ${Math.round(44 * k)}px rgba(40, 60, 20, 0.18)`;
  }
  const t = Math.min(1, Math.max(0, (size - 38) / 112));
  return `0px ${Math.round(4 + 10 * t)}px ${Math.round(10 + 20 * t)}px rgba(40, 60, 20, 0.12)`;
}

const styles = StyleSheet.create({ hidden: { opacity: 0 } });
