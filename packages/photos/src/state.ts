import { existsSync, readFileSync, writeFileSync, renameSync, mkdirSync } from "node:fs";
import { join } from "node:path";

// Mirrors PhotoEntry in @meal-planner/content.
export type PhotoEntry = {
  status: "ok" | "missing"; model?: string; pass?: 1 | 2 | 3; photoPath?: string; sha256?: string;
};
export interface RunRecord { pass: 1 | 2 | 3; verdict: "ok" | "reject"; reason?: string }

function readJson<T>(path: string): T {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : ({} as T);
}

function atomicWrite(path: string, data: unknown): void {
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2) + "\n");
  renameSync(tmp, path);
}

/** manifest.json (recipe id -> PhotoEntry) plus run-state.json (QA verdict and pass per id). */
export class RunState {
  private manifestPath: string;
  private statePath: string;
  private manifest: Record<string, PhotoEntry>;
  private runs: Record<string, RunRecord>;
  constructor(dir: string) {
    this.manifestPath = join(dir, "manifest.json");
    this.statePath = join(dir, "run-state.json");
    this.manifest = readJson(this.manifestPath);
    this.runs = readJson(this.statePath);
  }
  /** Ids still to do in `pass`: pass 1 = no record yet; pass N = rejected in pass N-1. */
  pending(pass: 1 | 2 | 3, ids: string[]): string[] {
    return ids.filter((id) => {
      const r = this.runs[id];
      // A manifest "ok" with no run record (crash between the two writes) counts as done.
      if (!r) return pass === 1 && this.manifest[id]?.status !== "ok";
      return pass === 1 ? false : r?.verdict === "reject" && r.pass === pass - 1;
    });
  }
  record(id: string, e: { model: string; pass: 1 | 2 | 3; photoPath: string; sha256: string }): void {
    this.manifest[id] = { status: "ok", ...e };
    this.runs[id] = { pass: e.pass, verdict: "ok" };
    this.save();
  }
  markReject(id: string, reason: string): void {
    const prev = this.runs[id];
    this.runs[id] = { pass: prev?.pass ?? 1, verdict: "reject", reason };
    this.manifest[id] = { status: "missing" };
    this.save();
  }
  entry(id: string): PhotoEntry | undefined { return this.manifest[id]; }
  run(id: string): RunRecord | undefined { return this.runs[id]; }
  private save(): void {
    mkdirSync(join(this.manifestPath, ".."), { recursive: true });
    // run-state first: a crash in between leaves the id done (never re-billed), not pending.
    atomicWrite(this.statePath, this.runs);
    atomicWrite(this.manifestPath, this.manifest);
  }
}
