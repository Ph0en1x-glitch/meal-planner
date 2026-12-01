import { View } from "react-native";

import { Notice } from "../../components/Notice";
import type { PlanDto, PlanWarning } from "../../data/types";
import { useTranslation } from "../../i18n";

/** Problems first (tomato), notes after (grey). */
const ORDER: { code: PlanWarning; tone: "warning" | "info" }[] = [
  { code: "not_enough_cooks", tone: "warning" },
  { code: "not_enough_recipes", tone: "warning" },
  { code: "repeats_allowed", tone: "info" },
  { code: "missing_price", tone: "info" },
];

/** The plan's server warnings in plain words. None is ever hidden. */
export function Warnings({ plan }: { plan: PlanDto }) {
  const { t } = useTranslation();
  const codes = new Set<string>([...plan.warnings, ...plan.shopping.warnings]);
  const shown = ORDER.filter((w) => codes.has(w.code));
  if (shown.length === 0) return null;
  return (
    <View style={{ gap: 10 }}>
      {shown.map(({ code, tone }) => (
        <Notice
          key={code}
          testID={`warning-${code}`}
          tone={tone}
          text={t(`menu.warnings.${code}`, { minCooks: plan.minCooks })}
        />
      ))}
    </View>
  );
}
