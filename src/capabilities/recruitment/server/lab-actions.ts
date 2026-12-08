"use server";

import { z } from "zod";

import { getWorkspace } from "@/capabilities/tenancy/server/shell";
import type { CheckItem } from "@/components/product/check-list";
import { createClient } from "@/lib/supabase/server";

import { RECRUITMENT_CAPABILITY } from "../schema";

// Historical Integrity Lab. Every function here reads the database again at call time,
// as the visitor (publishable key + JWT), and reports exactly what Postgres answered.

const slug = z.string().regex(/^[a-z0-9-]{2,40}$/);

const verifyInput = z.object({
  tenant: slug,
  questionId: z.uuid(),
  earlier: z.object({
    interviewId: z.uuid(),
    versionId: z.uuid(),
    version: z.number().int().positive(),
    prompt: z.string(),
    guidance: z.string().nullable(),
  }),
  laterInterviewId: z.uuid(),
});
export type VerifyInput = z.input<typeof verifyInput>;

const bindingRows = z.array(
  z.object({
    id: z.uuid(),
    interview_id: z.uuid(),
    question_version_id: z.uuid(),
    interviews: z.object({ started_at: z.string(), status: z.string() }).nullable(),
    question_versions: z
      .object({
        id: z.uuid(),
        version: z.number().int(),
        prompt: z.string(),
        guidance: z.string().nullable(),
        created_at: z.string(),
        question_id: z.uuid(),
      })
      .nullable(),
  }),
);

const versionRows = z.array(
  z.object({ id: z.uuid(), version: z.number().int(), created_at: z.string() }),
);

export interface FreshBinding {
  interviewId: string;
  status: string;
  startedAt: string;
  versionId: string;
  version: number;
  prompt: string;
  guidance: string | null;
}

export type VerifyResult =
  | {
      ok: true;
      readAt: string;
      checks: CheckItem[];
      earlier: FreshBinding | null;
      later: FreshBinding | null;
      latestVersion: number;
    }
  | { ok: false; message: string; code?: string };

/** Postgres timestamps keep microseconds; Date would round them away. */
function micros(iso: string): bigint {
  const match = /^(.*?T\d\d:\d\d:\d\d)(?:\.(\d+))?(.*)$/.exec(iso);
  if (!match) return BigInt(Date.parse(iso)) * BigInt(1000);
  const [, base, fraction = "", zone] = match;
  return (
    BigInt(Date.parse(`${base}${zone}`)) * BigInt(1000) +
    BigInt(fraction.padEnd(6, "0").slice(0, 6))
  );
}

const UNAVAILABLE = { ok: false as const, message: "This workspace is not available to your session." };

async function recruitmentWorkspace(tenant: string) {
  const workspace = await getWorkspace(tenant);
  if (!workspace || !workspace.capabilities.includes(RECRUITMENT_CAPABILITY)) return null;
  return workspace;
}

/**
 * Re-reads both interviews' bindings for one question and the question's versions,
 * then compares them with the baseline the page showed before the visitor acted.
 */
