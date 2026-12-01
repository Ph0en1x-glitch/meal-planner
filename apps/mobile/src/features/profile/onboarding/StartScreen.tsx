import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { Chip, ChipGroup } from "../../../components/Chip";
import { PrimaryButton } from "../../../components/PrimaryButton";
import { Screen } from "../../../components/Screen";
import { getAuthState, signInAnonymously } from "../../../auth/auth";
import { LANGUAGES, type Language, setLanguage, useLanguage, useTranslation } from "../../../i18n";
import { font, tokens } from "../../../theme";
import { PROFILE_SECTIONS } from "../defaults";
import { adoptExistingHousehold } from "../existingHousehold";
import { stepRoute } from "./OnboardingStepScreen";

/** Language names in their own language, so they read the same whatever the UI language is. */
const LANGUAGE_NAMES: Record<Language, string> = { ru: "Русский", cs: "Čeština", en: "English" };

/** Plates in the `D-Home` style: a white rim with a soft shadow around a food-coloured centre. */
function Plate({ size, food, style }: { size: number; food: string; style?: object }) {
  const inner = Math.round(size * 0.86);
  return (
    <View style={[styles.plate, { width: size, height: size, borderRadius: size / 2 }, style]}>
      <View style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: food }} />
    </View>
  );
}

/** First screen: pick a language, then "Start" (anonymous sign-in, then the steps) or "I have a family code". */
export function StartScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  const lang = useLanguage();
  const [busy, setBusy] = useState(false);

  const start = async () => {
    setBusy(true);
    try {
      // An email user (back from the family-code path, or after a reinstall) whose household is set up.
      if (await adoptExistingHousehold()) {
        router.replace("/menu");
        return;
      }
      if (getAuthState().status === "signedOut") await signInAnonymously();
    } catch {
      // Offline or the server is unreachable: carry on; the last step signs in again before writing.
    } finally {
      setBusy(false);
    }
    router.push(stepRoute(PROFILE_SECTIONS[0]!));
  };

  return (
    <Screen
      footer={
        <>
          <PrimaryButton testID="onboarding-start" label={t("onboarding.start.start")} busy={busy} onPress={() => void start()} />
          <PrimaryButton
            testID="onboarding-family-code"
            variant="secondary"
            label={t("onboarding.start.familyCode")}
            onPress={() => router.push("/family/join")}
          />
        </>
      }
    >
      <ChipGroup>
        {LANGUAGES.map((l) => (
          <Chip
            key={l}
            testID={`language-${l}`}
            mode="radio"
            label={LANGUAGE_NAMES[l]}
            selected={l === lang}
            onPress={() => void setLanguage(l)}
            style={styles.langChip}
          />
        ))}
      </ChipGroup>
      <View style={styles.hero} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Plate size={130} food="#EDE3D2" style={styles.sideLeft} />
        <Plate size={130} food="#E3EBD8" style={styles.sideRight} />
        <Plate size={220} food={tokens.plateFood} />
        <Text style={[styles.badge, styles.badgeTop]}>{t("onboarding.start.badgeWeek")}</Text>
        <Text style={[styles.badge, styles.badgeBottom]}>{t("onboarding.start.badgeList")}</Text>
      </View>
      <View style={styles.texts}>
        <Text accessibilityRole="header" style={styles.title}>
          {t("onboarding.start.title")}
        </Text>
        <Text style={styles.subtitle}>{t("onboarding.start.subtitle")}</Text>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  langChip: { minHeight: 36, paddingHorizontal: 12 },
  hero: { height: 280, alignItems: "center", justifyContent: "center", marginHorizontal: -20, overflow: "hidden" },
  plate: {
    backgroundColor: tokens.bg,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#283C14",
    shadowOpacity: 0.18,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 22 },
    elevation: 10,
  },
  sideLeft: { position: "absolute", left: -60, top: 75, opacity: 0.6 },
  sideRight: { position: "absolute", right: -60, top: 75, opacity: 0.6 },
  badge: {
    position: "absolute",
    fontFamily: font.bodyExtraBold,
    fontSize: 12,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: 12,
    overflow: "hidden",
  },
  badgeTop: {
    top: 30,
    left: 56,
    color: tokens.ink,
    backgroundColor: tokens.bg,
    shadowColor: "#000",
    shadowOpacity: 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  badgeBottom: { bottom: 36, right: 52, color: tokens.bg, backgroundColor: tokens.olive },
  texts: { gap: 10, alignItems: "center" },
  title: { fontFamily: font.headingBold, fontSize: 25, lineHeight: 30, color: tokens.ink, textAlign: "center" },
  subtitle: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted, textAlign: "center" },
});
