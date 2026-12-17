import { useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../../auth/auth";
import { Card } from "../../components/Card";
import { Avatar, MemberAvatars } from "../../components/MemberAvatars";
import { PrimaryButton } from "../../components/PrimaryButton";
import { Screen } from "../../components/Screen";
import { ScreenHeader } from "../../components/ScreenHeader";
import { SectionTitle } from "../../components/SectionTitle";
import { TextField } from "../../components/TextField";
import { leaveHousehold, listMembers, type Member, setMyName } from "../../data/api/family";
import { useHouseholdEpoch } from "../../data/householdEpoch";
import { queryKeys } from "../../data/queryClient";
import { useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { markHowtoSeen } from "../howto/howtoFlag";
import { HowtoOverlay } from "../howto/HowtoOverlay";
import { clearOnboardingDone } from "../profile/onboardingFlag";
import { useMenuMode } from "../today/menuMode";
import { useConfirm } from "./ConfirmDialog";
import { FeedbackFallback, useFeedback } from "./Feedback";
import { InviteCard } from "./InviteCard";
import { ListRow } from "./ListRow";
import { ACCOUNT_FOR_INVITE, useInvite } from "./useInvite";

const NAME_MAX = 40;

/**
 * The Family tab: members and my name, account, invite, join, settings, about, leave.
 * Keyed on the household epoch: after a join or leave, local state (an invite code) starts fresh.
 */
export function FamilyScreen() {
  const epoch = useHouseholdEpoch();
  return <FamilyContent key={epoch} />;
}

function FamilyContent() {
  const { t } = useTranslation();
  const auth = useAuth();
  const anonymous = auth.status !== "signedIn" || auth.isAnonymous;
  const members = useQuery({ queryKey: queryKeys.members(), queryFn: listMembers });
  const list = members.data ?? [];
  const invite = useInvite();
  const { dialog, ask } = useConfirm();
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState<string | null>(null);
  const feedback = useFeedback();
  // «Как пользоваться» opens the tutorial of the Меню mode in use.
  const [menuMode] = useMenuMode();
  const howtoMode = menuMode ?? "week";
  const [howtoOpen, setHowtoOpen] = useState(false);
  const closeHowto = () => {
    setHowtoOpen(false);
    if (auth.status === "signedIn") void markHowtoSeen(howtoMode, auth.userId);
  };

  const onInvite = () => {
    if (anonymous) router.push(ACCOUNT_FOR_INVITE);
    else void invite.create();
  };

  const leave = async () => {
    setLeaveError(null);
    setLeaving(true);
    try {
      // Leave is offered only with other members (list.length > 1), so the household stays with them.
      const ok = await ask({
        title: t("family.leave.title"),
        body: t("family.leave.body"),
        confirmLabel: t("family.leave.confirm"),
        destructive: true,
      });
      if (!ok) return;
      await leaveHousehold(); // also drops the queue and caches of the old household
    } catch {
      setLeaveError(t("family.leave.error"));
      return;
    } finally {
      setLeaving(false);
    }
    // A fresh solo household has default settings and no menu: set it up again. The leave itself
    // already succeeded, so a failure here is not reported as "couldn't leave".
    await clearOnboardingDone().catch(() => {});
  };

  return (
    <Screen testID="family-screen">
      <ScreenHeader
        title={t("family.title")}
        subtitle={t("family.subtitle")}
        right={list.length > 0 ? <MemberAvatars members={list} myEmail={auth.status === "signedIn" ? auth.email : null} /> : undefined}
      />

      <Card testID="family-members">
        <SectionTitle>{t("family.members")}</SectionTitle>
        {members.isPending ? (
          <ActivityIndicator color={tokens.olive} />
        ) : members.isError ? (
          <View style={styles.inline}>
            <Text style={styles.muted}>{t("family.membersError")}</Text>
            <Pressable accessibilityRole="button" onPress={() => void members.refetch()} hitSlop={8}>
              <Text style={styles.link}>{t("common.retry")}</Text>
            </Pressable>
          </View>
        ) : (
          list.map((m, i) => <MemberRow key={m.userId} member={m} index={i} />)
        )}
        {list.some((m) => m.isMe) ? <NameEditor me={list.find((m) => m.isMe)!} /> : null}
        {!anonymous && auth.status === "signedIn" && auth.email ? (
          <Text style={styles.muted}>{t("family.account.signedInAs", { email: auth.email })}</Text>
        ) : null}
      </Card>

      {anonymous ? (
        <Card testID="family-account" style={styles.accountCard}>
          <Text style={styles.cardTitle}>{t("family.account.cardTitle")}</Text>
          <Text style={styles.cardBody}>{t("family.account.cardBody")}</Text>
          <PrimaryButton testID="family-account-save" label={t("family.account.save")} onPress={() => router.push("/family/account")} />
          <PrimaryButton
            testID="family-account-sign-in"
            variant="ghost"
            label={t("family.account.haveAccount")}
            onPress={() => router.push("/family/account?mode=signIn")}
          />
        </Card>
      ) : null}

      <InviteCard code={invite.code} busy={invite.busy} error={invite.error} onCreate={onInvite} />

      <Card style={styles.rows}>
        <ListRow first testID="family-join" label={t("family.rows.join")} onPress={() => router.push("/family/join")} />
        <ListRow
          testID="family-settings"
          label={t("family.rows.settings")}
          hint={t("family.rows.settingsHint")}
          onPress={() => router.push("/family/settings")}
        />
        <ListRow testID="family-howto" label={t("howto.row")} hint={t("howto.rowHint")} onPress={() => setHowtoOpen(true)} />
        <ListRow testID="family-feedback" label={t("feedback.row")} hint={t("feedback.rowHint")} onPress={() => void feedback.open()} />
        <ListRow testID="family-about" label={t("family.rows.about")} onPress={() => router.push("/family/about")} />
      </Card>
      {feedback.failed ? <FeedbackFallback /> : null}

      {!anonymous && list.length > 1 ? (
        <Pressable
          testID="family-leave"
          accessibilityRole="button"
          disabled={leaving}
          onPress={() => void leave()}
          style={({ pressed }) => [styles.leave, pressed && { backgroundColor: tokens.tomatoSoft }]}
        >
          {leaving ? <ActivityIndicator color={tokens.tomato} /> : <Text style={styles.leaveText}>{t("family.leave.button")}</Text>}
        </Pressable>
      ) : null}
      {leaveError ? (
        <Text testID="family-leave-error" style={styles.error}>
          {leaveError}
        </Text>
      ) : null}
      {dialog}
      <HowtoOverlay mode={howtoMode} visible={howtoOpen} onClose={closeHowto} />
    </Screen>
  );
}

function MemberRow({ member, index }: { member: Member; index: number }) {
  const { t } = useTranslation();
  const name = member.displayName?.trim() || t("family.noName");
  return (
    <View style={styles.member}>
      <Avatar member={member} index={index} size={40} />
      <Text style={[styles.memberName, !member.displayName && styles.mutedName]} numberOfLines={1}>
        {name}
      </Text>
      {member.isMe ? <Text style={styles.you}>{t("family.you")}</Text> : null}
    </View>
  );
}

function NameEditor({ me }: { me: Member }) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const [name, setName] = useState(me.displayName ?? "");
  const [state, setState] = useState<"idle" | "busy" | "saved" | "error">("idle");
  useEffect(() => setName(me.displayName ?? ""), [me.displayName]);

  const trimmed = name.trim();
  const changed = trimmed.length > 0 && trimmed !== (me.displayName ?? "");

  const save = async () => {
    if (!changed) return;
    setState("busy");
    try {
      await setMyName(trimmed);
      setState("saved");
      await qc.invalidateQueries({ queryKey: queryKeys.members() });
    } catch {
      setState("error");
    }
  };

  return (
    <View style={styles.nameBlock}>
      <Text style={styles.nameLabel}>{t("family.name.label")}</Text>
      <View style={styles.nameRow}>
        <View style={styles.flex}>
          <TextField
            testID="family-name"
            value={name}
            onChangeText={(v) => {
              setName(v);
              setState("idle");
            }}
            maxLength={NAME_MAX}
            placeholder={t("family.name.placeholder")}
            accessibilityLabel={t("family.name.label")}
            autoCapitalize="words"
            returnKeyType="done"
            onSubmitEditing={() => void save()}
          />
        </View>
        <PrimaryButton
          testID="family-name-save"
          variant="secondary"
          label={state === "saved" && !changed ? t("family.name.saved") : t("family.name.save")}
          busy={state === "busy"}
          disabled={!changed}
          onPress={() => void save()}
          style={styles.nameSave}
        />
      </View>
      {state === "error" ? <Text style={styles.error}>{t("family.name.error")}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  inline: { flexDirection: "row", alignItems: "center", gap: 12, flexWrap: "wrap" },
  muted: { fontFamily: font.bodyMedium, fontSize: 14, lineHeight: 19, color: tokens.muted },
  link: { fontFamily: font.bodyExtraBold, fontSize: 14, color: tokens.olive },
  member: { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 48 },
  memberName: { flexShrink: 1, fontFamily: font.bodyBold, fontSize: 16, color: tokens.ink },
  mutedName: { color: tokens.muted },
  you: {
    fontFamily: font.bodyExtraBold,
    fontSize: 12,
    color: tokens.oliveDark,
    backgroundColor: tokens.oliveSoft,
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 10,
    overflow: "hidden",
  },
  nameBlock: { gap: 6, marginTop: 4 },
  nameLabel: { fontFamily: font.bodySemiBold, fontSize: 13, color: tokens.muted },
  nameRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  nameSave: { height: 50, borderRadius: 25, paddingHorizontal: 16 },
  accountCard: { borderColor: tokens.olive, borderWidth: 2, gap: 8 },
  cardTitle: { fontFamily: font.headingBold, fontSize: 17, lineHeight: 22, color: tokens.ink },
  cardBody: { fontFamily: font.bodyMedium, fontSize: 14, lineHeight: 20, color: tokens.muted, marginBottom: 4 },
  rows: { padding: 0, gap: 0, overflow: "hidden" },
  leave: { height: 54, borderRadius: 27, borderWidth: 2, borderColor: tokens.tomatoSoft, alignItems: "center", justifyContent: "center" },
  leaveText: { fontFamily: font.bodyExtraBold, fontSize: 15, color: tokens.tomato },
  error: { fontFamily: font.bodySemiBold, fontSize: 13, color: tokens.tomatoInk },
});
