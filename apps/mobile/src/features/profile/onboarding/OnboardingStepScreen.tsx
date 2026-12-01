import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text } from "react-native";

import { ProgressBar } from "../../../components/ProgressBar";
import { PrimaryButton } from "../../../components/PrimaryButton";
import { Screen } from "../../../components/Screen";
import { HeaderLink, ScreenHeader } from "../../../components/ScreenHeader";
import { ApiError } from "../../../data/errors";
import { useOnline } from "../../../data/offlineQueue";
import { useTranslation } from "../../../i18n";
import { font, tokens } from "../../../theme";
import { PROFILE_DEFAULTS, PROFILE_SECTIONS, type ProfileSection } from "../defaults";
import { finishOnboarding } from "../finishOnboarding";
import { clearSection, setDraft, useDraft } from "../onboardingDraft";
import { ProfileForm } from "../ProfileForm";

export const stepRoute = (section: ProfileSection) => `/onboarding/${section}`;

/** One onboarding question: progress, title, the profile section, Skip and Next (Build my menu on the last). */
export function OnboardingStepScreen({ section }: { section: ProfileSection }) {
  const { t } = useTranslation();
  const router = useRouter();
  const draft = useDraft();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const index = PROFILE_SECTIONS.indexOf(section);
  const total = PROFILE_SECTIONS.length;
  const last = index === total - 1;
  // generate needs the server: the last step cannot finish offline (a drop mid-request is caught below).
  const blockedOffline = last && !online;

  const finish = async () => {
    setBusy(true);
    setError(null);
    try {
      await finishOnboarding();
      router.replace("/menu");
    } catch (err) {
      const offline = err instanceof ApiError ? err.code === "offline" || err.code === "network" : (err as { code?: string })?.code === "offline";
      setError(t(offline ? "onboarding.errorOffline" : "onboarding.error"));
      setBusy(false);
    }
  };

  const next = () => {
    if (last) void finish();
    else router.push(stepRoute(PROFILE_SECTIONS[index + 1]!));
  };

  const skip = () => {
    clearSection(section);
    next();
  };

  return (
    <Screen
      footer={
        <>
          {blockedOffline ? (
            <Text testID="onboarding-offline" style={styles.error}>
              {t("onboarding.errorOffline")}
            </Text>
          ) : error ? (
            <Text testID="onboarding-error" accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          ) : null}
          <PrimaryButton
            testID="onboarding-next"
            label={t(last ? "onboarding.finish" : "onboarding.next")}
            busy={busy}
            disabled={blockedOffline}
            onPress={next}
          />
        </>
      }
    >
      <ScreenHeader
        onBack={() => router.back()}
        right={!busy && !blockedOffline ? <HeaderLink testID="onboarding-skip" label={t("onboarding.skip")} onPress={skip} /> : undefined}
      />
      <ProgressBar
        testID="onboarding-progress"
        value={(index + 1) / total}
        label={t("onboarding.step", { current: index + 1, total })}
      />
      <ScreenHeader title={t(`onboarding.${section}.title`)} subtitle={t(`onboarding.${section}.subtitle`)} />
      <ProfileForm section={section} value={{ ...PROFILE_DEFAULTS, ...draft }} onChange={setDraft} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  error: { fontFamily: font.bodyBold, fontSize: 14, color: tokens.tomatoInk, textAlign: "center" },
});
