import { layoutWeek } from "@meal-planner/core";
import { StyleSheet, Text, View } from "react-native";

import { Card } from "../../../components/Card";
import { Chip, ChipGroup } from "../../../components/Chip";
import { Stepper } from "../../../components/Stepper";
import { MEAL_TYPES, type MealType } from "../../../data/types";
import { useTranslation } from "../../../i18n";
import { font, tokens } from "../../../theme";
import type { SectionProps } from "./types";

const DAYS = 7;
const isMain = (m: MealType) => m === "lunch" || m === "dinner";

/** Fewest cooks that cover every lunch/dinner of the week (computed on the phone by core). */
export const minCooksFor = (meals: MealType[]) => layoutWeek(meals, 0, []).minCooks;
const mainSlots = (meals: MealType[]) => meals.filter(isMain).length * DAYS;

/** Meals to plan and cooks per week, with the "at least N cooks" hint from `layoutWeek`. */
export function MealsSection({ value, onChange }: SectionProps) {
  const { t } = useTranslation();
  const meals = value.meal_types;
  const minCooks = minCooksFor(meals);
  const maxCooks = mainSlots(meals);

  const toggleMeal = (m: MealType) => {
    const on = meals.includes(m);
    if (on && meals.length === 1) return; // at least one meal
    const next = MEAL_TYPES.filter((x) => (x === m ? !on : meals.includes(x)));
    const cooks = Math.min(Math.max(value.cooks_per_week, minCooksFor(next)), mainSlots(next));
    onChange({ meal_types: next, cooks_per_week: cooks });
  };

  const short = value.cooks_per_week < minCooks;
  return (
    <View style={{ gap: 14 }}>
      <ChipGroup>
        {MEAL_TYPES.map((m) => (
          <Chip
            key={m}
            testID={`meal-${m}`}
            label={t(`onboarding.profile.meals.${m}`)}
            selected={meals.includes(m)}
            onPress={() => toggleMeal(m)}
          />
        ))}
      </ChipGroup>
      {maxCooks > 0 ? (
        <Card>
          <Stepper
            testID="cooks"
            label={t("onboarding.profile.meals.cooks")}
            hint={t("onboarding.profile.meals.cooksHint")}
            value={value.cooks_per_week}
            min={0}
            max={maxCooks}
            onChange={(cooks_per_week) => onChange({ cooks_per_week })}
          />
          {minCooks > 0 ? (
            <View style={[styles.hint, short && styles.hintShort]}>
              <Text testID="min-cooks-hint" style={[styles.hintText, short && { color: tokens.tomatoInk }]}>
                {t("onboarding.profile.meals.minCooks", { count: minCooks })}
              </Text>
            </View>
          ) : null}
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { alignSelf: "flex-start", backgroundColor: tokens.oliveSoft, borderRadius: 14, paddingVertical: 8, paddingHorizontal: 12 },
  hintShort: { backgroundColor: tokens.tomatoSoft },
  hintText: { fontFamily: font.bodyExtraBold, fontSize: 13, color: tokens.oliveDark },
});
