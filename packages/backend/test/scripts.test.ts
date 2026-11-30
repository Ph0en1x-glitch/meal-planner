import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { deployProblem, planMigrations, sha256 } from "../../../scripts/lib/checks.mjs";

describe("planMigrations", () => {
  const files = [
    { name: "0001_a.sql", checksum: sha256("a") },
    { name: "0002_b.sql", checksum: sha256("b") },
    { name: "0003_c.sql", checksum: sha256("c") },
  ];

  it("backfills applied rows without a checksum and lists pending files in order", () => {
    expect(planMigrations(files, [{ name: "0001_a.sql", checksum: null }, { name: "0002_b.sql", checksum: sha256("b") }]))
      .toEqual({ backfill: ["0001_a.sql"], mismatched: [], missing: [], pending: ["0003_c.sql"] });
  });

  it("reports applied files whose content changed", () => {
    const plan = planMigrations(files, [{ name: "0001_a.sql", checksum: sha256("a") }, { name: "0002_b.sql", checksum: sha256("old") }]);
    expect(plan.mismatched).toEqual(["0002_b.sql"]);
    expect(plan.pending).toEqual(["0003_c.sql"]);
  });

  it("reports applied migrations that no longer exist locally", () => {
    expect(planMigrations(files.slice(0, 1), [{ name: "0001_a.sql", checksum: null }, { name: "0009_gone.sql", checksum: null }]).missing)
      .toEqual(["0009_gone.sql"]);
  });

  it("hashes with sha256 hex", () => {
    expect(sha256("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  });
});

describe("deployProblem", () => {
  it("accepts only an ACTIVE deploy with verify_jwt true", () => {
    expect(deployProblem({ status: "ACTIVE", verify_jwt: true })).toBeNull();
    expect(deployProblem({ status: "ACTIVE", verify_jwt: false })).toMatch(/verify_jwt/);
    expect(deployProblem({ status: "ACTIVE" })).toMatch(/verify_jwt/);
    expect(deployProblem({ status: "ACTIVE", verify_jwt: "true" })).toMatch(/verify_jwt/);
    expect(deployProblem({ status: "BOOTING", verify_jwt: true })).toMatch(/status/);
    expect(deployProblem(null)).not.toBeNull();
  });
});

describe("supabase/config.toml", () => {
  it("pins verify_jwt = true for the plan function", () => {
    const toml = readFileSync(new URL("../../../supabase/config.toml", import.meta.url), "utf8");
    const section = /^\[functions\.plan\]\s*\n((?:(?!\[).*\n?)*)/m.exec(toml);
    expect(section?.[1]).toMatch(/^verify_jwt\s*=\s*true\s*$/m);
  });
});
