import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import type { PantryItem } from "../data/api/pantry";
import type { Language } from "../i18n";
import { useTranslation } from "../i18n";
import { font, tokens } from "../theme";

const SHOWN = 3;

/** Pantry product names for the banner, lower-cased and sorted in the UI language. */
export function pantryNames(items: readonly PantryItem[], lang: Language): string[] {
  return items
    .map((i) => (i.product?.name[lang] ?? i.productId).toLocaleLowerCase(lang))
    .sort((a, b) => a.localeCompare(b, lang));
}

/**
 * The "Есть дома" strip (`D-List`), shared by the menu and the list: what is at home, and a tap (on
 * the strip or on "Изменить") opens the pantry tab. `names` null while the pantry is loading.
 */
export function PantryBanner({ names, onPress }: { names: readonly string[] | null; onPress: () => void }) {
  const { t } = useTranslation();
  const list = names ?? [];
  const text =
    list.length > 0
      ? list.slice(0, SHOWN).join(", ") + (list.length > SHOWN ? ` +${list.length - SHOWN}` : "")
      : t("menu.pantry.none");
  return (
    <Pressable
      testID="pantry-banner"
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`${t("menu.pantry.title")}: ${text}. ${t("list.pantryEdit")}`}
      style={({ pressed }) => [styles.banner, pressed && { backgroundColor: tokens.line }]}
    >
      <View style={styles.icon}>
        <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
          <Path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" fill="none" stroke={tokens.olive} strokeWidth={2.1} strokeLinejoin="round" />
        </Svg>
      </View>
      <View style={styles.texts}>
        <Text style={styles.title}>{t("menu.pantry.title")}</Text>
        <Text testID="pantry-banner-text" style={styles.text} numberOfLines={2}>
          {text}
        </Text>
      </View>
      <Text testID="pantry-edit" style={styles.edit}>
        {t("list.pantryEdit")}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: tokens.chip,
    borderRadius: 18,
    paddingVertical: 12,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 48,
  },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: tokens.bg, alignItems: "center", justifyContent: "center" },
  texts: { flex: 1, gap: 1 },
  title: { fontFamily: font.bodyExtraBold, fontSize: 14, color: tokens.ink },
  text: { fontFamily: font.body, fontSize: 13, color: tokens.muted },
  edit: { fontFamily: font.bodyExtraBold, fontSize: 14, color: tokens.olive },
});
