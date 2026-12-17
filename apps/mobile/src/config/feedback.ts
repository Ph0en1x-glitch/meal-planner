/** Where «Вопросы и предложения» (Семья) sends mail. The only place the address lives. */
export const FEEDBACK_EMAIL = "phoenix.it.contact@gmail.com";

export type FeedbackInfo = {
  /** The localized subject («Planeat — вопрос или предложение»). */
  subject: string;
  /** The localized title of the service block («Служебная информация»). */
  infoTitle: string;
  /** App version (expo-constants); null when unknown. */
  version: string | null | undefined;
  /** `Platform.OS` and `Platform.Version`. */
  platform: string;
  platformVersion: string | number | null | undefined;
  /** The app language. */
  language: string;
};

/**
 * The mail body: blank lines for the person's text, then a service block with the app version,
 * platform and language. Nothing personal beyond that.
 */
export function feedbackBody(info: FeedbackInfo): string {
  const known = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "?" : String(v));
  return [
    "",
    "",
    "",
    `— ${info.infoTitle} —`,
    `App: ${known(info.version)}`,
    `Platform: ${info.platform} ${known(info.platformVersion)}`,
    `Language: ${info.language}`,
  ].join("\n");
}

/** `mailto:` URL with the subject and body percent-encoded (RFC 6068). */
export function feedbackMailto(info: FeedbackInfo): string {
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(info.subject)}&body=${encodeURIComponent(feedbackBody(info))}`;
}
