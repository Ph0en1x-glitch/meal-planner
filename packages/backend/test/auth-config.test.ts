import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs
import { applyAuthConfig, buildAuthConfig } from "../../../scripts/lib/auth-config.mjs";

const T = "<html>{{ .Token }}</html>\n";

describe("buildAuthConfig", () => {
  it("without a sender email sends only the base fields", () => {
    const c = buildAuthConfig({ senderEmail: undefined, template: T });
    expect(c).toEqual({
      external_email_enabled: true, external_anonymous_users_enabled: true, mailer_otp_exp: 600, mailer_otp_length: 6,
    });
  });
  it("with a sender email (custom SMTP) adds subjects, the three templates, sender and rate limit, never SMTP credentials", () => {
    const c = buildAuthConfig({ senderEmail: "a@b.cz", template: T });
    expect(c).toMatchObject({
      external_email_enabled: true, mailer_otp_exp: 600, mailer_otp_length: 6,
      smtp_admin_email: "a@b.cz", smtp_sender_name: "Planeat", rate_limit_email_sent: 30,
      mailer_templates_magic_link_content: T, mailer_templates_email_change_content: T,
      // a new email user (signInWithOtp creating the account) gets the confirmation template: a code too
      mailer_templates_confirmation_content: T,
    });
    expect(c.mailer_subjects_confirmation).toBe(c.mailer_subjects_magic_link);
    expect(c.mailer_subjects_magic_link).toBeTruthy();
    expect(c.mailer_subjects_email_change).toBeTruthy();
    expect(JSON.stringify(c)).not.toMatch(/smtp_pass|smtp_user/);
  });
});

describe("applyAuthConfig", () => {
  const cfg = buildAuthConfig({ senderEmail: undefined, template: T });
  it("sends the config without SMTP credentials and accepts trimmed template echoes", async () => {
    let sent = "";
    const api = async (_p: string, init: { body: string }) => {
      sent = init.body;
      return { status: 200, body: { ...cfg, mailer_templates_magic_link_content: T.trim(), mailer_templates_email_change_content: T.trim() } };
    };
    const r = await applyAuthConfig(api, "ref", cfg);
    expect(r.problems).toEqual([]);
    expect(sent).not.toMatch(/smtp_pass|smtp_user/);
  });
  it("reports fields the response does not echo", async () => {
    const r = await applyAuthConfig(async () => ({ status: 200, body: { ...cfg, mailer_otp_exp: 3600 } }), "ref", cfg);
    expect(r.problems).toEqual(["mailer_otp_exp"]);
  });
  it("reports a non-2xx status with its body", async () => {
    const r = await applyAuthConfig(async () => ({ status: 400, body: { message: "bad field" } }), "ref", cfg);
    expect(r.error).toMatch(/400.*bad field/);
  });
});
