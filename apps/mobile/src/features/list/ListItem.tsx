import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { Icon } from "../../components/Icon";
import { formatCzk } from "../profile/ProfileForm/types";
import { font, tokens } from "../../theme";

export type ListItemProps = {
  productId: string;
  /** "Творог 250 г × 2" */
  label: string;
  priceCzk: number;
  checked: boolean;
  /** "Пётр взял(а)", shown under a checked item. */
  checkedByText?: string;
  onToggle: () => void;
};

/** A `D-List` row: 52 high, 22 px checkbox, name with packs (struck through once bought), price. */
export const ListItem = memo(function ListItem({ productId, label, priceCzk, checked, checkedByText, onToggle }: ListItemProps) {
  return (
    <Pressable
      testID={`item-${productId}`}
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={checkedByText ? `${label}, ${checkedByText}` : label}
      onPress={onToggle}
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
    >
      <View style={[styles.box, checked && styles.boxOn]}>
        {checked ? <Icon name="check" color={tokens.bg} size={16} strokeWidth={3} /> : null}
      </View>
      <View style={styles.texts}>
        <Text style={[styles.name, checked && styles.nameDone]}>{label}</Text>
        {checked && checkedByText ? <Text style={styles.by}>{checkedByText}</Text> : null}
      </View>
      {priceCzk > 0 ? <Text style={styles.price}>{formatCzk(priceCzk)}</Text> : null}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52 },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: tokens.muted,
    alignItems: "center",
    justifyContent: "center",
  },
  boxOn: { backgroundColor: tokens.olive, borderColor: tokens.olive },
  texts: { flex: 1 },
  name: { fontFamily: font.body, fontSize: 15, color: tokens.ink },
  nameDone: { textDecorationLine: "line-through", color: tokens.muted },
  by: { fontFamily: font.bodyBold, fontSize: 12, color: tokens.tomatoInk },
  price: { fontFamily: font.body, fontSize: 14, color: tokens.muted },
});
