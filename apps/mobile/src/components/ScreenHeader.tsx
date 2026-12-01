import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useTranslation } from "../i18n";
import { font, tokens } from "../theme";
import { Icon } from "./Icon";

export type ScreenHeaderProps = {
  title?: string;
  subtitle?: string;
  /** Small muted line above the title (e.g. a date or "Step 2 of 5"). */
  eyebrow?: string;
  /** Shows the round grey back button (`D-Recipe`) when given. */
  onBack?: () => void;
  /** Content on the right of the top row (avatars, a text link, an icon button). */
  right?: ReactNode;
  /** Title size: 25 for screens (`D-Home`, `D-List`), 22 for detail screens (`D-Recipe`). */
  size?: "screen" | "detail";
};

/** Top of a screen: an optional row with back / right actions, then eyebrow, Unbounded title and subtitle. */
export function ScreenHeader({ title, subtitle, eyebrow, onBack, right, size = "screen" }: ScreenHeaderProps) {
  const { t } = useTranslation();
  const hasRow = onBack !== undefined || right !== undefined;
  return (
    <View style={styles.wrap}>
      {hasRow ? (
        <View style={styles.row}>
          {onBack ? (
            <Pressable
              testID="header-back"
              accessibilityRole="button"
              accessibilityLabel={t("common.back")}
              onPress={onBack}
              hitSlop={6}
              style={({ pressed }) => [styles.back, pressed && { backgroundColor: tokens.line }]}
            >
              <Icon name="back" color={tokens.ink} size={22} />
            </Pressable>
          ) : (
            <View />
          )}
          {right ?? null}
        </View>
      ) : null}
      {eyebrow ? <Text style={styles.eyebrow}>{eyebrow}</Text> : null}
      {title ? (
        <Text accessibilityRole="header" style={[styles.title, size === "detail" && styles.titleDetail]}>
          {title}
        </Text>
      ) : null}
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

/** A text action for the header's right slot (e.g. "Skip"). */
export function HeaderLink({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} hitSlop={10} style={styles.link}>
      <Text style={styles.linkText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 44 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: tokens.chip, alignItems: "center", justifyContent: "center" },
  eyebrow: { fontFamily: font.bodySemiBold, fontSize: 14, color: tokens.muted },
  title: { fontFamily: font.headingBold, fontSize: 25, lineHeight: 29, color: tokens.ink },
  titleDetail: { fontSize: 22, lineHeight: 26 },
  subtitle: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted },
  link: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  linkText: { fontFamily: font.bodyExtraBold, fontSize: 14, color: tokens.olive },
});
