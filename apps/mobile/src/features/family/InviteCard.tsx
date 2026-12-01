import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Share, StyleSheet, Text, View } from "react-native";

import { Card } from "../../components/Card";
import { PrimaryButton } from "../../components/PrimaryButton";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";

/** "ABCD2345" → "ABCD 2345" for reading aloud; the code itself has no space. */
export const formatInviteCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)} ${code.slice(4)}` : code);

export type InviteCardProps = {
  /** The created code, or null before "Invite" is pressed. */
  code: string | null;
  onCreate: () => void;
  busy?: boolean;
  error?: string | null;
};

/** Invite card: "Invite" creates a code; then the code in large type with Share and Copy. */
export function InviteCard({ code, onCreate, busy = false, error }: InviteCardProps) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  const share = () => {
    if (!code) return;
    Share.share({ message: t("family.invite.shareMessage", { code }) }).catch(() => {});
  };
  const copy = () => {
    if (!code) return;
    Clipboard.setStringAsync(code)
      .then(() => setCopied(true))
      .catch(() => {});
  };

  return (
    <Card tone="olive" testID="invite-card" style={styles.card}>
      <Text style={styles.title}>{t("family.invite.title")}</Text>
      <Text style={styles.body}>{t("family.invite.body")}</Text>
      {code ? (
        <>
          <View style={styles.codeBox}>
            <Text style={styles.codeLabel}>{t("family.invite.codeLabel")}</Text>
            <Text testID="invite-code" accessibilityLabel={code.split("").join(" ")} selectable style={styles.code}>
              {formatInviteCode(code)}
            </Text>
            <Text style={styles.validity}>{t("family.invite.validity")}</Text>
          </View>
          <View style={styles.actions}>
            <PrimaryButton testID="invite-share" label={t("family.invite.share")} onPress={share} style={styles.action} />
            <PrimaryButton
              testID="invite-copy"
              variant="secondary"
              label={copied ? t("family.invite.copied") : t("family.invite.copy")}
              onPress={copy}
              style={styles.action}
            />
          </View>
        </>
      ) : (
        <PrimaryButton testID="invite-create" label={t("family.invite.create")} busy={busy} onPress={onCreate} />
      )}
      {error ? (
        <Text testID="invite-error" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 18, borderRadius: 22 },
  title: { fontFamily: font.headingBold, fontSize: 17, lineHeight: 22, color: tokens.ink },
  body: { fontFamily: font.bodyMedium, fontSize: 14, lineHeight: 20, color: tokens.muted, marginBottom: 4 },
  codeBox: { backgroundColor: tokens.bg, borderRadius: 18, paddingVertical: 14, alignItems: "center", gap: 2 },
  codeLabel: { fontFamily: font.bodyExtraBold, fontSize: 12, letterSpacing: 0.8, textTransform: "uppercase", color: tokens.muted },
  code: { fontFamily: font.headingBold, fontSize: 28, letterSpacing: 3, color: tokens.oliveDark, paddingVertical: 2 },
  validity: { fontFamily: font.bodySemiBold, fontSize: 13, color: tokens.muted },
  actions: { flexDirection: "row", gap: 10, marginTop: 4 },
  action: { flex: 1 },
  error: { fontFamily: font.bodySemiBold, fontSize: 13, color: tokens.tomatoInk },
});
