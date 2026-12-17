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

/** Android API level → Android release, for the levels this app can run on. */
const ANDROID_RELEASES: Record<number, string> = {
  21: "5.0", 22: "5.1", 23: "6.0", 24: "7.0", 25: "7.1", 26: "8.0", 27: "8.1", 28: "9", 29: "10",
  30: "11", 31: "12", 32: "12L", 33: "13", 34: "14", 35: "15", 36: "16",
};

/** «Android 14 (API 34)», «Android API 37» (unknown level), «iOS 17.4», «web». */
export function platformLabel(os: string, version: string | number | null | undefined): string {
  const v = version === null || version === undefined || version === "" ? null : String(version);
  if (os === "android") {
    if (v === null) return "Android API ?";
    const release = ANDROID_RELEASES[Number(v)];
    return release ? `Android ${release} (API ${v})` : `Android API ${v}`;
  }
  if (os === "ios") return `iOS ${v ?? "?"}`;
  return v === null ? os : `${os} ${v}`;
}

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
    `Platform: ${platformLabel(info.platform, info.platformVersion)}`,
    `Language: ${info.language}`,
  ].join("\n");
}

/** `mailto:` URL with the subject and body percent-encoded (RFC 6068). */
export function feedbackMailto(info: FeedbackInfo): string {
  return `mailto:${FEEDBACK_EMAIL}?subject=${encodeURIComponent(info.subject)}&body=${encodeURIComponent(feedbackBody(info))}`;
}
