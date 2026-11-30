import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { assertPortable, buildBackend, OUTFILE } from "../../../scripts/bundle.mjs";

describe("edge function bundle", () => {
  it("bundles the backend with no postgres or Node built-in imports", async () => {
    const code = await buildBackend();
    expect(code).toContain("handleRequest");
    expect(code).not.toMatch(/from\s*["']postgres["']/);
    expect(code).not.toMatch(/["'](node:[^"']*|fs|buffer|process)["']/);
  });

  it("the committed backend.js matches a fresh bundle", async () => {
    const committed = readFileSync(OUTFILE, "utf8");
    expect(committed.slice(committed.indexOf("\n") + 1)).toBe(await buildBackend());
  });

  it("rejects postgres and Node built-in imports", () => {
    expect(() => assertPortable('import postgres from "postgres";')).toThrow(/postgres import/);
    expect(() => assertPortable('import { readFileSync } from "node:fs";')).toThrow(/Node built-in/);
    expect(() => assertPortable('import { Buffer } from "buffer";')).toThrow(/Node built-in/);
    expect(() => assertPortable('const p = require("process");')).toThrow(/Node built-in/);
    expect(() => assertPortable("export const x = 1;", ["fs"])).toThrow(/external import/);
    expect(() => assertPortable("export const x = 1;")).not.toThrow();
  });
});
