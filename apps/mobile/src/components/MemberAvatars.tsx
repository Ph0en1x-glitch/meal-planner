import { StyleSheet, Text, View } from "react-native";

import type { Member } from "../data/api/family";
import { useTranslation } from "../i18n";
import { font, tokens } from "../theme";

/**
 * The one initials rule: first letters of up to two words ("Anna" → "A", "petr novák" → "PN",
 * "anya@example.com" → "A"); nothing → "?".
 */
export function initials(name: string | null | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  return words
    .slice(0, 2)
    .map((w) => Array.from(w)[0]!.toLocaleUpperCase())
    .join("");
}

export type AvatarMember = Pick<Member, "userId" | "displayName" | "isMe">;

/** What the avatar shows initials of: the display name; for me without one, my email (if known). */
export function avatarName(member: AvatarMember, myEmail: string | null = null): string | null {
  return member.displayName?.trim() || (member.isMe ? myEmail : null) || null;
}

/** `D-Home` avatar colours: olive for the first, tomato-soft for the next, then grey and olive-soft. */
const PALETTE = [
  { bg: tokens.olive, fg: tokens.bg },
  { bg: tokens.tomatoSoft, fg: tokens.tomatoInk },
  { bg: tokens.chip, fg: tokens.muted },
  { bg: tokens.oliveSoft, fg: tokens.oliveDark },
] as const;

/** One round initials avatar; `index` (the member's position in the household) picks the colour. */
export function Avatar({ member, index, size = 34, myEmail = null, testID }: {
  member: AvatarMember; index: number; size?: number; myEmail?: string | null; testID?: string;
}) {
  const c = PALETTE[index % PALETTE.length]!;
  return (
    <View testID={testID} style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: c.bg }]}>
      <Text style={[styles.initials, { color: c.fg, fontSize: Math.round(size * 0.38) }]}>{initials(avatarName(member, myEmail))}</Text>
    </View>
  );
}

/**
 * The household's overlapping avatars (`D-Home` / `D-List` header), at most `max`, then "+N".
 * One accessibility label for the group, from `labelKey` (`{{names}}`). Renders nothing without members.
 */
export function MemberAvatars({ members, myEmail = null, labelKey = "family.avatarsLabel", size = 34, max = 4, testID = "member-avatars" }: {
  members: readonly AvatarMember[];
  myEmail?: string | null;
  labelKey?: "family.avatarsLabel" | "menu.avatar.family" | "list.members";
  size?: number;
  max?: number;
  testID?: string;
}) {
  const { t } = useTranslation();
  if (members.length === 0) return null;
  const shown = members.slice(0, max);
  const extra = members.length - shown.length;
  const names = members.map((m) => m.displayName?.trim() || (m.isMe ? t("menu.avatar.me") : t("family.noName"))).join(", ");
  return (
    <View testID={testID} style={styles.row} accessible accessibilityRole="image" accessibilityLabel={t(labelKey, { names })}>
      {shown.map((m, i) => (
        <View key={m.userId} style={[styles.ring, i > 0 && styles.overlap]}>
          <Avatar member={m} index={i} size={size} myEmail={myEmail} testID={`avatar-${m.userId}`} />
        </View>
      ))}
      {extra > 0 ? (
        <View style={[styles.ring, styles.overlap]}>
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
  overlap: { marginLeft: -10 },
  avatar: { alignItems: "center", justifyContent: "center" },
  initials: { fontFamily: font.bodyExtraBold },
});
