import { StyleSheet, Text, View } from "react-native";

import type { Member } from "../../data/api/family";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";

/** "Anna" → "A", "petr novák" → "PN"; no name → "?". */
export function initials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return words
    .slice(0, 2)
    .map((w) => Array.from(w)[0]!.toLocaleUpperCase())
    .join("");
}

/** `D-Home` avatar colours: olive for the first, tomato-soft for the next, then grey and olive-soft. */
const PALETTE = [
  { bg: tokens.olive, fg: tokens.bg },
  { bg: tokens.tomatoSoft, fg: tokens.tomatoInk },
  { bg: tokens.chip, fg: tokens.muted },
  { bg: tokens.oliveSoft, fg: tokens.oliveDark },
] as const;

type AvatarMember = Pick<Member, "userId" | "displayName">;

/** One round initials avatar; `index` picks the colour so a member keeps it across the app. */
export function Avatar({ member, index, size = 34, testID }: {
  member: AvatarMember; index: number; size?: number; testID?: string;
}) {
  const c = PALETTE[index % PALETTE.length]!;
  return (
    <View
      testID={testID}
      style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.bg }]}
    >
      <Text style={[styles.initials, { color: c.fg, fontSize: Math.round(size * 0.38) }]}>{initials(member.displayName)}</Text>
    </View>
  );
}

/** Overlapping avatars (`D-Home` header), at most `max`, then "+N". */
export function MemberAvatars({ members, size = 34, max = 4 }: { members: readonly AvatarMember[]; size?: number; max?: number }) {
  const { t } = useTranslation();
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;
  const names = members.map((m) => m.displayName?.trim() || t("family.noName")).join(", ");
  return (
    <View
      testID="member-avatars"
      style={styles.row}
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("family.avatarsLabel", { names })}
    >
      {shown.map((m, i) => (
        <View key={m.userId} style={[styles.ring, i > 0 && { marginLeft: -10 }]}>
          <Avatar member={m} index={i} size={size} testID={`avatar-${m.userId}`} />
        </View>
      ))}
      {extra > 0 ? (
        <View style={[styles.ring, { marginLeft: -10 }]}>
          <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: tokens.chip }]}>
            <Text style={[styles.initials, { color: tokens.muted, fontSize: Math.round(size * 0.35) }]}>+{extra}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center" },
  ring: { borderWidth: 2, borderColor: tokens.bg, borderRadius: 999 },
  avatar: { alignItems: "center", justifyContent: "center" },
  initials: { fontFamily: font.bodyExtraBold },
});
