import { StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import { useLanguage, useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { formatAmount } from "./format";

/**
 * The week's cost against the budget (`D-Home` savings card): under budget it is the mockup's
 * tomato-soft card with the saving; over budget it turns solid tomato with the overspend. A thin bar
 * shows the total against the budget. Without a known budget only the total is shown.
 */
export function BudgetCard({ totalCzk, budgetCzk, overBudgetCzk }: {
  totalCzk: number; budgetCzk: number | null; overBudgetCzk: number;
}) {
  const { t } = useTranslation();
  const lang = useLanguage();
  const over = overBudgetCzk > 0;
  // The server's overspend is authoritative; it also pins the budget the plan was made for.
  const budget = over ? totalCzk - overBudgetCzk : budgetCzk;
  const fmt = (n: number) => formatAmount(n, lang);
  const saved = budget != null ? Math.max(0, budget - totalCzk) : 0;
  const title = over
    ? t("menu.budget.over", { amount: fmt(overBudgetCzk) })
    : budget != null && saved > 0 ? t("menu.budget.saved", { amount: fmt(saved) }) : t("menu.budget.title");
  const line = budget != null && budget > 0
    ? t("menu.budget.ofBudget", { total: fmt(totalCzk), budget: fmt(budget) })
    : t("menu.budget.total", { total: fmt(totalCzk) });
  const share = budget != null && budget > 0 ? Math.min(1, totalCzk / budget) : null;
  const ink = over ? tokens.bg : tokens.tomatoInk;
  return (
    <View testID="budget-card" style={[styles.card, over && styles.over]}>
      <View style={styles.icon}>
        <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
          {over ? (
            <>
              <Path d="M4 8l5 5 4-4 7 7" fill="none" stroke={tokens.tomato} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M15 16h5v-5" fill="none" stroke={tokens.tomato} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
            </>
          ) : (
            <>
              <Path d="M4 16l5-5 4 4 7-7" fill="none" stroke={tokens.tomato} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
              <Path d="M15 8h5v5" fill="none" stroke={tokens.tomato} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
            </>
          )}
        </Svg>
      </View>
      <View style={styles.texts}>
        <Text style={[styles.title, { color: over ? tokens.bg : "#7C2D12" }]}>{title}</Text>
        <Text style={[styles.line, { color: ink }]}>{line}</Text>
        {share != null ? (
          <View
            style={[styles.track, over && styles.trackOver]}
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: Math.round(share * 100) }}
          >
            <View style={[styles.fill, { width: `${Math.round(share * 100)}%` }, over && styles.fillOver]} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: tokens.tomatoSoft,
    borderRadius: 20,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  over: { backgroundColor: tokens.tomato },
  icon: { width: 40, height: 40, borderRadius: 20, backgroundColor: tokens.bg, alignItems: "center", justifyContent: "center" },
  texts: { flex: 1, gap: 2 },
  title: { fontFamily: font.bodyExtraBold, fontSize: 15, lineHeight: 20 },
  line: { fontFamily: font.body, fontSize: 13, lineHeight: 18 },
  track: { height: 6, borderRadius: 3, backgroundColor: "rgba(217, 72, 15, 0.16)", overflow: "hidden", marginTop: 6 },
  trackOver: { backgroundColor: "rgba(255, 255, 255, 0.35)" },
  fill: { height: 6, borderRadius: 3, backgroundColor: tokens.tomato },
  fillOver: { backgroundColor: tokens.bg },
});