export async function verifyIntegrity(raw: VerifyInput): Promise<VerifyResult> {
  const parsed = verifyInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const input = parsed.data;
  const workspace = await recruitmentWorkspace(input.tenant);
  if (!workspace) return UNAVAILABLE;

  const supabase = await createClient();
  const [bindings, versions] = await Promise.all([
    supabase
      .from("interview_questions")
      .select(
        "id, interview_id, question_version_id, interviews(started_at, status), question_versions(id, version, prompt, guidance, created_at, question_id)",
      )
      .eq("tenant_id", workspace.id)
      .in("interview_id", [input.earlier.interviewId, input.laterInterviewId]),
    supabase
      .from("question_versions")
      .select("id, version, created_at")
      .eq("tenant_id", workspace.id)
      .eq("question_id", input.questionId)
      .order("version"),
  ]);
  if (bindings.error) return { ok: false, message: bindings.error.message, code: bindings.error.code };
  if (versions.error) return { ok: false, message: versions.error.message, code: versions.error.code };
  const readAt = new Date().toISOString();

  const rows = bindingRows.parse(bindings.data ?? []);
  const allVersions = versionRows.parse(versions.data ?? []);
  const latestVersion = allVersions.at(-1)?.version ?? 0;

  const fresh = (interviewId: string): FreshBinding | null => {
    const row = rows.find(
      (r) => r.interview_id === interviewId && r.question_versions?.question_id === input.questionId,
    );
    if (!row?.question_versions || !row.interviews) return null;
    return {
      interviewId,
      status: row.interviews.status,
      startedAt: row.interviews.started_at,
      versionId: row.question_versions.id,
      version: row.question_versions.version,
      prompt: row.question_versions.prompt,
      guidance: row.question_versions.guidance,
    };
  };
  const earlier = fresh(input.earlier.interviewId);
  const later = fresh(input.laterInterviewId);

  const checks: CheckItem[] = [];
  checks.push(
    earlier && earlier.versionId === input.earlier.versionId
      ? {
          name: `Earlier interview is still bound to version ${input.earlier.version}`,
          result: "pass",
          layer: "Trigger",
          detail: "interview_questions row re-read now; its version id equals the baseline.",
        }
      : {
          name: `Earlier interview is still bound to version ${input.earlier.version}`,
          result: "error",
          layer: "Trigger",
          detail: earlier
            ? `Now bound to version ${earlier.version}.`
            : "The binding was not found in this workspace.",
        },
  );
  const textSame =
    earlier !== null &&
    earlier.versionId === input.earlier.versionId &&
    earlier.prompt === input.earlier.prompt &&
    earlier.guidance === input.earlier.guidance;
  checks.push({
    name: `Version ${input.earlier.version} text is unchanged`,
    result: textSame ? "pass" : "error",
    layer: "Trigger",
    detail: textSame
      ? "Prompt and guidance re-read now are identical to the baseline."
      : "The prompt or guidance differs from the baseline.",
  });

  if (later) {
    // The version that was the latest when the later interview started.
    // Strictly earlier: start_interview binds what was committed before its transaction.
    const started = micros(later.startedAt);
    const expected = allVersions.filter((v) => micros(v.created_at) < started).at(-1);
    const bound = expected !== undefined && expected.id === later.versionId;
    checks.push({
      name: `Later interview is bound to version ${expected?.version ?? "?"}, the latest when it started`,
      result: bound ? "pass" : "error",
      layer: "SQL function",
      detail: bound
        ? `Bound by app.start_interview. The question is at version ${latestVersion} now.`
        : `Bound to version ${later.version} instead.`,
    });
    if (earlier && earlier.versionId !== later.versionId) {
      checks.push({
        name: "Each interview keeps the text of its own version",
        result: earlier.prompt !== later.prompt || earlier.guidance !== later.guidance ? "pass" : "error",
        layer: "Constraint",
        detail: `Version ${earlier.version} and version ${later.version} are separate rows referenced by id.`,
      });
    }
  } else {
    checks.push({
      name: "Later interview binding",
      result: "error",
      layer: "App",
      detail: "The later interview has no binding for this question in this workspace.",
    });
  }

  return { ok: true, readAt, checks, earlier, later, latestVersion };
}

export interface GuardResult {
  ok: true;
  ranAt: string;
  checks: CheckItem[];
  /** What PostgREST returned for the refused write, verbatim. */
  response: { status: number; code: string | null; message: string | null; hint: string | null };
}
export type GuardOutcome = GuardResult | { ok: false; message: string; code?: string };

const editInput = z.object({ tenant: slug, versionId: z.uuid() });

/** The layer that produced an error code, as far as the code tells. */
function layerOf(code: string | undefined, message: string | undefined): string {
  if (code === "MO006" || code === "MO007") return "Trigger";
  if (code === "42501" && message?.startsWith("permission denied for table")) return "Table privileges";
  if (code === "42501") return "SQL function";
  if (code === "23514") return "Constraint";
  return "Database";
}

/**
 * Tries to rewrite a published version with a plain table UPDATE through the
 * visitor's own client, then re-reads the row to show whether it changed.
 */
