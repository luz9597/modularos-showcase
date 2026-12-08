import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  compareBuild,
  countWords,
  durationMs,
  parseEvidence,
  sourceLabel,
  totals,
} from "../../src/capabilities/lab/evidence";

const fixture = readFileSync(path.join(__dirname, "../fixtures/evidence-sample.json"), "utf8");
const edit = (change: (r: Record<string, unknown>) => void) => {
  const r = JSON.parse(fixture) as Record<string, unknown>;
  change(r);
  return JSON.stringify(r);
};

describe("evidence report", () => {
  it("accepts the schema 1 fixture and keeps its counts as recorded", () => {
    const load = parseEvidence(fixture);
    expect(load.kind).toBe("ok");
    if (load.kind !== "ok") return;
    expect(totals(load.report)).toEqual({ passed: 16, failed: 1, skipped: 2, suites: 3, suitesWithFailures: 2 });
    expect(durationMs(load.report)).toBe(185_000);
    expect(sourceLabel(load.report.source)).toBe("Recorded local run");
  });

  it("says why a file cannot be shown instead of showing part of it", () => {
    expect(parseEvidence("not json")).toEqual({ kind: "invalid", problems: ["The file is not valid JSON."] });
    const badCommit = parseEvidence(edit((r) => (r.commit = "abc")));
    expect(badCommit.kind).toBe("invalid");
    const mismatch = parseEvidence(edit((r) => (r.commit_short = "0000000")));
    expect(mismatch).toMatchObject({ kind: "invalid", problems: [expect.stringContaining("commit_short")] });
    expect(parseEvidence(edit((r) => (r.schema = 2))).kind).toBe("invalid");
    expect(parseEvidence(edit((r) => (r.run_url = "http://example.com/run"))).kind).toBe("invalid");
    expect(parseEvidence(edit((r) => (r.suites = []))).kind).toBe("invalid");
    expect(parseEvidence(edit((r) => (r.finished_at = "2025-01-01T00:00:00Z"))).kind).toBe("invalid");
  });

  it("labels a CI report as a recorded CI run, never as live", () => {
    const load = parseEvidence(edit((r) => ((r.source = "ci"), (r.run_url = "https://ci.example/run/1"))));
    expect(load.kind).toBe("ok");
    if (load.kind === "ok") expect(sourceLabel(load.report.source)).toBe("Recorded CI run");
  });

  it("compares the report commit with the build commit only when the build knows it", () => {
    const commit = "f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1f1";
    expect(compareBuild(commit, undefined)).toBe("unknown");
    expect(compareBuild(commit, "")).toBe("unknown");
    expect(compareBuild(commit, "not-a-sha")).toBe("unknown");
    expect(compareBuild(commit, commit)).toBe("matches");
    expect(compareBuild(commit, commit.toUpperCase())).toBe("matches");
    expect(compareBuild(commit, "a".repeat(40))).toBe("older");
  });

  it("words mutation counts as guards caught and survived", () => {
    expect(countWords("mutation")).toEqual({ passed: "caught", failed: "survived" });
    expect(countWords("pgtap")).toEqual({ passed: "passed", failed: "failed" });
  });
});
