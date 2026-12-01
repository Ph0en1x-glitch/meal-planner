import { useRouter } from "expo-router";

import { Screen } from "../../../src/components/Screen";
import { ScreenHeader } from "../../../src/components/ScreenHeader";
import { useTranslation } from "../../../src/i18n";

/** Placeholder for the recipe screen (Task 6 replaces it); exists so the home plate can navigate here. */
export default function RecipeScreen() {
  const router = useRouter();
  const { t } = useTranslation();
  return (
    <Screen>
      <ScreenHeader onBack={() => router.back()} title={t("common.comingSoon")} size="detail" />
    </Screen>
  );
}
