import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { CAPABILITIES, INVARIANTS, LIFECYCLES } from "../../src/capabilities/lab/architecture";

const root = path.join(__dirname, "../..");
const migrations = readdirSync(path.join(root, "supabase/migrations"))
  .filter((f) => f.endsWith(".sql"))
  .map((f) => readFileSync(path.join(root, "supabase/migrations", f), "utf8"))
  .join("\n");

const created = (kind: "table" | "function", schema: string) =>
  [...migrations.matchAll(new RegExp(`create (?:or replace )?${kind} ${schema}\\.([a-z_]+)`, "gi"))].map((m) => m[1]);

describe("Architecture Explorer data", () => {
  it("lists every public table exactly once, and nothing that does not exist", () => {
    const listed = CAPABILITIES.flatMap((c) => c.tables);
    expect(new Set(listed).size).toBe(listed.length);
    expect([...listed].sort()).toEqual([...new Set(created("table", "public"))].sort());
  });

  it("lists every public API function, and every listed function exists", () => {
    const listed = CAPABILITIES.flatMap((c) => c.sqlFunctions.map((f) => f.name));
    const publicFns = new Set(created("function", "public"));
    const appFns = new Set(created("function", "app"));
    for (const name of publicFns) expect(listed).toContain(`public.${name}`);
    for (const name of listed) {
      const [schema, fn] = name.split(".");
      expect(schema === "public" ? publicFns.has(fn) : appFns.has(fn), name).toBe(true);
    }
  });

  it("names only Edge Functions, routes and test files that exist", () => {
    const fns = new Set(readdirSync(path.join(root, "supabase/functions")));
    for (const f of CAPABILITIES.flatMap((c) => c.edgeFunctions)) expect(fns.has(f), f).toBe(true);

    for (const route of CAPABILITIES.flatMap((c) => c.routes)) {
      const dir = path.join(root, "src/app", route.replace(/^\/w\//, "w/").replace(/^\/$/, ""));
      expect(readdirSync(dir), route).toContain("page.tsx");
    }

    const files = [...INVARIANTS.flatMap((i) => i.tests), ...LIFECYCLES.map((l) => l.entry)];
    for (const file of files) expect(() => readFileSync(path.join(root, file)), file).not.toThrow();
  });
});
