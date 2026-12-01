import { memo } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import { Icon } from "../../components/Icon";
import { Stepper } from "../../components/Stepper";
import { useLanguage, useTranslation } from "../../i18n";
import { tokens } from "../../theme";
import type { Unit } from "../../data/types";
import { formatQuantity } from "../../lib/format";
import { STEP } from "./usePantry";

export type PantryItemProps = {
  productId: string;
  name: string;
  quantity: number;
  unit: Unit;
  onChange: (quantity: number) => void;
  onRemove: () => void;
};

/** A pantry row: the product with a quantity stepper (100 g / 100 ml / 1 pc) and a remove button. */
export const PantryItem = memo(function PantryItem({ productId, name, quantity, unit, onChange, onRemove }: PantryItemProps) {
  const { t } = useTranslation();
  const lang = useLanguage();
  const step = STEP[unit];
  return (
    <View style={styles.row} testID={`pantry-item-${productId}`}>
      <View style={styles.stepper}>
        <Stepper
          testID={`pantry-${productId}`}
          label={name}
          value={quantity}
          step={step}
          min={Math.min(step, quantity)}
          onChange={onChange}
          formatValue={(v) => formatQuantity(v, unit, t, lang)}
        />
      </View>
      <Pressable
        testID={`pantry-${productId}-remove`}
        accessibilityRole="button"
        accessibilityLabel={t("pantry.remove", { name })}
        hitSlop={6}
        onPress={onRemove}
        style={({ pressed }) => [styles.remove, pressed && { backgroundColor: tokens.line }]}
      >
        <Icon name="close" color={tokens.muted} size={16} strokeWidth={2.6} />
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, borderBottomWidth: 1, borderBottomColor: tokens.line },
  stepper: { flex: 1 },
  remove: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
});
