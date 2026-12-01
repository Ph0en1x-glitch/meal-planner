import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { Icon } from "../../components/Icon";

/** "Есть дома" banner (`D-List` pantry strip style): what is at home, tap to open the pantry tab. */
export function PantryBanner({ count, onPress }: { count: number | null; onPress: () => void }) {
  const { t } = useTranslation();
  const text = count ? t("menu.pantry.some", { count }) : t("menu.pantry.none");
  return (
    <Pressable
      testID="pantry-banner"
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={`${t("menu.pantry.title")}. ${text}`}
      style={({ pressed }) => [styles.banner, pressed && { backgroundColor: tokens.line }]}
    >
      <View style={styles.icon}>
        <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
          <Path d="M4 11l8-6 8 6v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" fill="none" stroke={tokens.olive} strokeWidth={2.1} strokeLinejoin="round" />
        </Svg>
      </View>
      <View style={styles.texts}>
        <Text style={styles.title}>{t("menu.pantry.title")}</Text>
        <Text style={styles.text}>{text}</Text>
      </View>
      <View style={styles.chevron}>
        <Icon name="back" color={tokens.muted} size={18} />
      </View>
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
  },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: tokens.bg, alignItems: "center", justifyContent: "center" },
  texts: { flex: 1, gap: 1 },
  title: { fontFamily: font.bodyExtraBold, fontSize: 14, color: tokens.ink },
  text: { fontFamily: font.body, fontSize: 13, color: tokens.muted },
  chevron: { transform: [{ rotate: "180deg" }] },
});
