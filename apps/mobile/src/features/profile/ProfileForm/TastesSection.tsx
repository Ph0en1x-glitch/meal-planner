import { View } from "react-native";

import { Card } from "../../../components/Card";
import { Chip, ChipGroup } from "../../../components/Chip";
import { SectionTitle } from "../../../components/SectionTitle";
import { ToggleRow } from "../../../components/ToggleRow";
import type { MacroPreference } from "../../../data/types";
import { useTranslation } from "../../../i18n";
import { ProductPicker } from "./ProductPicker";
import type { SectionProps } from "./types";

const MACROS: readonly MacroPreference[] = ["balanced", "high_protein", "low_fat", "low_carb"];

/** Nutrition balance, kid mode, and optional favourite / disliked products. */
export function TastesSection({ value, onChange }: SectionProps) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: 14 }}>
      <SectionTitle>{t("onboarding.profile.tastes.macro")}</SectionTitle>
      <ChipGroup>
        {MACROS.map((m) => (
          <Chip
            key={m}
            testID={`macro-${m}`}
            mode="radio"
            label={t(`onboarding.profile.tastes.macroOption.${m}`)}
            selected={value.macro_preference === m}
            onPress={() => onChange({ macro_preference: m })}
          />
        ))}
      </ChipGroup>
      <Card style={{ paddingVertical: 4 }}>
        <ToggleRow
          testID="kid-mode"
          label={t("onboarding.profile.tastes.kidMode")}
          hint={t("onboarding.profile.tastes.kidModeHint")}
          value={value.kid_mode}
          onValueChange={(kid_mode) => onChange({ kid_mode })}
        />
      </Card>
      <SectionTitle>{t("onboarding.profile.tastes.favorites")}</SectionTitle>
      <ProductPicker
        testID="favorite-products"
        placeholder={t("onboarding.profile.search")}
        selected={value.favorite_product_ids}
        onChange={(ids) => onChange({ favorite_product_ids: ids })}
      />
      <SectionTitle>{t("onboarding.profile.tastes.dislikes")}</SectionTitle>
      <ProductPicker
        testID="disliked-products"
        tone="tomato"
        placeholder={t("onboarding.profile.search")}
        selected={value.disliked_product_ids}
        onChange={(ids) => onChange({ disliked_product_ids: ids })}
      />
    </View>
  );
}
