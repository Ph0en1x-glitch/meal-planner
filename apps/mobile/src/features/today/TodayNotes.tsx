import { View } from "react-native";

import { Notice } from "../../components/Notice";
import type { DayPickDto } from "../../data/api/today";
import { useTranslation } from "../../i18n";

const KNOWN_WARNINGS = ["repeats_allowed", "missing_price"] as const;

/** What the server relaxed to find the dish, and its warnings, in plain words. None is hidden. */
export function TodayNotes({ pick }: { pick: DayPickDto }) {
  const { t } = useTranslation();
  const warnings = [...new Set(pick.warnings)];
  if (pick.relaxed.length === 0 && warnings.length === 0) return null;
  return (
    <View style={{ gap: 10 }} testID="today-notes">
      {pick.relaxed.map((r) => (
        <Notice key={r} testID={`today-relaxed-${r}`} text={t(`today.relaxed.${r}`)} />
      ))}
      {warnings.map((w) => (
        <Notice
          key={w}
          testID={`today-warning-${w}`}
          text={t((KNOWN_WARNINGS as readonly string[]).includes(w) ? `today.warnings.${w}` : "today.warnings.other")}
        />
      ))}
    </View>
  );
}
