import { StyleSheet, Text, View } from "react-native";

import type { RecipeIngredient } from "../../data/api/catalog";
import { useLanguage, useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { formatQuantity } from "../../lib/format";
import { scaleQuantity } from "./format";

/**
 * The ingredients for the slot's servings (`quantity × servings / recipeServings`, rounded per unit),
 * name left and amount right (`D-Recipe`). Products in the pantry are muted and marked "at home".
 */
export function IngredientList({ ingredients, servings, recipeServings, atHome }: {
  ingredients: readonly RecipeIngredient[];
  servings: number | null;
  recipeServings: number;
  atHome: ReadonlySet<string>;
}) {
  const { t } = useTranslation();
  const lang = useLanguage();
  if (ingredients.length === 0) return <Text style={styles.empty}>{t("recipe.noIngredients")}</Text>;
  return (
    <View style={styles.list} testID="ingredient-list">
      {ingredients.map((i) => {
        const home = atHome.has(i.productId);
        const amount = formatQuantity(scaleQuantity(i.quantity, i.unit, servings, recipeServings), i.unit, t, lang);
        return (
          <View key={i.productId} style={styles.row} testID={`ingredient-${i.productId}`}>
            <Text style={[styles.name, home && styles.muted]}>
              {i.name}
              {home ? <Text style={styles.home}>{` ${t("recipe.atHome")}`}</Text> : null}
            </Text>
            <Text style={[styles.amount, home && styles.muted]}>{amount}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: 10 },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: 12 },
  name: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.ink, flexShrink: 1 },
  amount: { fontFamily: font.bodyExtraBold, fontSize: 15, lineHeight: 21, color: tokens.ink },
  muted: { color: tokens.muted },
  home: { fontFamily: font.bodyExtraBold, fontSize: 12, color: tokens.olive },
  empty: { fontFamily: font.body, fontSize: 15, color: tokens.muted },
});
