import Constants from "expo-constants";
import * as Clipboard from "expo-clipboard";
import { Linking, Platform } from "react-native";

import { FEEDBACK_EMAIL, feedbackMailto } from "../../config/feedback";
import { useLanguage, useTranslation } from "../../i18n";
import type { ConfirmOptions } from "./ConfirmDialog";

/**
 * «Вопросы и предложения»: starts a mail to FEEDBACK_EMAIL with the subject and the service block
 * (version, platform, language). When no mail app opens, the screen's confirm dialog shows the
 * address with «Скопировать» (a dialog, so it is seen wherever the page is scrolled).
 */
export function useFeedback(ask: (o: ConfirmOptions) => Promise<boolean>) {
  const { t } = useTranslation();
  const language = useLanguage();
  return async () => {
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
      return;
    } catch {
      // No mail app: offer the address.
    }
    const copy = await ask({
      title: t("feedback.fallbackTitle"),
      body: `${t("feedback.fallbackBody")}\n${FEEDBACK_EMAIL}`,
      confirmLabel: t("feedback.copy"),
    });
    if (copy) await Clipboard.setStringAsync(FEEDBACK_EMAIL).catch(() => {});
  };
}
