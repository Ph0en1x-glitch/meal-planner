import { Pressable, StyleSheet } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useTranslation } from "../../i18n";
import { tokens } from "../../theme";

const HEART = "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z";

/** The round heart in the recipe header (`D-Recipe`): tomato on tomato-soft when a favourite, outlined on grey when not. */
export function FavoriteButton({ favorite, onToggle, disabled }: { favorite: boolean; onToggle: () => void; disabled?: boolean }) {
  const { t } = useTranslation();
  return (
    <Pressable
      testID="recipe-favorite"
      accessibilityRole="checkbox"
      accessibilityLabel={t(favorite ? "recipe.favorite.remove" : "recipe.favorite.add")}
      accessibilityState={{ checked: favorite, disabled }}
      disabled={disabled}
      onPress={onToggle}
      hitSlop={6}
      style={({ pressed }) => [styles.button, favorite && styles.on, pressed && { opacity: 0.75 }]}
    >
      <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
        <Path
          d={HEART}
          fill={favorite ? tokens.tomato : "none"}
          stroke={favorite ? tokens.tomato : tokens.ink}
          strokeWidth={favorite ? 0 : 2}
          strokeLinejoin="round"
        />
      </Svg>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 44, height: 44, borderRadius: 22, backgroundColor: tokens.chip, alignItems: "center", justifyContent: "center" },
  on: { backgroundColor: tokens.tomatoSoft },
});
