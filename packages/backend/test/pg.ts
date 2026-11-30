import { spawnSync } from "node:child_process";
import { chownSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import postgres, { type Sql, type TransactionSql } from "postgres";
import type { GlobalSetupContext } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    pgUrl: string;
  }
}

// `vitest` cannot be evaluated in the globalSetup context, only in test workers.
const inject: ((k: "pgUrl") => string) | undefined = await import("vitest").then(
  (m) => m.inject,
  () => undefined,
);

const BIN = "/usr/lib/postgresql/16/bin";
const here = dirname(fileURLToPath(import.meta.url));
const migrationsDir = resolve(here, "../../../supabase/migrations");

function freePort(): Promise<number> {
  return new Promise((res, rej) => {
    const srv = createServer();
    srv.once("error", rej);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as { port: number };
      srv.close(() => res(port));
    });
  });
}

function run(cmd: string, args: string[], asPostgres: boolean): void {
  const [bin, argv] = asPostgres ? ["runuser", ["-u", "postgres", "--", cmd, ...args]] : [cmd, args];
  const r = spawnSync(bin as string, argv as string[], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stdout}${r.stderr}`);
}

export default async function setup({ provide }: GlobalSetupContext): Promise<() => void> {
  const asPg = process.getuid?.() === 0;
  const dir = mkdtempSync(join(tmpdir(), "mp-pg-"));
  const data = join(dir, "data");
  const teardown = () => {
    if (existsSync(join(data, "postmaster.pid"))) {
      try {
        run(`${BIN}/pg_ctl`, ["stop", "-D", data, "-m", "immediate"], asPg);
      } catch {
        /* best effort */
      }
    }
    rmSync(dir, { recursive: true, force: true });
  };
  try {
    if (asPg) {
      const pg = spawnSync("id", ["-u", "postgres"], { encoding: "utf8" });
      const gid = spawnSync("id", ["-g", "postgres"], { encoding: "utf8" });
      chownSync(dir, Number(pg.stdout), Number(gid.stdout));
    }
    run(`${BIN}/initdb`, ["-D", data, "-U", "postgres", "--auth=trust", "-E", "UTF8"], asPg);
    const port = await freePort();
    try {
      run(
        `${BIN}/pg_ctl`,
        [
          "start", "-D", data, "-w", "-s", "-l", join(dir, "pg.log"),
          "-o", `-p ${port} -k ${dir} -c listen_addresses=127.0.0.1 -c fsync=off -c synchronous_commit=off`,
        ],
        asPg,
      );
    } catch (e) {
      let tail = "";
      try {
        tail = readFileSync(join(dir, "pg.log"), "utf8").split("\n").slice(-30).join("\n");
      } catch {
        /* no log */
      }
      throw new Error(`${(e as Error).message}\n--- pg.log tail ---\n${tail}`);
    }
    const admin = postgres(`postgres://postgres@127.0.0.1:${port}/postgres`, { onnotice: () => {}, max: 1 });
    await admin.unsafe("create database app");
    await admin.end();
    const url = `postgres://postgres@127.0.0.1:${port}/app`;
    const sql = postgres(url, { onnotice: () => {}, max: 1 });
    await sql.unsafe(readFileSync(join(here, "supabase-shim.sql"), "utf8"));
    for (const f of readdirSync(migrationsDir).filter((n) => n.endsWith(".sql")).sort()) {
      await sql.unsafe(readFileSync(join(migrationsDir, f), "utf8"));
    }
    await sql.end();
    provide("pgUrl", url);
  } catch (e) {
    teardown();
    throw e;
  }
  return teardown;
}

export function db(): Sql {
  return postgres(inject!("pgUrl"), { max: 4, onnotice: () => {} });
}

export async function asUser<T>(
  sql: Sql,
  userId: string | null,
  fn: (tx: TransactionSql) => Promise<T>,
  opts: { isAnonymous?: boolean } = {},
): Promise<T> {
  const claims = JSON.stringify({
    sub: userId,
    role: userId === null ? "anon" : "authenticated",
    is_anonymous: opts.isAnonymous ?? false,
  });
  return (await sql.begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    await tx.unsafe(`set local role ${userId === null ? "anon" : "authenticated"}`);
    return fn(tx);
  })) as T;
}

export async function createUser(sql: Sql, opts: { isAnonymous?: boolean } = {}): Promise<string> {
  const [row] = await sql<{ id: string }[]>`
    insert into auth.users (is_anonymous) values (${opts.isAnonymous ?? false}) returning id`;
  return row!.id;
}
