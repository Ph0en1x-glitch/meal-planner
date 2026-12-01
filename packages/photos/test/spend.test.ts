import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BudgetExceeded, SpendLedger, UnknownPrice } from "../src/spend.js";

const seed = { entries: [{ at: "2026-12-01", model: "bake-off", usd: 1.0, note: "model comparison" }] };
function tmp(content: unknown = seed) {
  const p = join(mkdtempSync(join(tmpdir(), "spend-")), "spend.json");
  writeFileSync(p, JSON.stringify(content));
  return p;
}

describe("SpendLedger", () => {
  it("re-reads the file on reserve so a concurrent writer's spend counts", () => {
    const p = tmp();
    const a = new SpendLedger(p, 1.05);
    const b = new SpendLedger(p, 1.05);
    a.reserve("fal-ai/flux-2-pro", "x");
    expect(() => b.reserve("fal-ai/flux-2-pro", "y")).toThrow(BudgetExceeded);
    expect(JSON.parse(readFileSync(p, "utf8")).entries).toHaveLength(2);
  });
  it("total includes the seeded $1.00", () => {
    expect(new SpendLedger(tmp()).total()).toBe(1);
  });
  it("reserve past the cap throws and does not write", () => {
    const p = tmp();
    const before = readFileSync(p, "utf8");
    const l = new SpendLedger(p, 1.03);
    expect(() => l.reserve("fal-ai/flux-2-pro", "x")).toThrow(BudgetExceeded);
    expect(readFileSync(p, "utf8")).toBe(before);
    expect(l.total()).toBe(1);
  });
  it("allows spending exactly to the cap", () => {
    const l = new SpendLedger(tmp(), 1.035);
    l.reserve("fal-ai/flux-2-pro", "x");
    expect(() => l.reserve("fal-ai/nano-banana-2", "x")).toThrow(BudgetExceeded);
  });
  it("unknown model throws", () => {
    expect(() => new SpendLedger(tmp()).reserve("nope", "x")).toThrow(UnknownPrice);
  });
  it("entries survive reload", () => {
    const p = tmp();
    new SpendLedger(p).reserve("fal-ai/nano-banana-2", "r1");
    const l2 = new SpendLedger(p);
    expect(l2.total()).toBeCloseTo(1.08, 6);
    expect(JSON.parse(readFileSync(p, "utf8")).entries).toHaveLength(2);
  });
  it("prototype-chain model names are unknown prices", () => {
    const l = new SpendLedger(tmp());
    for (const m of ["toString", "constructor", "__proto__"]) expect(() => l.reserve(m, "x")).toThrow(UnknownPrice);
  });
  it("missing ledger file fails closed", () => {
    expect(() => new SpendLedger(join(mkdtempSync(join(tmpdir(), "spend-")), "nope.json"))).toThrow();
  });
  it("leaves no temp file behind", () => {
    const p = tmp();
    new SpendLedger(p).reserve("fal-ai/flux-2-pro", "x");
    expect(existsSync(p + ".tmp")).toBe(false);
  });
});
