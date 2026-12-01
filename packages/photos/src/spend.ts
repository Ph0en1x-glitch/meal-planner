import { readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { BUDGET_CAP_USD, PRICES } from "./prices.js";

export interface SpendEntry { at: string; model: string; usd: number; note?: string }

export class BudgetExceeded extends Error {
  constructor(msg: string) { super(msg); this.name = "BudgetExceeded"; }
}
export class UnknownPrice extends Error {
  constructor(model: string) { super(`No price for model ${model}`); this.name = "UnknownPrice"; }
}

export class SpendLedger {
  private entries: SpendEntry[];
  constructor(private path: string, private capUsd = BUDGET_CAP_USD) {
    // Fail closed: a missing/corrupt ledger must never silently restart the budget at $0.
    this.entries = (JSON.parse(readFileSync(path, "utf8")) as { entries: SpendEntry[] }).entries;
  }
  total(): number {
    // integer micro-dollars avoid float drift
    return this.entries.reduce((s, e) => s + Math.round(e.usd * 1e6), 0) / 1e6;
  }
  /** Appends and saves synchronously; call BEFORE the network request. */
  reserve(model: string, note: string): void {
    if (!Object.hasOwn(PRICES, model)) throw new UnknownPrice(model);
    const price = PRICES[model]!;
    // Defense in depth against a concurrent process: always judge the cap on what is on disk now.
    this.entries = (JSON.parse(readFileSync(this.path, "utf8")) as { entries: SpendEntry[] }).entries;
    if (Math.round((this.total() + price) * 1e6) > Math.round(this.capUsd * 1e6)) {
      throw new BudgetExceeded(
        `Budget exceeded: spent $${this.total().toFixed(3)} + $${price} for ${model} > cap $${this.capUsd}`,
      );
    }
    this.entries.push({ at: new Date().toISOString().slice(0, 10), model, usd: price, note });
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp`;
    writeFileSync(tmp, JSON.stringify({ entries: this.entries }, null, 2) + "\n");
    renameSync(tmp, this.path);
  }
}
