import { StyleSheet, Text, View } from "react-native";

import { Card } from "../../components/Card";
import { ProgressBar } from "../../components/ProgressBar";
import { useTranslation } from "../../i18n";
import { formatCzk } from "../profile/ProfileForm/types";
import { font, tokens } from "../../theme";
import type { ListSummary } from "./format";

/** The `D-List` summary card: what is left and its cost, the bought share, "9 из 24 уже в корзине". */
export function ListProgress({ summary }: { summary: ListSummary }) {
  const { t } = useTranslation();
  const { total, checked, left, leftCzk } = summary;
  return (
    <Card testID="list-progress">
      <View style={styles.top}>
        <Text style={styles.strong}>{left === 0 ? t("list.allDone") : t("list.left", { count: left })}</Text>
        {left > 0 ? <Text style={styles.strong}>{t("list.total", { amount: formatCzk(leftCzk) })}</Text> : null}
      </View>
      <ProgressBar value={total === 0 ? 0 : checked / total} />
      <Text style={styles.note}>{t("list.inCart", { checked, total })}</Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
  strong: { fontFamily: font.bodyExtraBold, fontSize: 15, color: tokens.ink },
  note: { fontFamily: font.body, fontSize: 13, color: tokens.muted },
});
