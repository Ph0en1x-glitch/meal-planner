import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useMemo } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../auth/auth";
import { Notice } from "../../components/Notice";
import { PrimaryButton } from "../../components/PrimaryButton";
import { Screen } from "../../components/Screen";
import { listMembers, type Member } from "../../data/api/family";
import { getPlan } from "../../data/api/plan";
import { useOnline } from "../../data/offlineQueue";
import { queryKeys } from "../../data/queryClient";
import { useLanguage, useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { usePantry } from "../pantry/usePantry";
import { DepartmentSection } from "./DepartmentSection";
import { DismissibleNotice } from "./DismissibleNotice";
import { groupByDepartment, itemName, KNOWN_DEPARTMENTS, memberLabel, packsText, summarize } from "./format";
import { ListItem } from "./ListItem";
import { ListProgress } from "./ListProgress";
import { MemberAvatars } from "./MemberAvatars";
import { PantryBanner } from "./PantryBanner";
import { useShoppingList } from "./useShoppingList";

/** The Покупки tab (`D-List`): the shopping list of today's plan, shared live with the household. */
export function ShoppingListScreen() {
  const { t } = useTranslation();
  const lang = useLanguage();
  const router = useRouter();
  const auth = useAuth();
  const online = useOnline();
  const myEmail = auth.status === "signedIn" ? auth.email : null;

  const plan = useQuery({ queryKey: queryKeys.plan(), queryFn: () => getPlan() });
  const planId = plan.data?.id;
  const list = useShoppingList(planId);
  const members = useQuery({ queryKey: queryKeys.members(), queryFn: listMembers });
  const pantry = usePantry();

  const byId = useMemo(() => new Map<string, Member>((members.data ?? []).map((m) => [m.userId, m])), [members.data]);
  const groups = useMemo(() => groupByDepartment(list.data ?? []), [list.data]);
  const summary = useMemo(() => summarize(list.data ?? []), [list.data]);
  const pantryNames = (pantry.data ?? [])
    .map((i) => (i.product?.name[lang] ?? i.productId).toLocaleLowerCase(lang))
    .sort((a, b) => a.localeCompare(b, lang));

  const header = (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.title}>
        {t("tabs.list")}
      </Text>
      <MemberAvatars labels={(members.data ?? []).map((m) => memberLabel(m, myEmail))} />
    </View>
  );

  let body: React.ReactNode;
  if (plan.isPending || (planId && list.isPending)) {
    body = <ActivityIndicator color={tokens.olive} style={styles.spinner} />;
  } else if (plan.isError || list.isError) {
    body = (
      <View style={styles.block}>
        <Notice tone="warning" text={t("list.error")} />
        <PrimaryButton
          variant="secondary"
          label={t("common.retry")}
          onPress={() => void (plan.isError ? plan.refetch() : list.refetch())}
        />
      </View>
    );
  } else if (!planId) {
    body = (
      <View style={styles.block} testID="list-no-plan">
        <Text style={styles.emptyTitle}>{t("list.noPlan.title")}</Text>
        <Text style={styles.emptyBody}>{t("list.noPlan.body")}</Text>
        <PrimaryButton testID="list-to-menu" label={t("list.noPlan.action")} onPress={() => router.navigate("/menu")} />
      </View>
    );
  } else {
    body = (
      <>
        <ListProgress summary={summary} />
        <PantryBanner names={pantryNames} onEdit={() => router.navigate("/pantry")} />
        {groups.length === 0 ? <Text style={styles.emptyBody}>{t("list.empty")}</Text> : null}
        {groups.map((g) => (
          <DepartmentSection
            key={g.department}
            department={g.department}
            title={t(`list.departments.${KNOWN_DEPARTMENTS.includes(g.department) ? g.department : "other"}`)}
          >
            {g.items.map((item) => (
              <ListItem
                key={item.product_id}
                productId={item.product_id}
                label={`${itemName(item, lang)} ${packsText(item, t, lang)}`}
                priceCzk={item.cost_czk}
                checked={item.checked}
                checkedByText={
                  item.checked && item.checked_by
                    ? t("list.checkedBy", { name: memberLabel(byId.get(item.checked_by), myEmail) })
                    : undefined
                }
                onToggle={() => void list.toggle(item)}
              />
            ))}
          </DepartmentSection>
        ))}
      </>
    );
  }

  return (
    <Screen testID="list-screen">
      {header}
      {!online ? <Notice text={t("list.offline")} testID="list-offline" /> : null}
      {list.writeError ? (
        <DismissibleNotice
          testID="list-write-error"
          text={t("list.writeError")}
          dismissLabel={t("list.dismiss")}
          onDismiss={list.dismissWriteError}
        />
      ) : null}
      {body}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 36 },
  title: { fontFamily: font.headingBold, fontSize: 25, lineHeight: 30, color: tokens.ink },
  spinner: { marginTop: 24 },
  block: { gap: 12 },
  emptyTitle: { fontFamily: font.headingBold, fontSize: 20, color: tokens.ink },
  emptyBody: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted },
});
