import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { PrimaryButton } from "../../../components/PrimaryButton";
import { useTranslation } from "../../../i18n";
import { font, tokens } from "../../../theme";

/** Loading spinner or an error with retry for a catalog list. */
export function CatalogState({ error, onRetry }: { error: boolean; onRetry: () => void }) {
  const { t } = useTranslation();
  if (!error) return <ActivityIndicator color={tokens.olive} style={{ alignSelf: "flex-start" }} />;
  return (
    <View style={styles.row}>
      <Text style={styles.text}>{t("common.error")}</Text>
      <PrimaryButton variant="ghost" label={t("common.retry")} onPress={onRetry} style={styles.btn} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8 },
  text: { fontFamily: font.body, fontSize: 14, color: tokens.muted, flex: 1 },
  btn: { height: 44 },
});
