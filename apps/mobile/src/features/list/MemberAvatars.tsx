import { StyleSheet, Text, View } from "react-native";

import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { initialOf } from "./format";

const COLORS = [
  { bg: tokens.olive, ink: tokens.bg },
  { bg: tokens.tomatoSoft, ink: tokens.tomatoInk },
  { bg: tokens.oliveSoft, ink: tokens.oliveDark },
  { bg: tokens.chip, ink: tokens.ink },
] as const;
const MAX = 4;

/** Overlapping 34 px initials of the household members (`D-List` header); one label for the group. */
export function MemberAvatars({ labels }: { labels: string[] }) {
  const { t } = useTranslation();
  if (labels.length === 0) return null;
  const shown = labels.slice(0, MAX);
  const extra = labels.length - shown.length;
  return (
    <View style={styles.row} accessible accessibilityRole="image" accessibilityLabel={t("list.members", { names: labels.join(", ") })}>
      {shown.map((label, i) => {
        const c = COLORS[i % COLORS.length]!;
        return (
          <View key={i} style={[styles.avatar, { backgroundColor: c.bg }, i > 0 && styles.overlap]}>
            <Text style={[styles.text, { color: c.ink }]}>{initialOf(label)}</Text>
          </View>
        );
      })}
      {extra > 0 ? (
        <View style={[styles.avatar, styles.overlap, { backgroundColor: tokens.chip }]}>
          <Text style={[styles.text, { color: tokens.muted }]}>+{extra}</Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row" },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 2,
    borderColor: tokens.bg,
    alignItems: "center",
    justifyContent: "center",
  },
  overlap: { marginLeft: -10 },
  text: { fontFamily: font.bodyExtraBold, fontSize: 13 },
});
