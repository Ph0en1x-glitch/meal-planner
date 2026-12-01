import { useMemo, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { Notice } from "../../components/Notice";
import { PrimaryButton } from "../../components/PrimaryButton";
import { Screen } from "../../components/Screen";
import { ScreenHeader } from "../../components/ScreenHeader";
import { useLanguage, useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { DismissibleNotice } from "../../components/DismissibleNotice";
import { AddProductSheet } from "./AddProductSheet";
import { PantryItem } from "./PantryItem";
import { usePantry } from "./usePantry";

/** The Есть дома tab: products at home with a stepper each, and a search sheet to add more. */
export function PantryScreen() {
  const { t } = useTranslation();
  const lang = useLanguage();
  const pantry = usePantry();
  const [adding, setAdding] = useState(false);

  const items = useMemo(
    () =>
      (pantry.data ?? [])
        .map((i) => ({ ...i, name: i.product?.name[lang] ?? i.productId, unit: i.product?.unit ?? "g" }))
        .sort((a, b) => a.name.localeCompare(b.name, lang)),
    [pantry.data, lang],
  );
  const have = useMemo(() => new Map(items.map((i) => [i.productId, i.quantity])), [items]);

  return (
    <Screen
      testID="pantry-screen"
      footer={<PrimaryButton testID="pantry-add" label={t("pantry.add")} onPress={() => setAdding(true)} />}
    >
      <ScreenHeader title={t("tabs.pantry")} subtitle={t("pantry.subtitle")} />
      {pantry.writeError ? (
        <DismissibleNotice
          testID="pantry-write-error"
          text={t("pantry.writeError")}
          dismissLabel={t("pantry.dismiss")}
          onDismiss={pantry.dismissWriteError}
        />
      ) : null}
      {pantry.isPending ? <ActivityIndicator color={tokens.olive} style={{ marginTop: 24 }} /> : null}
      {pantry.isError && !pantry.data ? (
        <View style={styles.block}>
          <Notice tone="warning" text={t("pantry.error")} />
          <PrimaryButton variant="secondary" label={t("common.retry")} onPress={() => void pantry.refetch()} />
        </View>
      ) : null}
      {pantry.data && items.length === 0 ? <Text style={styles.empty}>{t("pantry.empty")}</Text> : null}
      {items.length > 0 ? (
        <View>
          {items.map((i) => (
            <PantryItem
              key={i.productId}
              productId={i.productId}
              name={i.name}
              quantity={i.quantity}
              unit={i.unit}
              onChange={(q) => void pantry.setQuantity(i.productId, q)}
              onRemove={() => void pantry.remove(i.productId)}
            />
          ))}
        </View>
      ) : null}
      <AddProductSheet
        visible={adding}
        have={have}
        onClose={() => setAdding(false)}
        onPick={(p) => {
          setAdding(false);
          void pantry.add(p);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  block: { gap: 12 },
  empty: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted },
});
