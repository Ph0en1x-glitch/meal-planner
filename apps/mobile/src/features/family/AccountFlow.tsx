import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { type EmailCodeMode, sendEmailCode, useAuth, verifyEmailCode } from "../../auth/auth";
import { Card } from "../../components/Card";
import { Notice } from "../../components/Notice";
import { PrimaryButton } from "../../components/PrimaryButton";
import { Screen } from "../../components/Screen";
import { ScreenHeader } from "../../components/ScreenHeader";
import { TextField } from "../../components/TextField";
import { ApiError } from "../../data/errors";
import { resetHouseholdData } from "../../data/reset";
import { useLanguage, useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";
import { CodeInput } from "./CodeInput";
import { useConfirm } from "./ConfirmDialog";
import { authErrorKey, looksLikeEmail } from "./errors";

export const RESEND_SECONDS = 60;
const CODE_LENGTH = 6;

export type AccountFlowProps = {
  /** upgrade: save this anonymous user's account. signIn: "I already have an account". */
  initialMode?: EmailCodeMode;
  onBack: () => void;
  /** After a successful verify (for signIn, after resetHouseholdData). */
  onDone?: (mode: EmailCodeMode) => void;
  eyebrow?: string;
  /** A note above the email field (e.g. "a family needs an account"). */
  intro?: string;
};

/**
 * The account step, two screens: email, then a 6-digit code with a 60 s resend timer.
 * - upgrade keeps the user id and data; `email_exists` offers signIn instead.
 * - signIn replaces this phone's anonymous data with the account's: warn first, and after the verify
 *   reset the local household data. A signed-out phone has nothing to replace, so it just signs in.
 * Completion is visible through useAuth() (the user is no longer anonymous); callers derive their next
 * screen from that, so a remount caused by switching user loses nothing.
 */
export function AccountFlow({ initialMode = "upgrade", onBack, onDone, eyebrow, intro }: AccountFlowProps) {
  const { t } = useTranslation();
  const lang = useLanguage();
  const auth = useAuth();
  const { dialog, ask } = useConfirm();
  const signedOut = auth.status === "signedOut";
  const hasLocalData = auth.status === "signedIn" && auth.isAnonymous;

  const [mode, setMode] = useState<EmailCodeMode>(signedOut ? "signIn" : initialMode);
  const warned = useRef(false);
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emailExists, setEmailExists] = useState(false);
  const [left, setLeft] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTimer = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stopTimer, []);

  const startTimer = () => {
    stopTimer();
    setLeft(RESEND_SECONDS);
    timer.current = setInterval(() => {
      setLeft((s) => {
        if (s <= 1) stopTimer();
        return Math.max(0, s - 1);
      });
    }, 1000);
  };

  /** signIn while this phone holds anonymous data: confirm once that it will be replaced. */
  const confirmReplace = async (): Promise<boolean> => {
    if (!hasLocalData || warned.current) return true;
    const ok = await ask({
      title: t("family.account.replaceTitle"),
      body: t("family.account.replaceBody"),
      confirmLabel: t("family.account.replaceConfirm"),
      destructive: true,
    });
    warned.current = ok;
    return ok;
  };

  const send = async (m: EmailCodeMode = mode) => {
    const address = email.trim();
    setError(null);
    if (!looksLikeEmail(address)) {
      setError(t("family.account.errors.invalidEmail"));
      return;
    }
    if (m === "signIn" && !(await confirmReplace())) return;
    setBusy(true);
    try {
      await sendEmailCode(address, lang, m);
      setEmailExists(false);
      setCode("");
      setStep("code");
      startTimer();
    } catch (err) {
      if (m === "upgrade" && err instanceof ApiError && err.code === "email_exists") setEmailExists(true);
      else setError(t(authErrorKey(err, "email")));
    } finally {
      setBusy(false);
    }
  };

  const signInInstead = async () => {
    if (!(await confirmReplace())) return;
    setMode("signIn");
    setEmailExists(false);
    await send("signIn");
  };

  const verify = async () => {
    if (code.length !== CODE_LENGTH || busy) return;
    setBusy(true);
    setError(null);
    try {
      await verifyEmailCode(email.trim(), code, mode);
      stopTimer();
      if (mode === "signIn") await resetHouseholdData();
      onDone?.(mode);
    } catch (err) {
      setError(t(authErrorKey(err, "code")));
      setBusy(false);
    }
  };

  if (step === "code") {
    return (
      <Screen
        testID="account-code-step"
        footer={
          <>
            <PrimaryButton
              testID="account-verify"
              label={t("family.account.verify")}
              busy={busy}
              disabled={code.length !== CODE_LENGTH}
              onPress={() => void verify()}
            />
            <PrimaryButton
              testID="account-change-email"
              variant="ghost"
              label={t("family.account.changeEmail")}
              onPress={() => {
                stopTimer();
                setError(null);
                setStep("email");
              }}
            />
          </>
        }
      >
        <ScreenHeader
          onBack={() => {
            stopTimer();
            setError(null);
            setStep("email");
          }}
          eyebrow={eyebrow}
          title={t("family.account.codeTitle")}
          subtitle={t("family.account.codeSubtitle", { email: email.trim() })}
        />
        <CodeInput
          testID="account-code"
          value={code}
          onChange={(c) => {
            setCode(c);
            setError(null);
          }}
          length={CODE_LENGTH}
          accessibilityLabel={t("family.account.codeLabel")}
          autoFocus
        />
        {error ? <ErrorText testID="account-error" text={error} /> : null}
        <Pressable
          testID="account-resend"
          accessibilityRole="button"
          disabled={left > 0 || busy}
          accessibilityState={{ disabled: left > 0 || busy }}
          onPress={() => void send()}
          hitSlop={8}
          style={styles.resend}
        >
          <Text style={[styles.resendText, left > 0 && styles.resendWaiting]}>
            {left > 0 ? t("family.account.resendIn", { seconds: left }) : t("family.account.resend")}
          </Text>
        </Pressable>
        {dialog}
      </Screen>
    );
  }

  return (
    <Screen
      testID="account-email-step"
      footer={
        <>
          <PrimaryButton testID="account-send" label={t("family.account.sendCode")} busy={busy} onPress={() => void send()} />
          {mode === "upgrade" && !signedOut ? (
            <PrimaryButton
              testID="account-have-account"
              variant="ghost"
              label={t("family.account.haveAccount")}
              onPress={() => {
                setMode("signIn");
                setEmailExists(false);
                setError(null);
              }}
            />
          ) : null}
        </>
      }
    >
      <ScreenHeader
        onBack={onBack}
        eyebrow={eyebrow}
        title={t("family.account.emailTitle")}
        subtitle={mode === "upgrade" ? t("family.account.emailSubtitleUpgrade") : t("family.account.emailSubtitleSignIn")}
      />
      {intro ? <Notice text={intro} /> : null}
      <TextField
        testID="account-email"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setError(null);
          setEmailExists(false);
        }}
        placeholder={t("family.account.emailPlaceholder")}
        accessibilityLabel={t("family.account.emailTitle")}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="send"
        onSubmitEditing={() => void send()}
      />
      {error ? <ErrorText testID="account-error" text={error} /> : null}
      {mode === "signIn" && hasLocalData ? <Notice tone="warning" text={t("family.account.replaceBody")} /> : null}
      {emailExists ? (
        <Card tone="tomato" testID="account-email-exists">
          <Text style={styles.existsTitle}>{t("family.account.emailExistsTitle")}</Text>
          <Text style={styles.existsBody}>{t("family.account.emailExistsBody")}</Text>
          <View style={styles.existsAction}>
            <PrimaryButton
              testID="account-sign-in-instead"
              variant="secondary"
              label={t("family.account.signInInstead")}
              onPress={() => void signInInstead()}
            />
          </View>
        </Card>
      ) : null}
      {dialog}
    </Screen>
  );
}

function ErrorText({ text, testID }: { text: string; testID: string }) {
  return (
    <Text testID={testID} accessibilityLiveRegion="polite" style={styles.error}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  error: { fontFamily: font.bodySemiBold, fontSize: 14, lineHeight: 19, color: tokens.tomatoInk },
  resend: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  resendText: { fontFamily: font.bodyExtraBold, fontSize: 14, color: tokens.olive },
  resendWaiting: { color: tokens.muted, fontFamily: font.bodySemiBold },
  existsTitle: { fontFamily: font.bodyExtraBold, fontSize: 15, color: tokens.tomatoInk },
  existsBody: { fontFamily: font.bodyMedium, fontSize: 14, lineHeight: 19, color: tokens.tomatoInk },
  existsAction: { marginTop: 4 },
});
