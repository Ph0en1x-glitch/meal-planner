import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { Card } from "../../components/Card";
import { Chip, ChipGroup } from "../../components/Chip";
import { PrimaryButton } from "../../components/PrimaryButton";
import { Screen } from "../../components/Screen";
import { ScreenHeader } from "../../components/ScreenHeader";
import { SectionTitle } from "../../components/SectionTitle";
import { getProfile, updateProfile } from "../../data/api/profile";
import { queryKeys } from "../../data/queryClient";
import type { HouseholdProfileRow } from "../../data/types";
import { LANGUAGES, type Language, setLanguage, useLanguage, useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { PROFILE_DEFAULTS, PROFILE_SECTIONS, type ProfileSection, type ProfileValues } from "../profile/defaults";
import { ProfileForm } from "../profile/ProfileForm";
import { isOfflineError } from "./errors";
import { ListRow } from "./ListRow";

/** Language names in their own language (as on the onboarding start screen). */
const LANGUAGE_NAMES: Record<Language, string> = { ru: "Русский", cs: "Čeština", en: "English" };

const back = () => (router.canGoBack() ? router.back() : router.replace("/family"));
const isSection = (s: unknown): s is ProfileSection => (PROFILE_SECTIONS as readonly unknown[]).includes(s);

/** /family/settings: language and the profile sections; /family/settings?section=… edits one section. */
export function SettingsScreen() {
  const { section } = useLocalSearchParams<{ section?: string }>();
  return isSection(section) ? <SectionScreen section={section} /> : <SettingsIndex />;
}

function SettingsIndex() {
  const { t } = useTranslation();
  const lang = useLanguage();
  return (
    <Screen testID="settings-screen">
      <ScreenHeader onBack={back} title={t("family.settings.title")} subtitle={t("family.settings.subtitle")} />
      <SectionTitle>{t("common.language")}</SectionTitle>
      <ChipGroup>
        {LANGUAGES.map((l) => (
          <Chip
            key={l}
            testID={`language-${l}`}
            mode="radio"
            label={LANGUAGE_NAMES[l]}
            selected={l === lang}
            onPress={() => void setLanguage(l)}
          />
        ))}
      </ChipGroup>
      <Card style={styles.rows}>
        {PROFILE_SECTIONS.map((s, i) => (
          <ListRow
            key={s}
            first={i === 0}
            testID={`settings-${s}`}
            label={t(`family.settings.sections.${s}`)}
            onPress={() => router.push(`/family/settings?section=${s}`)}
          />
        ))}
      </Card>
    </Screen>
  );
}

const toValues = (row: HouseholdProfileRow): ProfileValues => {
  const { household_id: _h, favorite_recipe_ids: _f, ...rest } = row;
  return { ...PROFILE_DEFAULTS, ...rest };
};

function SectionScreen({ section }: { section: ProfileSection }) {
  const { t } = useTranslation();
  const profile = useQuery({ queryKey: queryKeys.profile(), queryFn: getProfile });
  const title = t(`family.settings.sections.${section}`);

  if (!profile.data) {
    return (
      <Screen>
        <ScreenHeader onBack={back} title={title} size="detail" />
        {profile.isError ? (
          <View style={styles.state}>
            <Text style={styles.muted}>{t("family.settings.loadError")}</Text>
            <Pressable accessibilityRole="button" onPress={() => void profile.refetch()} hitSlop={8}>
              <Text style={styles.link}>{t("common.retry")}</Text>
            </Pressable>
          </View>
        ) : (
          <ActivityIndicator testID="settings-loading" color={tokens.olive} style={styles.spinner} />
        )}
      </Screen>
    );
  }
  // Mounted only once the saved profile is here: sections seed local state (e.g. solo/family) on mount.
  return <SectionEditor section={section} title={title} initial={toValues(profile.data)} />;
}

function SectionEditor({ section, title, initial }: { section: ProfileSection; title: string; initial: ProfileValues }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [value, setValue] = useState(initial);
  const [patch, setPatch] = useState<Partial<ProfileValues>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = Object.keys(patch).length > 0;

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await updateProfile(patch);
      await qc.invalidateQueries({ queryKey: queryKeys.profile() });
      back();
    } catch (err) {
      setError(isOfflineError(err) ? t("family.account.errors.offline") : t("family.settings.error"));
      setBusy(false);
    }
  };

  return (
    <Screen
      testID={`settings-section-${section}`}
      footer={
        <PrimaryButton testID="settings-save" label={t("family.settings.save")} busy={busy} disabled={!dirty} onPress={() => void save()} />
      }
    >
      <ScreenHeader onBack={back} title={title} size="detail" />
      <ProfileForm
        section={section}
        value={value}
        onChange={(p) => {
          setValue((v) => ({ ...v, ...p }));
          setPatch((x) => ({ ...x, ...p }));
        }}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  rows: { padding: 0, gap: 0, overflow: "hidden", marginTop: 8 },
  state: { gap: 8, alignItems: "flex-start" },
  spinner: { marginTop: 40 },
  muted: { fontFamily: font.bodyMedium, fontSize: 14, color: tokens.muted },
  link: { fontFamily: font.bodyExtraBold, fontSize: 14, color: tokens.olive },
  error: { fontFamily: font.bodySemiBold, fontSize: 14, color: tokens.tomatoInk },
});
