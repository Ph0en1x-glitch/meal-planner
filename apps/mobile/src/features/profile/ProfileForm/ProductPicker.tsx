import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { Chip, ChipGroup, type ChipTone } from "../../../components/Chip";
import { Icon } from "../../../components/Icon";
import { TextField } from "../../../components/TextField";
import { catalogQueries } from "../../../data/api/catalog";
import { useLanguage, useTranslation } from "../../../i18n";
import { font, tokens } from "../../../theme";
import { toggle } from "./types";

const DEBOUNCE_MS = 250;
const MIN_QUERY = 2;

/**
 * Names of products seen in search results or fetched by id, keyed by `${lang}:${id}`, so picked
 * products keep their label after the query changes. Ids saved in an earlier session that are not
 * known yet are fetched with getProducts.
 */
const names = new Map<string, string>();
const nameKey = (lang: string, id: string) => `${lang}:${id}`;

function useDebounced(value: string, ms: number) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export type ProductPickerProps = {
  selected: readonly string[];
  onChange: (ids: string[]) => void;
  placeholder: string;
  tone?: ChipTone;
  /** Container test id; the input is `${testID}-search`, picked chips `${testID}-picked-${id}`. */
  testID: string;
};

/** Search products by name in the current language and pick several; picked ones show as removable chips. */
export function ProductPicker({ selected, onChange, placeholder, tone = "olive", testID }: ProductPickerProps) {
  const { t } = useTranslation();
  const lang = useLanguage();
  const [query, setQuery] = useState("");
  const q = useDebounced(query.trim(), DEBOUNCE_MS);
  const enabled = q.length >= MIN_QUERY;
  const results = useQuery({ ...catalogQueries.products(q, lang), enabled });
  const unknown = selected.filter((id) => !names.has(nameKey(lang, id)));
  const saved = useQuery({ ...catalogQueries.productsByIds(unknown, lang), enabled: unknown.length > 0 });

  useEffect(() => {
    for (const p of results.data ?? []) names.set(nameKey(lang, p.id), p.name);
  }, [results.data, lang]);
  useEffect(() => {
    for (const p of saved.data ?? []) names.set(nameKey(lang, p.id), p.name);
  }, [saved.data, lang]);
  const nameOf = (id: string) => names.get(nameKey(lang, id)) ?? saved.data?.find((p) => p.id === id)?.name ?? id;

  const ink = tone === "tomato" ? tokens.tomatoInk : tokens.oliveDark;
  return (
    <View testID={testID} style={styles.wrap}>
      {selected.length > 0 ? (
        <ChipGroup>
          {selected.map((id) => {
            const name = nameOf(id);
            return (
              <Chip
                key={id}
                testID={`${testID}-picked-${id}`}
                mode="button"
                tone={tone}
                selected
                label={name}
                accessibilityLabel={t("common.remove", { label: name })}
                trailing={<Icon name="close" color={ink} size={14} strokeWidth={2.6} />}
                onPress={() => onChange(selected.filter((x) => x !== id))}
              />
            );
          })}
        </ChipGroup>
      ) : null}
      <TextField
        testID={`${testID}-search`}
        icon="search"
        value={query}
        onChangeText={setQuery}
        placeholder={placeholder}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
      />
      {enabled && results.isFetching && !results.data ? <ActivityIndicator color={tokens.olive} /> : null}
      {enabled && results.isError ? <Text style={styles.empty}>{t("common.error")}</Text> : null}
      {enabled && results.data?.length === 0 ? (
        <Text style={styles.empty}>{t("onboarding.profile.noResults")}</Text>
      ) : null}
      {enabled && results.data && results.data.length > 0 ? (
        <ChipGroup>
          {results.data.map((p) => (
            <Chip
              key={p.id}
              tone={tone}
              label={p.name}
              selected={selected.includes(p.id)}
              onPress={() => onChange(toggle(selected, p.id))}
            />
          ))}
        </ChipGroup>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  empty: { fontFamily: font.body, fontSize: 14, color: tokens.muted },
});
