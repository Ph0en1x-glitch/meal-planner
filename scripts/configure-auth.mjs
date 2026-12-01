// Configures the remote project's Auth: email + anonymous sign-ins, email OTP (code, expiry, template),
// the sender identity and the email rate limit. Never touches SMTP credentials (smtp_user / smtp_pass):
// the author enters the SMTP provider (Brevo) in the Supabase dashboard.
// The sender name and subject live in scripts/lib/auth-config.mjs (SENDER); the address comes from AUTH_SENDER_EMAIL.
import { readFileSync } from "node:fs";
import { applyAuthConfig, buildAuthConfig } from "./lib/auth-config.mjs";
import { api, REF, ROOT } from "./lib/supabase.mjs";

const senderEmail = process.env.AUTH_SENDER_EMAIL || undefined;
if (!senderEmail) console.log("AUTH_SENDER_EMAIL is not set: deferring the email templates and subjects, smtp_admin_email, smtp_sender_name and rate_limit_email_sent until custom SMTP is set in the dashboard.");
const config = buildAuthConfig({ senderEmail, template: readFileSync(`${ROOT}/supabase/templates/otp.html`, "utf8") });

const { status, problems, error } = await applyAuthConfig(api, REF, config);
if (error) {
  console.error(`PATCH config/auth failed: ${error}`);
  process.exit(1);
}
console.log(`PATCH config/auth -> HTTP ${status}`);
for (const k of Object.keys(config)) {
  const shown = k.endsWith("_content") ? `<${config[k].length} chars>` : JSON.stringify(config[k]);
  console.log(`  ${problems.includes(k) ? "NOT ECHOED" : "set"}: ${k} = ${shown}`);
}
if (problems.length) {
  console.error(`Response did not echo: ${problems.join(", ")}`);
  process.exit(1);
}
