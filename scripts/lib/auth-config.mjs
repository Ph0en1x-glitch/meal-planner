// Pure parts of scripts/configure-auth.mjs (unit-tested in packages/backend/test/auth-config.test.ts).
// SMTP credentials (smtp_user / smtp_pass) are deliberately never part of the config.

// Single place to change when moving to a custom domain (verify it in the SMTP provider first).
export const SENDER = { NAME: "Planeat" };
export const SUBJECT = "Код входа · Login code";

/**
 * The auth config to PATCH. The base fields always go out. Everything else (email templates and subjects,
 * sender, email rate limit) is sent only when `senderEmail` is set, i.e. custom SMTP is configured: without it the
 * API refuses them (HTTP 400 entitlement_required "auth.email_templates", 401 "Custom SMTP required ...").
 */
export function buildAuthConfig({ senderEmail, template }) {
  const config = {
    external_email_enabled: true,
    external_anonymous_users_enabled: true,
    mailer_otp_exp: 600,
    mailer_otp_length: 6,
  };
  if (senderEmail) {
    // signInWithOtp({email}) uses the magic link template for an existing user and the confirmation
    // (signup) template for a new one; an anonymous user upgrading via updateUser({email}) uses the
    // email change template. All three show {{ .Token }}, so every path gets a code.
    config.mailer_subjects_confirmation = SUBJECT;
    config.mailer_templates_confirmation_content = template;
    config.mailer_subjects_magic_link = SUBJECT;
    config.mailer_templates_magic_link_content = template;
    config.mailer_subjects_email_change = SUBJECT;
    config.mailer_templates_email_change_content = template;
    config.smtp_admin_email = senderEmail;
    config.smtp_sender_name = SENDER.NAME;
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
