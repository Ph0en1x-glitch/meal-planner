import { StyleSheet, Text } from "react-native";
import Svg, { Path } from "react-native-svg";

import { Card } from "../../components/Card";
import { HeaderLink } from "../../components/ScreenHeader";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";

const SHOWN = 3;

/** The `D-List` "Есть дома: сметана, мука, лук · Изменить" strip. */
export function PantryBanner({ names, onEdit }: { names: string[]; onEdit: () => void }) {
  const { t } = useTranslation();
  const listed = names.slice(0, SHOWN).join(", ") + (names.length > SHOWN ? ` +${names.length - SHOWN}` : "");
  return (
    <Card tone="soft" style={styles.card} testID="pantry-banner">
      <Svg width={20} height={20} viewBox="0 0 24 24" accessibilityElementsHidden importantForAccessibility="no">
        <Path d="M3 10l9-6 9 6v10H3z" fill="none" stroke={tokens.olive} strokeWidth={2} />
        <Path d="M9 20v-6h6v6" fill="none" stroke={tokens.olive} strokeWidth={2} />
      </Svg>
      <Text style={styles.text} numberOfLines={2}>
        {names.length > 0 ? t("list.pantry", { names: listed }) : t("list.pantryEmpty")}
      </Text>
      <HeaderLink testID="pantry-edit" label={t("list.pantryEdit")} onPress={onEdit} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", paddingVertical: 0, minHeight: 48 },
  text: { flex: 1, fontFamily: font.bodyBold, fontSize: 14, color: tokens.ink },
});
