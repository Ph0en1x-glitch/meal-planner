import { router, useLocalSearchParams } from "expo-router";
import { useEffect, useRef } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../auth/auth";
import { Icon } from "../../components/Icon";
import { PrimaryButton } from "../../components/PrimaryButton";
import { Screen } from "../../components/Screen";
import { ScreenHeader } from "../../components/ScreenHeader";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { AccountFlow } from "./AccountFlow";
import { InviteCard } from "./InviteCard";
import { useInvite } from "./useInvite";

const leave = () => (router.canGoBack() ? router.back() : router.replace("/family"));

/**
 * /family/account?mode=upgrade|signIn&next=invite
 * Anonymous (or signed out): the account step. Afterwards (the user has an email): with next=invite the
 * invite is created and shown with Share; otherwise a short "account saved" screen.
 */
export function AccountScreen() {
  const params = useLocalSearchParams<{ mode?: string; next?: string }>();
  const auth = useAuth();
  const needsAccount = auth.status !== "signedIn" || auth.isAnonymous;

  if (needsAccount) {
    return <AccountFlow initialMode={params.mode === "signIn" ? "signIn" : "upgrade"} onBack={leave} />;
  }
  if (params.next === "invite") return <InviteStep />;
  return <AccountDone email={auth.status === "signedIn" ? auth.email : null} />;
}

function InviteStep() {
  const { t } = useTranslation();
  const invite = useInvite({ accountRequired: "error" });
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void invite.create();
  }, [invite]);

  return (
    <Screen footer={<PrimaryButton testID="account-finish" variant="secondary" label={t("common.done")} onPress={leave} />}>
      <ScreenHeader onBack={leave} title={t("family.account.doneTitle")} />
      <InviteCard code={invite.code} busy={invite.busy} error={invite.error} onCreate={() => void invite.create()} />
    </Screen>
  );
}

function AccountDone({ email }: { email: string | null }) {
  const { t } = useTranslation();
  return (
    <Screen footer={<PrimaryButton testID="account-finish" label={t("common.done")} onPress={leave} />}>
      <ScreenHeader onBack={leave} />
      <View style={styles.done}>
        <View style={styles.badge}>
          <Icon name="check" color={tokens.bg} size={40} strokeWidth={2.8} />
        </View>
        <Text accessibilityRole="header" style={styles.title}>
          {t("family.account.doneTitle")}
        </Text>
        <Text style={styles.body}>{t("family.account.doneBody", { email: email ?? "" })}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  done: { alignItems: "center", gap: 12, paddingTop: 60 },
  badge: { width: 96, height: 96, borderRadius: 48, backgroundColor: tokens.olive, alignItems: "center", justifyContent: "center" },
  title: { fontFamily: font.headingBold, fontSize: 25, lineHeight: 30, color: tokens.ink, textAlign: "center" },
  body: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted, textAlign: "center" },
});
