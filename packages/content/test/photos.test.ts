import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadContent, photoWarnings, validatePhotos } from "../src/load";
import type { Content, PhotoEntry } from "../src/types";

const fixturesDir = fileURLToPath(new URL("./fixtures", import.meta.url));
const base = loadContent(fixturesDir);
const ids = base.recipes.map((r) => r.id);

function withPhotos(photos: Record<string, PhotoEntry>, photoPrompts: Record<string, string>): Content {
  return { ...base, photos, photoPrompts };
}
const prompts = Object.fromEntries(ids.map((id) => [id, `a photo of ${id}`]));

describe("loadContent photos", () => {
  it("reads manifest and prompts, absent files giving {}", () => {
    expect(base.photos).toEqual({});
    expect(base.photoPrompts).toEqual({});
    const real = loadContent(fileURLToPath(new URL("../../../content", import.meta.url)));
    // A recipe may lack a photo (no entry, or "missing"); a manifest key outside the catalog is a warning.
    const catalog = new Set(real.recipes.map((r) => r.id));
    const warned = photoWarnings(real).join("\n");
    for (const id of Object.keys(real.photos)) expect(catalog.has(id) || warned.includes(`manifest: ${id} `)).toBe(true);
    expect(validatePhotos(real)).toEqual([]);
  });
});

describe("validatePhotos", () => {
  it("accepts matching entries", () => {
    const photos: Record<string, PhotoEntry> = {
      [ids[0]!]: { status: "ok", photoPath: `${ids[0]}.webp`, model: "m", pass: 1, sha256: "ab" },
      [ids[1]!]: { status: "missing" },
    };
    expect(validatePhotos(withPhotos(photos, prompts))).toEqual([]);
  });

  it("with empty files reports only missing prompts", () => {
    const errs = validatePhotos(withPhotos({}, {}));
    expect(errs).toHaveLength(ids.length);
    for (const id of ids) expect(errs.some((e) => e.includes(id) && /missing prompt/.test(e))).toBe(true);
  });

  it("a manifest id outside the catalog is a warning, not an error", () => {
    const c = withPhotos({ r_nope: { status: "missing" } }, prompts);
    expect(validatePhotos(c)).toEqual([]);
    expect(photoWarnings(c)).toEqual([expect.stringContaining("r_nope")]);
  });

  it("warns loudly when the manifest is absent while recipes exist", () => {
    expect(photoWarnings(withPhotos({}, prompts))).toEqual(["no photo manifest: every photo_path will be cleared"]);
    expect(photoWarnings({ ...withPhotos({}, {}), recipes: [] })).toEqual([]);
  });

  it("names a catalog id missing from prompts", () => {
    const { [ids[0]!]: _drop, ...rest } = prompts;
    const errs = validatePhotos(withPhotos({}, rest));
    expect(errs).toEqual([expect.stringContaining(ids[0]!)]);
    expect(errs[0]).toMatch(/missing prompt/);
  });

  it("rejects an empty description", () => {
    const errs = validatePhotos(withPhotos({}, { ...prompts, [ids[1]!]: "  " }));
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(new RegExp(`empty.*${ids[1]}`));
  });

  it("a prompt for an id outside the catalog is a warning, not an error", () => {
    const c = withPhotos({ [ids[0]!]: { status: "missing" } }, { ...prompts, r_ghost: "x" });
    expect(validatePhotos(c)).toEqual([]);
    expect(photoWarnings(c)).toEqual([expect.stringContaining("r_ghost")]);
  });

  it("rejects an ok entry without photoPath === id + .webp", () => {
    const bad = (photoPath?: string) =>
      validatePhotos(withPhotos({ [ids[0]!]: { status: "ok", photoPath } }, prompts));
    for (const p of [undefined, "other.webp", `${ids[0]}.png`]) {
      const errs = bad(p);
      expect(errs).toHaveLength(1);
      expect(errs[0]).toMatch(new RegExp(ids[0]!));
    }
  });

  it("rejects an unknown status", () => {
    const errs = validatePhotos(withPhotos({ [ids[0]!]: { status: "pending" as never } }, prompts));
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatch(/status/);
  });

  it("real catalog has a description for every recipe and zero photo errors", () => {
    const real = loadContent(fileURLToPath(new URL("../../../content", import.meta.url)));
    for (const r of real.recipes) expect(real.photoPrompts[r.id]).toBeTruthy();
    expect(validatePhotos(real)).toEqual([]);
  });
});
