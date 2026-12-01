import { useState } from "react";
import { View } from "react-native";

import { Chip, ChipGroup } from "../../../components/Chip";
import { Card } from "../../../components/Card";
import { SectionTitle } from "../../../components/SectionTitle";
import { Stepper } from "../../../components/Stepper";
import type { ChildAge } from "../../../data/types";
import { useTranslation } from "../../../i18n";
import type { SectionProps } from "./types";

const AGES: readonly ChildAge[] = ["under3", "3-7", "8-12", "13+"];
const MAX_ADULTS = 10;
const MAX_PER_AGE = 6;

/** "Just me" or "family"; for a family the number of adults and children per age group. */
export function HouseholdSection({ value, onChange }: SectionProps) {
  const { t } = useTranslation();
  // Explicit choice, seeded from the saved profile: stepping a family down to 1 adult stays "family".
  const [solo, setSolo] = useState(() => value.adults === 1 && value.children.length === 0);
  const count = (age: ChildAge) => value.children.filter((c) => c === age).length;
  const setCount = (age: ChildAge, n: number) => {
    const others = value.children.filter((c) => c !== age);
    const children = [...others, ...Array<ChildAge>(n).fill(age)];
    onChange({ children: AGES.flatMap((a) => children.filter((c) => c === a)) });
  };

  return (
    <View style={{ gap: 14 }}>
      <ChipGroup>
        <Chip
          testID="household-solo"
          mode="radio"
          label={t("onboarding.profile.household.solo")}
          selected={solo}
          onPress={() => {
            setSolo(true);
            onChange({ adults: 1, children: [] });
          }}
        />
        <Chip
          testID="household-family"
          mode="radio"
          label={t("onboarding.profile.household.family")}
          selected={!solo}
          onPress={() => {
            if (!solo) return;
            setSolo(false);
            if (value.adults === 1 && value.children.length === 0) onChange({ adults: 2 });
          }}
        />
      </ChipGroup>
      {!solo ? (
        <>
          <Card>
            <Stepper
              testID="adults"
              label={t("onboarding.profile.household.adults")}
              value={value.adults}
              min={1}
              max={MAX_ADULTS}
              onChange={(adults) => onChange({ adults })}
            />
          </Card>
          <SectionTitle>{t("onboarding.profile.household.children")}</SectionTitle>
          <Card style={{ gap: 0, paddingVertical: 4 }}>
            {AGES.map((age) => (
              <Stepper
                key={age}
                testID={`children-${age}`}
                label={t(`onboarding.profile.household.childAge.${age}`)}
                value={count(age)}
                min={0}
                max={MAX_PER_AGE}
                onChange={(n) => setCount(age, n)}
              />
            ))}
          </Card>
        </>
      ) : null}
    </View>
  );
}
