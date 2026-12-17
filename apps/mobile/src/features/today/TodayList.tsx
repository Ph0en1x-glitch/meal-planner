import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { DismissibleNotice } from "../../components/DismissibleNotice";
import { Notice } from "../../components/Notice";
import { PrimaryButton } from "../../components/PrimaryButton";
import { SectionTitle } from "../../components/SectionTitle";
import { useAuth } from "../../auth/auth";
import { listMembers, type Member } from "../../data/api/family";
import { queryKeys } from "../../data/queryClient";
import { useLanguage, useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { DepartmentSection } from "../list/DepartmentSection";
import { groupByDepartment, itemName, KNOWN_DEPARTMENTS, memberLabel, packsText, summarize } from "../list/format";
import { ListItem } from "../list/ListItem";
import { ListProgress } from "../list/ListProgress";
import { useTodayList } from "./useTodayList";

/** The dish of the day's own shopping list (not the week's), with the week list's rows, ticked live. */
export function TodayList() {
  const { t } = useTranslation();
  const lang = useLanguage();
  const auth = useAuth();
  const myEmail = auth.status === "signedIn" ? auth.email : null;
  const list = useTodayList(true);
  const members = useQuery({ queryKey: queryKeys.members(), queryFn: listMembers });
  const byId = useMemo(() => new Map<string, Member>((members.data ?? []).map((m) => [m.userId, m])), [members.data]);
  const groups = useMemo(() => groupByDepartment(list.data ?? []), [list.data]);
  const summary = useMemo(() => summarize(list.data ?? []), [list.data]);

  let body: React.ReactNode;
  if (list.isPending) body = <ActivityIndicator color={tokens.olive} />;
  else if (list.isError) {
    body = (
      <>
        <Notice tone="warning" text={t("list.error")} />
        <PrimaryButton variant="secondary" label={t("common.retry")} onPress={() => void list.refetch()} />
      </>
    );
  } else if (groups.length === 0) body = <Text style={styles.empty}>{t("list.empty")}</Text>;
  else {
    body = (
      <>
        <ListProgress summary={summary} />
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
    <View style={styles.wrap} testID="today-list">
      <SectionTitle>{t("today.list.title")}</SectionTitle>
      {list.writeError ? (
        <DismissibleNotice testID="today-list-write-error" text={t("list.writeError")} dismissLabel={t("list.dismiss")} onDismiss={list.dismissWriteError} />
      ) : null}
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  empty: { fontFamily: font.body, fontSize: 15, lineHeight: 21, color: tokens.muted },
});
