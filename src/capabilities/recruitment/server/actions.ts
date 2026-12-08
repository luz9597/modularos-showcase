"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import { getWorkspace } from "@/capabilities/tenancy/server/shell";
import { createClient } from "@/lib/supabase/server";

import {
  completeInterviewInput,
  createQuestionInput,
  publishVersionInput,
  recordAnswerInput,
  startInterviewInput,
  createQuestionResult,
  publishVersionResult,
  startInterviewResult,
  RECRUITMENT_CAPABILITY,
  type FormState,
} from "../schema";
import { describeDbError, invalidInput } from "./errors";

// Form Server Actions. Each one resolves the workspace from the slug through RLS,
// checks the row belongs to it, then calls the SQL function, which checks write
// access again (app.assert_writer) and owns the invariant.

const NOT_FOUND: FormState = {
  status: "error",
  message: "This workspace is not available to your session or has no recruitment module.",
};

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

async function recruitmentWorkspace(slug: string) {
  const workspace = await getWorkspace(slug);
  if (!workspace || !workspace.capabilities.includes(RECRUITMENT_CAPABILITY)) return null;
  return workspace;
}

/** True when the row with this id is visible to the caller inside this workspace. */
async function belongs(
  table: "questions" | "interviews" | "interview_questions" | "candidates" | "interview_templates",
  id: string,
  tenantId: string,
): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table)
    .select("id")
    .eq("tenant_id", tenantId)
    .eq("id", id)
    .limit(1);
  return !error && (data?.length ?? 0) === 1;
}

export async function createQuestion(_: FormState, form: FormData): Promise<FormState> {
  const input = createQuestionInput.safeParse({
    tenant: text(form, "tenant"),
    key: text(form, "key"),
    prompt: text(form, "prompt"),
    guidance: text(form, "guidance"),
  });
  if (!input.success) return invalidInput(input.error);
  const workspace = await recruitmentWorkspace(input.data.tenant);
  if (!workspace) return NOT_FOUND;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_question", {
    p_tenant_id: workspace.id,
    p_key: input.data.key,
    p_prompt: input.data.prompt,
    p_guidance: input.data.guidance ?? undefined,
  });
  if (error) return describeDbError(error);
  const result = createQuestionResult.parse(data);
  refresh();
  return {
    status: "ok",
    message: `Question ${input.data.key} created at version 1.`,
    id: result.question_id,
    version: result.version,
  };
}

export async function publishVersion(_: FormState, form: FormData): Promise<FormState> {
  const input = publishVersionInput.safeParse({
    tenant: text(form, "tenant"),
    questionId: text(form, "questionId"),
    prompt: text(form, "prompt"),
    guidance: text(form, "guidance"),
  });
  if (!input.success) return invalidInput(input.error);
  const workspace = await recruitmentWorkspace(input.data.tenant);
  if (!workspace || !(await belongs("questions", input.data.questionId, workspace.id))) return NOT_FOUND;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("publish_question_version", {
    p_question_id: input.data.questionId,
    p_prompt: input.data.prompt,
    p_guidance: input.data.guidance ?? undefined,
  });
  if (error) return describeDbError(error);
  const result = publishVersionResult.parse(data);
  refresh();
  return {
    status: "ok",
    message: `Version ${result.version} published.`,
    id: result.version_id,
    version: result.version,
    at: new Date().toISOString(),
  };
}

export async function startInterview(_: FormState, form: FormData): Promise<FormState> {
  const input = startInterviewInput.safeParse({
    tenant: text(form, "tenant"),
    open: text(form, "open") || undefined,
    candidateId: text(form, "candidateId"),
    templateId: text(form, "templateId"),
    extraPrompts: text(form, "extraPrompts"),
  });
  if (!input.success) return invalidInput(input.error);
  const workspace = await recruitmentWorkspace(input.data.tenant);
  if (!workspace) return NOT_FOUND;
  const [candidateOk, templateOk] = await Promise.all([
    belongs("candidates", input.data.candidateId, workspace.id),
    belongs("interview_templates", input.data.templateId, workspace.id),
  ]);
  if (!candidateOk || !templateOk) return NOT_FOUND;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_interview", {
    p_tenant_id: workspace.id,
    p_candidate_id: input.data.candidateId,
    p_template_id: input.data.templateId,
    p_extra_prompts: input.data.extraPrompts,
  });
  if (error) return describeDbError(error);
  const result = startInterviewResult.parse(data);
  if (input.data.open === "detail") {
    redirect(`/w/${workspace.slug}/recruitment/interviews/${result.interview_id}`);
  }
  refresh();
  return {
    status: "ok",
    message: `Interview started with ${result.questions} bound questions.`,
    id: result.interview_id,
    at: new Date().toISOString(),
  };
}

export async function recordAnswer(_: FormState, form: FormData): Promise<FormState> {
  const input = recordAnswerInput.safeParse({
    tenant: text(form, "tenant"),
    interviewQuestionId: text(form, "interviewQuestionId"),
    answer: text(form, "answer"),
  });
  if (!input.success) return invalidInput(input.error);
  const workspace = await recruitmentWorkspace(input.data.tenant);
  if (!workspace || !(await belongs("interview_questions", input.data.interviewQuestionId, workspace.id))) {
    return NOT_FOUND;
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_answer", {
    p_interview_question_id: input.data.interviewQuestionId,
    p_answer: input.data.answer,
  });
  if (error) return describeDbError(error);
  refresh();
  return { status: "ok", message: "Answer saved." };
}

export async function completeInterview(_: FormState, form: FormData): Promise<FormState> {
  const input = completeInterviewInput.safeParse({
    tenant: text(form, "tenant"),
    interviewId: text(form, "interviewId"),
  });
  if (!input.success) return invalidInput(input.error);
  const workspace = await recruitmentWorkspace(input.data.tenant);
  if (!workspace || !(await belongs("interviews", input.data.interviewId, workspace.id))) return NOT_FOUND;

  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_interview", { p_interview_id: input.data.interviewId });
  if (error) return describeDbError(error);
  refresh();
  return { status: "ok", message: "Interview completed. Its answers are now locked." };
}
