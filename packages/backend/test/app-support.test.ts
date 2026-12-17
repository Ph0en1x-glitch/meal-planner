import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { asUser, createUser, db } from "./pg";

const sql = db();
const first = (rows: readonly Record<string, any>[]) => rows[0]!;
afterAll(() => sql.end());

/** Two members of one family household. */
async function family() {
  const owner = await createUser(sql), joiner = await createUser(sql);
  const { create_invite: code } = first(await asUser(sql, owner, (tx) => tx`select create_invite()`));
  await asUser(sql, joiner, (tx) => tx`select accept_invite(${code})`);
  return { owner, joiner };
}

describe("household member names", () => {
  it("lets a member set their own display_name, trimmed", async () => {
    const u = await createUser(sql);
    const rows = await asUser(sql, u, (tx) =>
      tx`update household_members set display_name = '  Anna  ' where user_id = ${u} returning display_name`);
    expect(rows).toEqual([{ display_name: "Anna" }]);
  });

  it("does not let a member change another member's name", async () => {
    const { owner, joiner } = await family();
    const rows = await asUser(sql, joiner, (tx) =>
      tx`update household_members set display_name = 'Hacked' where user_id = ${owner} returning 1`);
    expect(rows).toEqual([]);
    const [r] = await sql`select display_name from household_members where user_id = ${owner}`;
    expect(r!.display_name).toBeNull();
  });

  it("rejects empty, blank and 41-character names, accepts 40", async () => {
    const u = await createUser(sql);
    const set = (name: string) =>
      asUser(sql, u, (tx) => tx`update household_members set display_name = ${name} where user_id = ${u}`);
    await expect(set("")).rejects.toThrow();
    await expect(set("   ")).rejects.toThrow();
    await expect(set("x".repeat(41))).rejects.toThrow();
    await expect(set("x".repeat(40))).resolves.toBeDefined();
  });

  it("denies updating other member columns", async () => {
    const u = await createUser(sql);
    await expect(asUser(sql, u, (tx) => tx`update household_members set joined_at = now() where user_id = ${u}`))
      .rejects.toThrow(/permission denied/);
  });
});

describe("household_member_list", () => {
  it("returns only own-household members with is_me", async () => {
    const { owner, joiner } = await family();
    const outsider = await createUser(sql);
    await asUser(sql, owner, (tx) => tx`update household_members set display_name = 'Olga' where user_id = ${owner}`);
    const asOwner = await asUser(sql, owner, (tx) => tx`select * from household_member_list()`);
    expect(asOwner.map((r) => r.user_id).sort()).toEqual([owner, joiner].sort());
    expect(asOwner.find((r) => r.user_id === owner)).toMatchObject({ display_name: "Olga", is_me: true });
    expect(asOwner.find((r) => r.user_id === joiner)).toMatchObject({ display_name: null, is_me: false });
    expect(asOwner[0]!.joined_at).toBeInstanceOf(Date);
    const asJoiner = await asUser(sql, joiner, (tx) => tx`select * from household_member_list()`);
    expect(asJoiner.find((r) => r.user_id === joiner)!.is_me).toBe(true);
    const asOut = await asUser(sql, outsider, (tx) => tx`select * from household_member_list()`);
    expect(asOut).toHaveLength(1);
    expect(asOut[0]).toMatchObject({ user_id: outsider, is_me: true });
  });

  it("is not callable by anon", async () => {
    await expect(asUser(sql, null, (tx) => tx`select * from household_member_list()`)).rejects.toThrow(/permission denied/);
  });
});

