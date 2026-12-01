import { useQuery } from "@tanstack/react-query";
import { StyleSheet, Text, View } from "react-native";

import { Chip, ChipGroup } from "../../../components/Chip";
import { Notice } from "../../../components/Notice";
import { SectionTitle } from "../../../components/SectionTitle";
import { catalogQueries } from "../../../data/api/catalog";
import { useLanguage, useTranslation } from "../../../i18n";
import { font, tokens } from "../../../theme";
import { GLUTEN_GROUP_ID } from "../defaults";
import { CatalogState } from "./CatalogState";
import { ProductPicker } from "./ProductPicker";
import { toggle, type SectionProps } from "./types";

/**
 * Allergen groups first, then single products (docs/backend.md, App obligations), with the
 * may-contain note always shown and the coeliac notice next to a selected gluten group.
 */
export function AllergiesSection({ value, onChange }: SectionProps) {
  const { t } = useTranslation();
  const lang = useLanguage();
  const groups = useQuery(catalogQueries.allergyGroups(lang));
  const blocked = value.blocked_group_ids;

  return (
    <View style={{ gap: 14 }}>
      <View testID="allergy-groups" style={styles.block}>
        <SectionTitle>{t("onboarding.profile.allergies.groups")}</SectionTitle>
        <Text style={styles.hint}>{t("onboarding.profile.allergies.groupsHint")}</Text>
        {groups.data ? (
          <ChipGroup>
            {groups.data.map((g) => (
              <Chip
                key={g.id}
                testID={`group-${g.id}`}
                tone="tomato"
                label={g.name}
                selected={blocked.includes(g.id)}
                onPress={() => onChange({ blocked_group_ids: toggle(blocked, g.id) })}
              />
            ))}
          </ChipGroup>
        ) : (
          <CatalogState error={groups.isError} onRetry={() => void groups.refetch()} />
        )}
      </View>
      {blocked.includes(GLUTEN_GROUP_ID) ? (
        <Notice
          testID="coeliac-notice"
          tone="warning"
          title={t("onboarding.profile.allergies.coeliacTitle")}
          text={t("onboarding.profile.allergies.coeliac")}
        />
      ) : null}
      <Notice testID="may-contain-note" text={t("onboarding.profile.allergies.mayContain")} />
      <View style={styles.block}>
        <SectionTitle>{t("onboarding.profile.allergies.products")}</SectionTitle>
        <ProductPicker
          testID="allergy-products"
          tone="tomato"
          placeholder={t("onboarding.profile.search")}
          selected={value.blocked_product_ids}
          onChange={(ids) => onChange({ blocked_product_ids: ids })}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 10 },
  hint: { fontFamily: font.body, fontSize: 13, color: tokens.muted, marginTop: -4 },
});
