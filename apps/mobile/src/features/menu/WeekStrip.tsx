import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Path } from "react-native-svg";

import type { MealType, PlanDto } from "../../data/types";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { Plate } from "./Plate";
import { plateRecipe } from "./PlateHero";
import { type FlatSlot, weekdayIndex } from "./week";

/**
 * The week as 7 mini plates (`D-Home`): each day shows its dish for the selected meal (else its first
 * dish); the selected day has an olive ring, today's label is olive, a day with an occasion shows a
 * tomato heart. Tapping a day selects its first slot.
 */
export function WeekStrip({ plan, slots, selectedDay, selectedMeal, today, onSelectDay }: {
  plan: PlanDto; slots: readonly FlatSlot[]; selectedDay: number; selectedMeal: MealType; today: number | null;
  onSelectDay: (day: number) => void;
}) {
  const { t } = useTranslation();
  const days = [...plan.days].sort((a, b) => a.day - b.day);
  return (
    <View style={styles.row} testID="week-strip" accessibilityRole="tablist">
      {days.map(({ day, date }) => {
        const daySlots = slots.filter((s) => s.day === day);
        const shown = daySlots.find((s) => s.meal === selectedMeal && s.recipeId) ?? daySlots.find((s) => s.recipeId) ?? null;
        const occasion = daySlots.some((s) => s.occasion);
        const selected = day === selectedDay;
        const isToday = day === today;
        const weekday = t(`menu.weekdayShort.${weekdayIndex(date)}`);
        return (
          <Pressable
            key={day}
            testID={`week-day-${day}`}
            onPress={() => onSelectDay(day)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={isToday ? `${weekday}, ${t("menu.today")}` : weekday}
            hitSlop={4}
            style={styles.cell}
          >
            <View style={[styles.plate, occasion ? styles.occasion : styles.shadow, selected && styles.selected]}>
              {occasion ? (
                <Svg width={16} height={16} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
                  <Path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" fill={tokens.tomato} />
                </Svg>
              ) : (
                <Plate recipe={shown ? plateRecipe(shown) : null} size={selected ? 28 : 30} shadow="none" photo="thumb" />
              )}
            </View>
            <Text
              testID={`week-day-label-${day}`}
              style={[styles.label, isToday && styles.today, occasion && !isToday && styles.occasionLabel]}
            >
              {weekday}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", gap: 4 },
  cell: { flex: 1, minWidth: 0, alignItems: "center", gap: 4 },
  plate: { width: 38, height: 38, borderRadius: 19, backgroundColor: tokens.bg, alignItems: "center", justifyContent: "center" },
  shadow: { boxShadow: "0px 4px 10px rgba(40, 60, 20, 0.12)" },
  selected: { borderWidth: 2, borderColor: tokens.olive, boxShadow: "none" },
  occasion: { backgroundColor: tokens.tomatoSoft },
  label: { fontFamily: font.body, fontSize: 11, lineHeight: 15, color: tokens.muted },
  today: { fontFamily: font.bodyExtraBold, color: tokens.olive },
  occasionLabel: { fontFamily: font.bodyExtraBold, color: tokens.tomatoInk },
});
