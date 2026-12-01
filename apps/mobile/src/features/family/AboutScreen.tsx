import Constants from "expo-constants";
import { router } from "expo-router";
import { Linking, StyleSheet, Text } from "react-native";

import { Card } from "../../components/Card";
import { Screen } from "../../components/Screen";
import { ScreenHeader } from "../../components/ScreenHeader";
import { SectionTitle } from "../../components/SectionTitle";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { ListRow } from "./ListRow";

export const OFF_URL = "https://world.openfoodfacts.org";
export const ODBL_URL = "https://opendatacommons.org/licenses/odbl/1-0/";

const back = () => (router.canGoBack() ? router.back() : router.replace("/family"));
const open = (url: string) => void Linking.openURL(url).catch(() => {});

/** /family/about: what the app does, and the Open Food Facts (ODbL) attribution with both links. */
export function AboutScreen() {
  const { t } = useTranslation();
  const version = Constants.expoConfig?.version;
  return (
    <Screen testID="about-screen">
      <ScreenHeader onBack={back} title={t("family.about.title")} subtitle={t("family.about.body")} />
      <SectionTitle>{t("family.about.dataTitle")}</SectionTitle>
      <Card tone="olive" style={styles.credit}>
        <Text style={styles.creditTitle}>{t("family.about.off")}</Text>
        <Text style={styles.creditBody}>{t("family.about.offBody")}</Text>
      </Card>
      <Card style={styles.rows}>
        <ListRow first testID="about-off" label={t("family.about.offLink")} onPress={() => open(OFF_URL)} />
        <ListRow testID="about-odbl" label={t("family.about.odblLink")} onPress={() => open(ODBL_URL)} />
      </Card>
      {version ? <Text style={styles.version}>{`${t("common.appName")} ${version}`}</Text> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  credit: { gap: 6 },
  creditTitle: { fontFamily: font.bodyExtraBold, fontSize: 16, color: tokens.oliveDark },
  creditBody: { fontFamily: font.bodyMedium, fontSize: 14, lineHeight: 20, color: tokens.ink },
  rows: { padding: 0, gap: 0, overflow: "hidden" },
  version: { fontFamily: font.bodySemiBold, fontSize: 13, color: tokens.muted, textAlign: "center", marginTop: 8 },
});
