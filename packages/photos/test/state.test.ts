import { mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { RunState } from "../src/state.js";

const dir = () => mkdtempSync(join(tmpdir(), "run-"));
const rec = { model: "fal-ai/flux-2-pro", pass: 1 as const, photoPath: "a.webp", sha256: "abc" };

describe("RunState", () => {
  it("resumes without re-billing", () => {
    const d = dir();
    const fetchSpy = vi.fn();
    const s = new RunState(d);
    expect(s.pending(1, ["a", "b"])).toEqual(["a", "b"]);
    s.record("a", rec);
    const s2 = new RunState(d);
    const todo = s2.pending(1, ["a", "b"]);
    expect(todo).toEqual(["b"]);
    for (const id of todo) fetchSpy(id);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith("b");
    expect(s2.entry("a")).toEqual({ status: "ok", ...rec });
  });
  it("markReject moves the id to the next pass, persisted", () => {
    const d = dir();
    const s = new RunState(d);
    s.record("a", rec);
    s.markReject("a", "extra cutlery");
    const s2 = new RunState(d);
    expect(s2.pending(1, ["a"])).toEqual([]);
    expect(s2.pending(2, ["a"])).toEqual(["a"]);
    expect(s2.entry("a")).toEqual({ status: "missing" });
    s2.record("a", { ...rec, pass: 2 });
    expect(s2.pending(2, ["a"])).toEqual([]);
    expect(s2.pending(3, ["a"])).toEqual([]);
  });
  it("manifest ok without run record (crash between writes) is not pending", () => {
    const d = dir();
    writeFileSync(join(d, "manifest.json"), JSON.stringify({ a: { status: "ok", ...rec } }));
    expect(new RunState(d).pending(1, ["a", "b"])).toEqual(["b"]);
  });
  it("leaves no temp files", () => {
    const d = dir();
    new RunState(d).record("a", rec);
    expect(readdirSync(d).sort()).toEqual(["manifest.json", "run-state.json"]);
  });
});

describe("generated state", () => {
  it("is done for generate, absent from the manifest, and rejectable", () => {
    const dir = mkdtempSync(join(tmpdir(), "st-"));
    const s = new RunState(dir);
    s.recordGenerated("a", { pass: 1, model: "m", originalPath: "a/1-m.jpg", uploaded: false });
    expect(s.pending(1, ["a"])).toEqual([]);
    expect(s.entry("a")).toBeUndefined();
    expect(s.generated(["a", "b"])).toEqual(["a"]);
    s.markReject("a", "cropped");
    expect(s.pending(2, ["a"])).toEqual(["a"]);
    expect(new RunState(dir).run("a")?.verdict).toBe("reject");
  });
});
