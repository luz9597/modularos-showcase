import "server-only";

import { io } from "next/cache";

import { createClient } from "@/lib/supabase/server";

import {
  candidateRows,
  interviewRows,
  questionRows,
  templateRows,
  type Candidate,
  type InterviewRow,
  type QuestionVersion,
} from "../schema";

// Every read goes through the visitor's JWT and RLS. The tenant id comes from the
// workspace resolved by slug (getWorkspace), itself an RLS-filtered list; the filter
// here only narrows to that workspace, it never widens access.

export interface LibraryQuestion {
  id: string;
  key: string;
  createdAt: string;
  /** Oldest first. */
  versions: QuestionVersion[];
  current: QuestionVersion;
  templates: { id: string; name: string }[];
}

export interface Template {
  id: string;
  name: string;
  items: { position: number; questionId: string; key: string }[];
}

const INTERVIEW_SELECT = `id, status, started_at, completed_at,
  candidates(id, name, role_applied),
  interview_templates(id, name),
  interview_questions(id, position, question_version_id,
    question_versions(id, version, prompt, guidance, created_at, question_id, questions(key, scope)),
    interview_answers(answer, recorded_at))`;

function sortInterview(row: InterviewRow): InterviewRow {
  return {
    ...row,
    interview_questions: [...row.interview_questions].sort((a, b) => a.position - b.position),
  };
}

/** Library questions (not candidate-specific ones) with every version, oldest first. */
export async function listQuestions(tenantId: string): Promise<LibraryQuestion[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("questions")
    .select(
      "id, key, scope, created_at, question_versions(id, version, prompt, guidance, created_at), template_items(interview_templates(id, name))",
    )
    .eq("tenant_id", tenantId)
    .eq("scope", "library")
    .order("created_at")
    .order("key");
  if (error) throw new Error(`Could not load questions: ${error.message}`);
  return questionRows
    .parse(data ?? [])
    .filter((row) => row.question_versions.length > 0)
    .map((row) => {
      const versions = [...row.question_versions].sort((a, b) => a.version - b.version);
      const templates = row.template_items
        .map((item) => item.interview_templates)
        .filter((t): t is { id: string; name: string } => t !== null);
      return {
        id: row.id,
        key: row.key,
        createdAt: row.created_at,
        versions,
        current: versions[versions.length - 1],
        templates,
      };
    });
}

export async function getQuestion(
  tenantId: string,
  questionId: string,
): Promise<LibraryQuestion | null> {
  const questions = await listQuestions(tenantId);
  return questions.find((q) => q.id === questionId) ?? null;
}

export async function listCandidates(tenantId: string): Promise<Candidate[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("candidates")
    .select("id, name, role_applied")
    .eq("tenant_id", tenantId)
    .order("name");
  if (error) throw new Error(`Could not load candidates: ${error.message}`);
  return candidateRows.parse(data ?? []);
}

export async function listTemplates(tenantId: string): Promise<Template[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("interview_templates")
    .select("id, name, template_items(position, question_id, questions(key))")
    .eq("tenant_id", tenantId)
    .order("name");
  if (error) throw new Error(`Could not load templates: ${error.message}`);
  return templateRows.parse(data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    items: [...row.template_items]
      .sort((a, b) => a.position - b.position)
      .map((item) => ({
        position: item.position,
        questionId: item.question_id,
        key: item.questions?.key ?? "unknown",
      })),
  }));
}

/** Every interview of the workspace with its bound versions and answers, newest first. */
export async function listInterviews(tenantId: string): Promise<InterviewRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("interviews")
    .select(INTERVIEW_SELECT)
    .eq("tenant_id", tenantId)
    .order("started_at", { ascending: false })
    .order("id");
  if (error) throw new Error(`Could not load interviews: ${error.message}`);
  return interviewRows.parse(data ?? []).map(sortInterview);
}

export async function getInterview(
  tenantId: string,
  interviewId: string,
): Promise<InterviewRow | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("interviews")
    .select(INTERVIEW_SELECT)
    .eq("tenant_id", tenantId)
    .eq("id", interviewId)
    .limit(1);
  if (error) throw new Error(`Could not load the interview: ${error.message}`);
  const [row] = interviewRows.parse(data ?? []);
  return row ? sortInterview(row) : null;
}

/** When the page's data was read. A request-time value, kept out of the prerendered shell. */
export async function readTimestamp(): Promise<string> {
  await io();
  return new Date().toISOString();
}
