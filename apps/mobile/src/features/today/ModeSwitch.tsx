import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import type { MenuMode } from "./menuMode";

const MODES: readonly MenuMode[] = ["week", "today"];

/** «Неделя | Сегодня»: a two-segment pill on the chip grey, the chosen one white and raised. */
export function ModeSwitch({ mode, onChange }: { mode: MenuMode | null; onChange: (m: MenuMode) => void }) {
  const { t } = useTranslation();
  return (
    <View style={styles.track} accessibilityRole="tablist" accessibilityLabel={t("today.switch.label")} testID="menu-mode">
      {MODES.map((m) => {
        const on = mode === m;
        return (
          <Pressable
            key={m}
            testID={`menu-mode-${m}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(m)}
            style={[styles.segment, on && styles.on]}
          >
            <Text style={[styles.label, on && styles.labelOn]}>{t(`today.switch.${m}`)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: "row", backgroundColor: tokens.chip, borderRadius: 22, padding: 4, gap: 4 },
  segment: { flex: 1, minHeight: 40, borderRadius: 18, alignItems: "center", justifyContent: "center", paddingHorizontal: 12 },
  on: { backgroundColor: tokens.bg, boxShadow: "0px 2px 8px rgba(40, 60, 20, 0.12)" },
  label: { fontFamily: font.bodyBold, fontSize: 15, color: tokens.muted },
  labelOn: { fontFamily: font.bodyExtraBold, color: tokens.ink },
});
