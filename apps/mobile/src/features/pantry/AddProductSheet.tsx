import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Icon } from "../../components/Icon";
import { TextField } from "../../components/TextField";
import { catalogQueries, type ProductHit } from "../../data/api/catalog";
import { useLanguage, useTranslation } from "../../i18n";
import { font, radius, tokens } from "../../theme";
import { formatQuantity } from "../../lib/format";

const DEBOUNCE_MS = 250;
const MIN_QUERY = 2;

export type AddProductSheetProps = {
  visible: boolean;
  onClose: () => void;
  onPick: (product: ProductHit) => void;
  /** Quantities already at home, by product id (shown next to a hit). */
  have: ReadonlyMap<string, number>;
};

/** A bottom sheet to search products by name in the current language and add one to the pantry. */
export function AddProductSheet({ visible, onClose, onPick, have }: AddProductSheetProps) {
  const { t } = useTranslation();
  const lang = useLanguage();
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setQ(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [query]);
  useEffect(() => {
    if (!visible) setQuery("");
  }, [visible]);
  const enabled = visible && q.length >= MIN_QUERY;
  const results = useQuery({ ...catalogQueries.products(q, lang), enabled });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.backdrop} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel={t("pantry.close")} onPress={onClose} />
        <View style={[styles.sheet, { paddingBottom: Math.max(24, insets.bottom + 12) }]} testID="pantry-sheet">
          <View style={styles.head}>
            <Text accessibilityRole="header" style={styles.title}>
              {t("pantry.add")}
            </Text>
            <Pressable
              testID="pantry-sheet-close"
              accessibilityRole="button"
              accessibilityLabel={t("pantry.close")}
              onPress={onClose}
              hitSlop={6}
              style={styles.close}
            >
              <Icon name="close" color={tokens.ink} size={20} />
            </Pressable>
          </View>
          <TextField
            testID="pantry-search"
            icon="search"
            value={query}
            onChangeText={setQuery}
            placeholder={t("pantry.search")}
            autoFocus
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
          />
          <ScrollView style={styles.results} keyboardShouldPersistTaps="handled">
            {!enabled ? <Text style={styles.hint}>{t("pantry.searchHint")}</Text> : null}
            {enabled && results.isFetching && !results.data ? <ActivityIndicator color={tokens.olive} /> : null}
            {enabled && results.isError ? <Text style={styles.hint}>{t("common.error")}</Text> : null}
            {enabled && results.data?.length === 0 ? <Text style={styles.hint}>{t("pantry.noResults")}</Text> : null}
            {enabled
              ? results.data?.map((p) => {
                  const qty = have.get(p.id);
                  return (
                    <Pressable
                      key={p.id}
                      testID={`pantry-hit-${p.id}`}
                      accessibilityRole="button"
                      onPress={() => onPick(p)}
                      style={({ pressed }) => [styles.hit, pressed && { backgroundColor: tokens.chip }]}
                    >
                      <View style={styles.hitTexts}>
                        <Text style={styles.hitName}>{p.name}</Text>
                        {qty !== undefined ? (
                          <Text style={styles.hint}>{t("pantry.have", { quantity: formatQuantity(qty, p.unit, t, lang) })}</Text>
                        ) : null}
                      </View>
                      <View style={styles.plus}>
                        <Icon name="plus" color={tokens.bg} size={16} strokeWidth={2.6} />
                      </View>
                    </Pressable>
                  );
                })
              : null}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(29, 38, 24, 0.35)" },
  sheet: {
    backgroundColor: tokens.bg,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: 20,
    paddingHorizontal: 20,
    gap: 14,
    maxHeight: "85%",
    minHeight: "60%",
  },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontFamily: font.headingBold, fontSize: 20, color: tokens.ink },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: tokens.chip, alignItems: "center", justifyContent: "center" },
  results: { flexGrow: 0 },
  hint: { fontFamily: font.body, fontSize: 13, color: tokens.muted },
  hit: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 52, borderRadius: radius.sm, paddingHorizontal: 4 },
  hitTexts: { flex: 1, gap: 2 },
  hitName: { fontFamily: font.bodySemiBold, fontSize: 15, color: tokens.ink },
  plus: { width: 32, height: 32, borderRadius: 16, backgroundColor: tokens.olive, alignItems: "center", justifyContent: "center" },
});
