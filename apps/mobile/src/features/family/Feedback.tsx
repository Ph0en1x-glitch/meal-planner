import Constants from "expo-constants";
import * as Clipboard from "expo-clipboard";
import { useEffect, useState } from "react";
import { Linking, Platform, StyleSheet, Text } from "react-native";

import { Card } from "../../components/Card";
import { PrimaryButton } from "../../components/PrimaryButton";
import { FEEDBACK_EMAIL, feedbackMailto } from "../../config/feedback";
import { useLanguage, useTranslation } from "../../i18n";
import { font, tokens } from "../../theme";

/**
 * «Вопросы и предложения»: `open()` starts a mail to FEEDBACK_EMAIL with the subject and the service
 * block (version, platform, language). When no mail app opens, `failed` turns on and the screen shows
 * <FeedbackFallback> with the address and «Скопировать».
 */
export function useFeedback() {
  const { t } = useTranslation();
  const language = useLanguage();
  const [failed, setFailed] = useState(false);
  const open = async () => {
    const url = feedbackMailto({
      subject: t("feedback.subject"),
      infoTitle: t("feedback.infoTitle"),
      version: Constants.expoConfig?.version,
      platform: Platform.OS,
      platformVersion: Platform.Version,
      language,
    });
    try {
      await Linking.openURL(url);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  };
  return { open, failed };
}

/** The address with a copy button, shown when the mail app could not be opened. */
export function FeedbackFallback() {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);
  return (
    <Card tone="olive" testID="feedback-fallback" style={styles.card}>
      <Text style={styles.title} accessibilityLiveRegion="polite">{t("feedback.fallbackTitle")}</Text>
      <Text style={styles.body}>{t("feedback.fallbackBody")}</Text>
      <Text style={styles.email} selectable testID="feedback-email">{FEEDBACK_EMAIL}</Text>
      <PrimaryButton
        testID="feedback-copy"
        variant="secondary"
        label={copied ? t("feedback.copied") : t("feedback.copy")}
        onPress={() => {
          Clipboard.setStringAsync(FEEDBACK_EMAIL)
            .then(() => setCopied(true))
            .catch(() => {});
        }}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 6 },
  title: { fontFamily: font.bodyExtraBold, fontSize: 16, color: tokens.oliveDark },
  body: { fontFamily: font.bodyMedium, fontSize: 14, lineHeight: 20, color: tokens.ink },
  email: { fontFamily: font.bodyExtraBold, fontSize: 17, color: tokens.ink, marginVertical: 4 },
});
