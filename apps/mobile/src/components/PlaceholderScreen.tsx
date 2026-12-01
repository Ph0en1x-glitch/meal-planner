import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTranslation } from "../i18n";
import { font, tokens } from "../theme";

/** Temporary tab content until the feature tasks land. Mockup header: 52 top, 20 sides, 25px Unbounded. */
export function PlaceholderScreen({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.screen, { paddingTop: Math.max(52, insets.top + 12) }]}>
      <Text style={styles.title} accessibilityRole="header">
        {t(titleKey)}
      </Text>
      <Text style={styles.body}>{t("common.comingSoon")}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: tokens.bg, paddingHorizontal: 20, gap: 14 },
  title: { fontFamily: font.headingBold, fontSize: 25, color: tokens.ink },
  body: { fontFamily: font.body, fontSize: 15, color: tokens.muted },
});
