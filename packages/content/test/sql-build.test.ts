// Pure checks of the import SQL generator (no database).
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadContent } from "../src/load";
import { buildImportSql, MAX_CHUNK_BYTES } from "../src/sql";
import type { Content } from "../src/types";

const c = loadContent(fileURLToPath(new URL("../../../content", import.meta.url)));
const label = (chunk: string) => /^-- catalog import: (\S+)/.exec(chunk)?.[1];

/** A deep copy whose first product name contains the given English text. */
function withProductName(en: string): Content {
  const copy = structuredClone({ ...c, catalog: undefined }) as unknown as Content;
  copy.products[0]!.name = { ...copy.products[0]!.name, en };
  copy.catalog = { ...c.catalog, products: new Map(c.catalog.products) };
  const id = copy.products[0]!.id;
  copy.catalog.products.set(id, { ...c.catalog.products.get(id)!, name: copy.products[0]!.name });
  return copy;
}

describe("buildImportSql", () => {
  const chunks = buildImportSql(c);

  it("wraps every chunk in one transaction of at most 300 KB", () => {
    expect(MAX_CHUNK_BYTES).toBeLessThanOrEqual(300 * 1024);
    for (const chunk of chunks) {
      expect(chunk.trimStart()).toMatch(/^-- catalog import: \S+\nbegin;\n/);
      expect(chunk.trimEnd()).toMatch(/\ncommit;$/);
      expect(chunk.match(/\bbegin;/g)).toHaveLength(1);
      expect(chunk.match(/\bcommit;/g)).toHaveLength(1);
      expect(Buffer.byteLength(chunk, "utf8")).toBeLessThanOrEqual(MAX_CHUNK_BYTES);
    }
  });

  it("orders products, components, allergy groups, recipes, cleanup", () => {
    const kinds = chunks.map((ch) => label(ch)!.replace(/-\d+$/, ""));
    const order = ["products", "components", "allergy_groups", "recipes", "cleanup"];
    expect([...new Set(kinds)]).toEqual(order);
    expect(kinds.map((k) => order.indexOf(k))).toEqual([...kinds.map((k) => order.indexOf(k))].sort((a, b) => a - b));
    expect(kinds.at(-1)).toBe("cleanup");
    expect(kinds.filter((k) => k === "cleanup")).toHaveLength(1);
  });

  it("puts every recipe in exactly one recipe chunk of at most 100", () => {
    const seen: string[] = [];
    for (const chunk of chunks.filter((ch) => label(ch)!.startsWith("recipes"))) {
      const ids = [...chunk.matchAll(/"id":"(r_[a-z0-9_]+)"/g)].map((m) => m[1]!);
      const unique = [...new Set(ids)];
      expect(unique.length).toBeLessThanOrEqual(100);
      seen.push(...unique);
    }
    expect(seen.sort()).toEqual(c.recipes.map((r) => r.id).sort());
  });

  it("is deterministic and does not mutate the content", () => {
    const before = JSON.stringify(c.recipes);
    expect(buildImportSql(c)).toEqual(chunks);
    expect(JSON.stringify(c.recipes)).toBe(before);
  });

  it("purges dev plans only when asked", () => {
    const cleanup = (cs: string[]) => cs.at(-1)!;
    expect(cleanup(chunks)).not.toMatch(/delete from public\.plans/);
    expect(cleanup(chunks)).not.toMatch(/delete from public\.pantry_items/);
    const purged = cleanup(buildImportSql(c, { purgeDevPlans: true }));
    expect(purged).toMatch(/delete from public\.plans/);
    expect(purged).toMatch(/delete from public\.pantry_items/);
    // the purge touches dev_ rows only
    for (const stmt of purged.split(";").filter((s) => /delete from public\.(plans|pantry_items)/.test(s))) {
      expect(stmt).toMatch(/like 'dev\\_%'/);
    }
  });

  it("picks a dollar-quote tag that does not occur in the data", () => {
    const tricky = withProductName("O'Brien $j$ $j1$ $j2$ $$ \\ \"quoted\"");
    const out = buildImportSql(tricky);
    const products = out.find((ch) => label(ch)!.startsWith("products"))!;
    // Read each literal the way Postgres does: up to the first recurrence of its opening tag.
    const literals = [...products.matchAll(/(\$[a-z0-9_]*\$)([\s\S]*?)\1::jsonb/g)];
    expect(literals.length).toBeGreaterThan(0);
    for (const [, , body] of literals) expect(() => JSON.parse(body!)).not.toThrow();
    const named = literals.find(([, , body]) => body!.includes("O'Brien"))!;
    expect(["$j$", "$j1$", "$j2$", "$$"]).not.toContain(named[1]);
    expect(JSON.parse(named[2]!)[0].name.en).toBe("O'Brien $j$ $j1$ $j2$ $$ \\ \"quoted\"");
  });
});
