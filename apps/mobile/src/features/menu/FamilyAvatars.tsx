import { StyleSheet, Text, View } from "react-native";

import type { Member } from "../../data/api/family";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";

const TONES = [
  { bg: tokens.olive, ink: tokens.bg },
  { bg: tokens.tomatoSoft, ink: tokens.tomatoInk },
  { bg: tokens.oliveSoft, ink: tokens.oliveDark },
] as const;

/** Overlapping initials of the household (`D-Home` header, 34 pt circles, -10 overlap). */
export function FamilyAvatars({ members, max = 4 }: { members: readonly Member[]; max?: number }) {
  const { t } = useTranslation();
  if (members.length === 0) return null;
  const name = (m: Member) => m.displayName?.trim() || (m.isMe ? t("menu.avatar.me") : "?");
  const shown = members.slice(0, max);
  return (
    <View
      testID="family-avatars"
      style={styles.row}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("menu.avatar.family", { names: members.map(name).join(", ") })}
    >
      {shown.map((m, i) => {
        const tone = TONES[i % TONES.length]!;
        return (
          <View key={m.userId} style={[styles.avatar, { backgroundColor: tone.bg }, i > 0 && styles.overlap]}>
            <Text style={[styles.initial, { color: tone.ink }]}>{name(m).slice(0, 1).toLocaleUpperCase()}</Text>
          </View>
        );
      })}
      {members.length > max ? (
        <View style={[styles.avatar, styles.overlap, { backgroundColor: tokens.chip }]}>
          <Text style={[styles.initial, { color: tokens.muted }]}>+{members.length - max}</Text>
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
  initial: { fontFamily: font.bodyExtraBold, fontSize: 13 },
});
