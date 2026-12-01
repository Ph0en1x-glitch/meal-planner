import { router } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import { useAuth } from "../../auth/auth";
import { PrimaryButton } from "../../components/PrimaryButton";
import { Screen } from "../../components/Screen";
import { ScreenHeader } from "../../components/ScreenHeader";
import { acceptInvite, isSoleMember } from "../../data/api/family";
import { getPlan } from "../../data/api/plan";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { markOnboardingDone, useOnboardingDone } from "../profile/onboardingFlag";
import { AccountFlow } from "./AccountFlow";
import { CodeInput } from "./CodeInput";
import { useConfirm } from "./ConfirmDialog";
import { joinErrorKey } from "./errors";

const INVITE_LENGTH = 8;

/** Back from onboarding's "I have a family code" (or from the family tab). */
const back = () => (router.canGoBack() ? router.back() : router.replace("/onboarding"));

/** After joining (or "my family is already set up"): onboarding is done, the shared menu opens. */
async function finish() {
  await markOnboardingDone();
  router.replace("/menu");
}

/**
 * /family/join. A family needs an account: an anonymous (or signed-out) user first runs the account
 * step, then enters the 8-character code. A sole member whose household has a plan confirms that it is
 * deleted (a household without a plan has nothing to lose: no confirm).
 * acceptInvite resets the local household data itself.
 */
export function JoinScreen() {
  const { t } = useTranslation();
  const auth = useAuth();
  if (auth.status !== "signedIn" || auth.isAnonymous) {
    return <AccountFlow initialMode="upgrade" onBack={back} eyebrow={t("family.join.title")} intro={t("family.join.accountFirst")} />;
  }
  return <CodeStep />;
}

function CodeStep() {
  const { t } = useTranslation();
  const onboardingDone = useOnboardingDone();
  const { dialog, ask } = useConfirm();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const join = async () => {
    if (code.length !== INVITE_LENGTH || busy) return;
    setError(null);
    setBusy(true);
    try {
      // A sole member's household is deleted on join: confirm, unless it has nothing to lose (no plan).
      if ((await isSoleMember()) && (await getPlan().catch(() => true)) !== null) {
        const ok = await ask({
          title: t("family.join.soleTitle"),
          body: t("family.join.soleBody"),
          confirmLabel: t("family.join.soleConfirm"),
          destructive: true,
        });
        if (!ok) return;
      }
      const r = await acceptInvite(code);
      if (r.status === "joined") {
        await finish();
        return;
      }
      setError(t(r.status === "invite_expired" ? "family.join.errors.expired" : "family.join.errors.notFound"));
    } catch (err) {
      setError(t(joinErrorKey(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen
      footer={
        <>
          <PrimaryButton
            testID="join-submit"
            label={t("family.join.submit")}
            busy={busy}
            disabled={code.length !== INVITE_LENGTH}
            onPress={() => void join()}
          />
          {onboardingDone === false ? (
            <PrimaryButton testID="join-skip" variant="ghost" label={t("family.join.skip")} onPress={() => void finish()} />
          ) : null}
        </>
      }
    >
      <ScreenHeader onBack={back} title={t("family.join.title")} subtitle={t("family.join.subtitle")} />
      <CodeInput
        testID="join-code"
        value={code}
        onChange={(c) => {
          setCode(c);
          setError(null);
        }}
        length={INVITE_LENGTH}
        kind="alnum"
        accessibilityLabel={t("family.join.codeLabel")}
        autoFocus
      />
      {error ? (
        <Text testID="join-error" accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {dialog}
    </Screen>
  );
}

const styles = StyleSheet.create({
  error: { fontFamily: font.bodySemiBold, fontSize: 14, lineHeight: 19, color: tokens.tomatoInk },
});
