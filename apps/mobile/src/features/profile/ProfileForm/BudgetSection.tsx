import { useQuery } from "@tanstack/react-query";
import { Text, View } from "react-native";

import { Card } from "../../../components/Card";
import { Chip, ChipGroup } from "../../../components/Chip";
import { SectionTitle } from "../../../components/SectionTitle";
import { Stepper } from "../../../components/Stepper";
import { catalogQueries } from "../../../data/api/catalog";
import { useTranslation } from "../../../i18n";
import { font, tokens } from "../../../theme";
import { CatalogState } from "./CatalogState";
import { formatCzk } from "../../../lib/format";
import { toggle, type SectionProps } from "./types";

const BUDGET_STEP = 100;
const BUDGET_MIN = 200;
const BUDGET_MAX = 20000;

/** Weekly budget in CZK and the stores whose prices to use. */
export function BudgetSection({ value, onChange }: SectionProps) {
  const { t } = useTranslation();
  const stores = useQuery(catalogQueries.stores());
  return (
    <View style={{ gap: 14 }}>
      <Card>
        <Stepper
          testID="budget"
          label={t("onboarding.profile.budget.weekly")}
          value={value.weekly_budget_czk}
          min={BUDGET_MIN}
          max={BUDGET_MAX}
          step={BUDGET_STEP}
          formatValue={formatCzk}
          onChange={(weekly_budget_czk) => onChange({ weekly_budget_czk })}
        />
      </Card>
      <SectionTitle>{t("onboarding.profile.budget.stores")}</SectionTitle>
      <Text style={{ fontFamily: font.body, fontSize: 13, color: tokens.muted, marginTop: -4 }}>
        {t("onboarding.profile.budget.storesHint")}
      </Text>
      {stores.data ? (
        <ChipGroup>
          {stores.data.map((s) => (
            <Chip
              key={s.id}
              testID={`store-${s.id}`}
              label={s.name}
              selected={value.store_ids.includes(s.id)}
              onPress={() => onChange({ store_ids: toggle(value.store_ids, s.id) })}
            />
          ))}
        </ChipGroup>
      ) : (
        <CatalogState error={stores.isError} onRetry={() => void stores.refetch()} />
      )}
    </View>
  );
}
