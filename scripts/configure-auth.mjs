// Enables email and anonymous sign-ins on the remote project's Auth config.
import { api, REF } from "./lib/supabase.mjs";

const { status, body } = await api(`/projects/${REF}/config/auth`, {
  method: "PATCH",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ external_email_enabled: true, external_anonymous_users_enabled: true }),
});
console.log(`PATCH config/auth -> HTTP ${status}: external_email_enabled=${body.external_email_enabled}, ` +
  `external_anonymous_users_enabled=${body.external_anonymous_users_enabled}`);
if (body.external_email_enabled !== true || body.external_anonymous_users_enabled !== true) process.exit(1);
