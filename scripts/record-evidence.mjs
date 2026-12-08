#!/usr/bin/env node
// Runs the test suites and records what they actually reported in evidence/latest.json
// (schema 1, read by the Evidence page). Counts come from each runner's own output:
// TAP lines for pgTAP, JSON reporters for Vitest and Playwright, KILLED/SURVIVED lines for
// the mutation check. A suite that was not run is left out, never filled in.
//
//   node scripts/record-evidence.mjs                 all suites
//   node scripts/record-evidence.mjs --skip mutation  everything except the named suites
//   EVIDENCE_SOURCE=ci RUN_URL=... node scripts/record-evidence.mjs   (in CI)
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const skipArg = process.argv.indexOf("--skip");
const skip = new Set(skipArg > 0 ? (process.argv[skipArg + 1] ?? "").split(",") : []);
const work = mkdtempSync(join(tmpdir(), "evidence-"));

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
const commit = git("rev-parse", "HEAD");
const dirty = git("status", "--porcelain").length > 0;

function run(cmd, args, env = {}) {
  const started = Date.now();
  const res = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env }, maxBuffer: 64 << 20 });
  return { code: res.status, out: `${res.stdout ?? ""}${res.stderr ?? ""}`, duration_ms: Date.now() - started };
}

function pgtap() {
  const dir = join(work, "tap");
  const r = run("scripts/test-db.sh", [], { REPORT_DIR: dir });
  const files = readdirSync(dir).filter((f) => f.endsWith(".tap")).sort().map((f) => {
    const out = readFileSync(join(dir, f), "utf8");
    return {
      name: `supabase/tests/database/${basename(f, ".tap")}.sql`,
      passed: (out.match(/^ok \d+/gm) ?? []).length,
      failed: (out.match(/^not ok \d+/gm) ?? []).length + (/ERROR/.test(out) ? 1 : 0),
    };
  });
  return suite("pgtap", "Database (pgTAP)", "pnpm test:db", files, r);
}

function vitest(key, label, command, script) {
  const file = join(work, `${key}.json`);
  const r = run("pnpm", ["-s", script, "--reporter=json", `--outputFile=${file}`]);
  const report = JSON.parse(readFileSync(file, "utf8"));
  const files = report.testResults.map((t) => ({
    name: t.name.replace(`${ROOT}/`, ""),
    passed: t.assertionResults.filter((a) => a.status === "passed").length,
    failed: t.assertionResults.filter((a) => a.status === "failed").length,
  }));
  return suite(key, label, command, files, r, report.numPendingTests + report.numTodoTests);
}

function e2e() {
  const file = join(work, "e2e.json");
  const r = run("pnpm", ["exec", "playwright", "test", "--reporter=json"], { PLAYWRIGHT_JSON_OUTPUT_NAME: file });
  const report = JSON.parse(readFileSync(file, "utf8"));
  const perFile = new Map();
  const walk = (s) => {
    for (const spec of s.specs ?? []) {
      for (const t of spec.tests) {
        const f = perFile.get(spec.file) ?? { name: `tests/e2e/${spec.file}`, passed: 0, failed: 0 };
        const last = t.results.at(-1)?.status;
        if (t.status === "skipped") continue;
        if (last === "passed") f.passed++;
        else f.failed++;
        perFile.set(spec.file, f);
      }
    }
    for (const child of s.suites ?? []) walk(child);
  };
  for (const s of report.suites) walk(s);
  return suite("e2e", "End to end (Playwright, 375 and 1440)", "pnpm exec playwright test", [...perFile.values()], r,
    report.stats?.skipped ?? 0);
}

function mutation() {
  const r = run("python3", ["scripts/mutate.py"]);
  const caught = (r.out.match(/^KILLED /gm) ?? []).length;
  const survived = [...r.out.matchAll(/^SURVIVED (.+)$/gm)].map((m) => m[1].trim());
  return {
    key: "mutation", label: "Mutation check (guards disabled one at a time)", command: "pnpm test:mutation",
    passed: caught, failed: survived.length, skipped: 0, duration_ms: r.duration_ms, files: [],
    notes: survived.length ? `Survived: ${survived.join("; ")}` : "Every disabled guard turned the database suite red.",
  };
}

function suite(key, label, command, files, r, skipped = 0) {
  const passed = files.reduce((n, f) => n + f.passed, 0);
  const failed = files.reduce((n, f) => n + f.failed, 0);
  // A runner that exits non-zero without a failing test still counts as a failure.
  const crashed = r.code !== 0 && failed === 0;
  return {
    key, label, command, passed, failed: failed + (crashed ? 1 : 0), skipped, duration_ms: r.duration_ms, files,
    notes: crashed ? `Runner exited with code ${r.code} without a failing test; see the run log.` : null,
  };
}

const started_at = new Date().toISOString();
const suites = [];
// The mutation check resets the database, so it runs last.
if (!skip.has("pgtap")) suites.push(pgtap());
if (!skip.has("unit")) suites.push(vitest("unit", "Unit (Vitest)", "pnpm test:unit", "test:unit"));
if (!skip.has("integration")) {
  suites.push(vitest("integration", "Integration (Vitest against the local stack)", "pnpm test:integration", "test:integration"));
}
if (!skip.has("e2e")) suites.push(e2e());
if (!skip.has("mutation")) suites.push(mutation());

const pg = execFileSync("psql", [process.env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:24522/postgres",
  "-XAtc", "show server_version"], { encoding: "utf8" }).trim();

const report = {
  schema: 1,
  source: process.env.EVIDENCE_SOURCE === "ci" ? "ci" : "local",
  run_url: process.env.RUN_URL ?? null,
  commit, commit_short: commit.slice(0, 7), branch: git("rev-parse", "--abbrev-ref", "HEAD"), dirty,
  started_at, finished_at: new Date().toISOString(),
  environment: { node: process.version, postgres: pg.split(" ")[0], os: process.platform },
  suites,
};

mkdirSync(join(ROOT, "evidence"), { recursive: true });
writeFileSync(join(ROOT, "evidence", "latest.json"), `${JSON.stringify(report, null, 2)}\n`);
for (const s of suites) console.log(`${s.failed ? "FAIL" : "ok  "} ${s.key}: ${s.passed} passed, ${s.failed} failed`);
console.log(`evidence/latest.json written for ${report.commit_short}${dirty ? " (dirty tree)" : ""}`);
process.exit(suites.some((s) => s.failed) ? 1 : 0);
