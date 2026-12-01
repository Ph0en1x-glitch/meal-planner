import { useRouter } from "expo-router";

import { Screen } from "../../src/components/Screen";
import { ScreenHeader } from "../../src/components/ScreenHeader";
import { useTranslation } from "../../src/i18n";

/** Placeholder: joining a household by code is built in Task 8. */
export default function FamilyJoinScreen() {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <Screen>
      <ScreenHeader
        onBack={() => (router.canGoBack() ? router.back() : router.replace("/onboarding"))}
        title={t("onboarding.familyJoin.title")}
        subtitle={t("onboarding.familyJoin.body")}
      />
    </Screen>
  );
}