export async function tryEditPublishedVersion(raw: z.input<typeof editInput>): Promise<GuardOutcome> {
  const parsed = editInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const workspace = await recruitmentWorkspace(parsed.data.tenant);
  if (!workspace) return UNAVAILABLE;
  const supabase = await createClient();

  const read = () =>
    supabase
      .from("question_versions")
      .select("id, version, prompt, guidance")
      .eq("tenant_id", workspace.id)
      .eq("id", parsed.data.versionId)
      .maybeSingle();
  const before = await read();
  if (before.error || !before.data) {
    return { ok: false, message: before.error?.message ?? "Version not found in this workspace." };
  }
  const original = before.data as { version: number; prompt: string; guidance: string | null };

  const attempt = await supabase
    .from("question_versions")
    .update({ prompt: `${original.prompt} (edited by the Integrity Lab)` })
    .eq("tenant_id", workspace.id)
    .eq("id", parsed.data.versionId)
    .select("id");
  const after = await read();
  const ranAt = new Date().toISOString();
  const unchanged =
    !after.error &&
    after.data !== null &&
    (after.data as { prompt: string }).prompt === original.prompt &&
    (after.data as { guidance: string | null }).guidance === original.guidance;

  const err = attempt.error;
  const changedRows = attempt.data?.length ?? 0;
  const checks: CheckItem[] = [
    err
      ? {
          name: `UPDATE question_versions (version ${original.version}) as your session`,
          result: "blocked",
          layer: layerOf(err.code, err.message),
          code: err.code,
          detail: err.message,
        }
      : {
          name: `UPDATE question_versions (version ${original.version}) as your session`,
          result: changedRows === 0 ? "blocked" : "error",
          layer: changedRows === 0 ? "RLS" : "None",
          detail:
            changedRows === 0
              ? "No error, but 0 rows were visible to update."
              : `${changedRows} row changed: the guard did not hold.`,
        },
    {
      name: `Version ${original.version} re-read after the attempt`,
      result: unchanged ? "pass" : "error",
      layer: "Database",
      detail: unchanged ? "Prompt and guidance are identical to before." : "The row changed or could not be read.",
    },
  ];
  return {
    ok: true,
    ranAt,
    checks,
    response: {
      status: attempt.status,
      code: err?.code ?? null,
      message: err?.message ?? null,
      hint: err?.hint ?? null,
    },
  };
}

const answerInput = z.object({ tenant: slug, interviewQuestionId: z.uuid() });

/** Calls record_answer on a question of a completed interview, then re-reads the stored answer. */
export async function tryAnswerCompletedInterview(raw: z.input<typeof answerInput>): Promise<GuardOutcome> {
  const parsed = answerInput.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Invalid request." };
  const workspace = await recruitmentWorkspace(parsed.data.tenant);
  if (!workspace) return UNAVAILABLE;
  const supabase = await createClient();

  const read = () =>
    supabase
      .from("interview_answers")
      .select("answer, recorded_at")
      .eq("tenant_id", workspace.id)
      .eq("interview_question_id", parsed.data.interviewQuestionId)
      .maybeSingle();
  const status = await supabase
    .from("interview_questions")
    .select("id, interviews(status)")
    .eq("tenant_id", workspace.id)
    .eq("id", parsed.data.interviewQuestionId)
    .maybeSingle();
  const interviewStatus = z
    .object({ interviews: z.object({ status: z.string() }).nullable() })
    .safeParse(status.data);
  if (status.error || !interviewStatus.success || interviewStatus.data.interviews?.status !== "completed") {
    return { ok: false, message: "That question does not belong to a completed interview in this workspace." };
  }
  const before = await read();
  const attempt = await supabase.rpc("record_answer", {
    p_interview_question_id: parsed.data.interviewQuestionId,
    p_answer: "Changed after completion by the Integrity Lab",
  });
  const after = await read();
  const ranAt = new Date().toISOString();
  const answerOf = (r: typeof before) =>
    r.data ? (r.data as { answer: string; recorded_at: string }) : null;
  const unchanged =
    !before.error &&
    !after.error &&
    answerOf(before)?.answer === answerOf(after)?.answer &&
    answerOf(before)?.recorded_at === answerOf(after)?.recorded_at;

  const err = attempt.error;
  const checks: CheckItem[] = [
    err
      ? {
          name: "record_answer on a completed interview",
          result: "blocked",
          layer: layerOf(err.code, err.message),
          code: err.code,
          detail: err.message,
        }
      : {
          name: "record_answer on a completed interview",
          result: "error",
          layer: "None",
          detail: "The call succeeded: the guard did not hold.",
        },
    {
      name: "Stored answer re-read after the attempt",
      result: unchanged ? "pass" : "error",
      layer: "Database",
      detail: unchanged
        ? `Unchanged: “${answerOf(after)?.answer ?? "no answer"}”`
        : "The stored answer changed or could not be read.",
    },
  ];
  return {
    ok: true,
    ranAt,
    checks,
    response: {
      status: attempt.status,
      code: err?.code ?? null,
      message: err?.message ?? null,
      hint: err?.hint ?? null,
    },
  };
}
