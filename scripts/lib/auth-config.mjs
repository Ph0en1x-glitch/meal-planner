// Pure parts of scripts/configure-auth.mjs (unit-tested in packages/backend/test/auth-config.test.ts).
// SMTP credentials (smtp_user / smtp_pass) are deliberately never part of the config.

// Single place to change when moving to a custom domain (verify it in the SMTP provider first).
export const SENDER = { NAME: "Planeat" };
export const SUBJECT = "Код входа · Login code";

/** The auth config to PATCH. Sender fields are included only when `senderEmail` is set. */
export function buildAuthConfig({ senderEmail, template }) {
  const config = {
    external_email_enabled: true,
    external_anonymous_users_enabled: true,
    mailer_otp_exp: 600,
    mailer_otp_length: 6,
    // signInWithOtp({email}) uses the magic link template; an anonymous user upgrading via
    // updateUser({email}) uses the email change template. Both show {{ .Token }}.
    mailer_subjects_magic_link: SUBJECT,
    mailer_templates_magic_link_content: template,
    mailer_subjects_email_change: SUBJECT,
    mailer_templates_email_change_content: template,
  };
  if (senderEmail) {
    config.smtp_admin_email = senderEmail;
    config.smtp_sender_name = SENDER.NAME;
    // The API accepts smtp_sender_name and rate_limit_email_sent only with custom SMTP configured.
    config.rate_limit_email_sent = 30;
  }
  return config;
}

const same = (k, want, got) =>
  k.endsWith("_content") && typeof got === "string" ? got.trim() === want.trim() : got === want;

/** PATCHes the config; returns {status, body, problems (fields not echoed), error (non-2xx)}. */
export async function applyAuthConfig(api, ref, config) {
  let res;
  try {
    res = await api(`/projects/${ref}/config/auth`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
  } catch (e) {
    return { status: null, body: null, problems: [], error: String(e?.message ?? e) };
  }
  const { status, body } = res;
  if (status < 200 || status >= 300) {
    return { status, body, problems: [], error: `HTTP ${status}: ${typeof body === "string" ? body : JSON.stringify(body)}` };
  }
  const problems = Object.keys(config).filter((k) => !same(k, config[k], body?.[k]));
  return { status, body, problems, error: null };
}
