// Recorded test evidence (evidence/latest.json, schema 1). Pure: parsed and summarised
// here, read from disk in server/evidence.ts. A report is always labelled as recorded,
// never as live, and its counts are shown exactly as recorded.
import { z } from "zod";

const count = z.number().int().nonnegative();

export const SUITE_KEYS = ["pgtap", "unit", "integration", "e2e", "mutation"] as const;
export type SuiteKey = (typeof SUITE_KEYS)[number];

export const evidenceReport = z
  .object({
    schema: z.literal(1),
    source: z.enum(["local", "ci"]),
    run_url: z.url({ protocol: /^https$/ }).nullable(),
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    commit_short: z.string().regex(/^[0-9a-f]{7}$/),
    branch: z.string().min(1).max(200),
    dirty: z.boolean(),
    started_at: z.iso.datetime({ offset: true }),
    finished_at: z.iso.datetime({ offset: true }),
    environment: z.object({ node: z.string(), postgres: z.string(), os: z.string() }),
    suites: z
      .array(
        z.object({
          key: z.enum(SUITE_KEYS),
          label: z.string().min(1),
          command: z.string().min(1),
          passed: count,
          failed: count,
          skipped: count,
          duration_ms: count,
          files: z.array(z.object({ name: z.string().min(1), passed: count, failed: count })),
          /** What failed, as each runner reported it. Older reports have none. */
          failures: z
            .array(z.object({ file: z.string(), title: z.string(), error: z.string().nullable() }))
            .max(50)
            .optional(),
          notes: z.string().nullable(),
        }),
      )
      .min(1),
  })
  .refine((r) => r.commit.startsWith(r.commit_short), {
    message: "commit_short is not the start of commit",
    path: ["commit_short"],
  })
  .refine((r) => Date.parse(r.finished_at) >= Date.parse(r.started_at), {
    message: "finished_at is before started_at",
    path: ["finished_at"],
  });

export type EvidenceReport = z.infer<typeof evidenceReport>;
export type EvidenceSuite = EvidenceReport["suites"][number];

export type EvidenceLoad =
  | { kind: "missing" }
  | { kind: "invalid"; problems: string[] }
  | { kind: "ok"; report: EvidenceReport };

/** Turns the raw file text into a report, or says exactly why it cannot be shown. */
export function parseEvidence(text: string): EvidenceLoad {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { kind: "invalid", problems: ["The file is not valid JSON."] };
  }
  const parsed = evidenceReport.safeParse(json);
  if (!parsed.success) {
    return {
      kind: "invalid",
      problems: parsed.error.issues
        .slice(0, 6)
        .map((issue) => `${issue.path.join(".") || "report"}: ${issue.message}`),
    };
  }
  return { kind: "ok", report: parsed.data };
}

export type BuildMatch = "matches" | "older" | "unknown";

/**
 * Compares the report's commit with the commit this build was made from. The build
 * commit is known only where the platform provides it (VERCEL_GIT_COMMIT_SHA); anything
 * else is "unknown". A report committed to the repository always names an earlier commit
 * than the one that contains it, so a different commit is reported as older.
 */
export function compareBuild(reportCommit: string, buildCommit: string | null | undefined): BuildMatch {
  const build = buildCommit?.trim().toLowerCase();
  if (!build || !/^[0-9a-f]{7,40}$/.test(build)) return "unknown";
  return reportCommit.startsWith(build) || build.startsWith(reportCommit) ? "matches" : "older";
}

export const BUILD_MATCH_LABEL: Record<BuildMatch, string> = {
  matches: "matches this build",
  older: "older than this build",
  unknown: "unknown",
};

/** Words for the two counts. For mutation, passed means a guard was caught. */
export function countWords(key: SuiteKey): { passed: string; failed: string } {
  return key === "mutation" ? { passed: "caught", failed: "survived" } : { passed: "passed", failed: "failed" };
}

export function sourceLabel(source: EvidenceReport["source"]): string {
  return source === "ci" ? "Recorded CI run" : "Recorded local run";
}

export function durationMs(report: EvidenceReport): number {
  return Date.parse(report.finished_at) - Date.parse(report.started_at);
}

export interface EvidenceTotals {
  passed: number;
  failed: number;
  skipped: number;
  suites: number;
  suitesWithFailures: number;
}

/** Totals over the test suites. Mutation guards are counted separately by the caller. */
export function totals(report: EvidenceReport): EvidenceTotals {
  const tests = report.suites.filter((s) => s.key !== "mutation");
  return {
    passed: tests.reduce((n, s) => n + s.passed, 0),
    failed: tests.reduce((n, s) => n + s.failed, 0),
    skipped: tests.reduce((n, s) => n + s.skipped, 0),
    suites: report.suites.length,
    suitesWithFailures: report.suites.filter((s) => s.failed > 0).length,
  };
}

/** Commands that produce the results a report records. Shown in the empty state. */
export const SUITE_COMMANDS: { key: SuiteKey; command: string }[] = [
  { key: "pgtap", command: "pnpm test:db" },
  { key: "unit", command: "pnpm test:unit" },
  { key: "integration", command: "pnpm test:integration" },
  { key: "e2e", command: "pnpm exec playwright test" },
  { key: "mutation", command: "pnpm test:mutation" },
];
