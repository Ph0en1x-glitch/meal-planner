import { Tabs } from "expo-router/js-tabs";

import { TabBar } from "../../src/components/TabBar";
import { usePlanSync } from "../../src/features/menu/usePlanSync";
import { TAB_ROUTES } from "../../src/navigation/routes";
import { useTranslation } from "../../src/i18n";
import { tokens } from "../../src/theme";

export default function TabsLayout() {
  const { t } = useTranslation();
  usePlanSync();
  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: tokens.bg } }}
    >
      {TAB_ROUTES.map((name) => (
        <Tabs.Screen key={name} name={name} options={{ title: t(`tabs.${name}`) }} />
      ))}
    </Tabs>
  );
}