describe("shopping_list_items.checked_by", () => {
  async function item(user: string) {
    const [h] = await sql`select household_id from household_members where user_id = ${user}`;
    const pid = `p-${Math.random().toString(36).slice(2)}`;
    await sql`insert into products values (${pid}, ${sql.json({ en: "Milk", ru: "Молоко", cs: "Mléko" })}, 'ml', 'dairy', 3, 1.5, 4.8, 46)`;
    const [plan] = await sql`
      insert into plans (household_id, created_on, starts_on, weekly_budget_czk, total_czk, over_budget_czk)
      values (${h!.household_id}, current_date, current_date, 1500, 0, 0) returning id`;
    const [row] = await sql`
      insert into shopping_list_items (plan_id, household_id, product_id, department, needed, packs, cost_czk)
      values (${plan!.id}, ${h!.household_id}, ${pid}, 'x', 1, '[]', 0) returning id`;
    return row!.id as number;
  }

  it("is set on check, cleared on uncheck", async () => {
    const { owner, joiner } = await family();
    const id = await item(owner);
    const upd = (u: string, v: boolean) =>
      asUser(sql, u, (tx) => tx`update shopping_list_items set checked = ${v} where id = ${id} returning checked, checked_by`);
    expect(await upd(joiner, true)).toEqual([{ checked: true, checked_by: joiner }]);
    expect(await upd(owner, false)).toEqual([{ checked: false, checked_by: null }]);
    expect(await upd(owner, true)).toEqual([{ checked: true, checked_by: owner }]);
  });

  it("ignores a forged checked_by on insert", async () => {
    const { owner, joiner } = await family();
    const [h] = await sql`select household_id from household_members where user_id = ${owner}`;
    const id0 = await item(owner);
    const [src] = await sql`select plan_id, product_id from shopping_list_items where id = ${id0}`;
    const pid = `p-${Math.random().toString(36).slice(2)}`;
    await sql`insert into products values (${pid}, ${sql.json({ en: "A", ru: "А", cs: "A" })}, 'g', 'x', 1, 1, 1, 1)`;
    const ins = (checked: boolean) =>
      asUser(sql, owner, (tx) => tx`
        insert into shopping_list_items (plan_id, household_id, product_id, department, needed, packs, cost_czk, checked, checked_by)
        values (${src!.plan_id}, ${h!.household_id}, ${pid}, 'x', 1, '[]', 0, ${checked}, ${joiner}) returning checked_by`);
    expect(await ins(false)).toEqual([{ checked_by: null }]);
    await sql`delete from shopping_list_items where plan_id = ${src!.plan_id} and product_id = ${pid}`;
    expect(await ins(true)).toEqual([{ checked_by: owner }]);
  });

  it("denies a direct write to checked_by", async () => {
    const { owner } = await family();
    const id = await item(owner);
    await expect(asUser(sql, owner, (tx) => tx`update shopping_list_items set checked_by = ${owner} where id = ${id}`))
      .rejects.toThrow(/permission denied/);
  });
});

describe("otp.html template", () => {
  const html = () => readFileSync(new URL("../../../supabase/templates/otp.html", import.meta.url), "utf8");
  it("shows the token and picks the language nil-safely", () => {
    const h = html();
    expect(h).toContain("{{ .Token }}");
    expect(h).not.toMatch(/eq\s+\.Data\.lang/); // .Data or .lang may be absent
    expect(h).toMatch(/\{\{ with \.Data \}\}\{\{ with \.lang \}\}/);
    for (const l of ["ru", "cs"]) expect(h).toContain(`eq $l "${l}"`);
    expect(h).toContain("{{ else }}"); // English is the default branch
  });

  const go = spawnSync("go", ["version"]).status === 0;
  it.skipIf(!go)("renders ru, cs and en (also without .Data or .lang) with Go templates", () => {
    const dir = mkdtempSync(join(tmpdir(), "otp-"));
    writeFileSync(join(dir, "main.go"), `package main
import ("fmt";"os";"text/template")
func main() {
  b, _ := os.ReadFile(os.Args[1])
  t := template.Must(template.New("o").Parse(string(b)))
  for _, d := range []any{map[string]any{"Token":"123456","Data":map[string]any{"lang":"ru"}},
    map[string]any{"Token":"123456","Data":map[string]any{"lang":"cs"}},
    map[string]any{"Token":"123456","Data":map[string]any{"lang":"en"}},
    map[string]any{"Token":"123456","Data":map[string]any{}},
    map[string]any{"Token":"123456","Data":nil},
    map[string]any{"Token":"123456"}} {
    if err := t.Execute(os.Stdout, d); err != nil { fmt.Println("ERR", err); os.Exit(1) }
    fmt.Println("\\n=====")
  }
}`);
    const file = fileURLToPath(new URL("../../../supabase/templates/otp.html", import.meta.url));
    const r = spawnSync("go", ["run", join(dir, "main.go"), file], { encoding: "utf8", env: { ...process.env, GOCACHE: join(dir, "c"), GOFLAGS: "-mod=mod" }, cwd: dir });
    expect(r.error?.message ?? r.stderr + r.stdout).not.toMatch(/ERR|panic|ENOENT|error/i);
    const out = r.stdout.split("=====").map((x) => x.trim()).filter(Boolean);
    expect(out).toHaveLength(6);
    expect(out[0]).toContain("Raciona: код входа");
    expect(out[1]).toContain("Raciona: přihlašovací kód");
    for (const o of out.slice(2)) expect(o).toContain("Raciona: login code");
    for (const o of out) expect(o).toContain("123456");
  });
});
