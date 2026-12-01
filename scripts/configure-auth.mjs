// Configures the remote project's Auth: email + anonymous sign-ins, email OTP (code, expiry, template),
// the sender identity and the email rate limit. Never touches SMTP credentials (smtp_user / smtp_pass):
// the author enters the SMTP provider (Brevo) in the Supabase dashboard.
import { readFileSync } from "node:fs";
import { api, REF, ROOT } from "./lib/supabase.mjs";

// Single place to change when moving to a custom domain (verify it in the SMTP provider first).
const SENDER = {
  SENDER_EMAIL: process.env.AUTH_SENDER_EMAIL || undefined,
  SENDER_NAME: "Planeat",
};
const SUBJECT = "Код входа · Login code";

const template = readFileSync(`${ROOT}/supabase/templates/otp.html`, "utf8");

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
  rate_limit_email_sent: 30,
};
if (SENDER.SENDER_EMAIL) {
  config.smtp_admin_email = SENDER.SENDER_EMAIL;
  config.smtp_sender_name = SENDER.SENDER_NAME;
} else {
  console.log("AUTH_SENDER_EMAIL is not set: skipping smtp_admin_email and smtp_sender_name.");
}

const { status, body } = await api(`/projects/${REF}/config/auth`, {
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(config),
});
const bad = Object.keys(config).filter((k) => body?.[k] !== config[k]);
console.log(`PATCH config/auth -> HTTP ${status}`);
for (const k of Object.keys(config)) {
  const shown = k.includes("content") ? `<${config[k].length} chars>` : JSON.stringify(config[k]);
  console.log(`  ${bad.includes(k) ? "NOT ECHOED" : "set"}: ${k} = ${shown}`);
}
if (bad.length) {
  console.error(`Response did not echo: ${bad.join(", ")}`);
  process.exit(1);
}
