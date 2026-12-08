// Serializable data the Historical Integrity Lab renders. Built on the server from
// RLS-filtered reads (see server/queries.ts).
import type { InterviewRow } from "./schema";
import type { LibraryQuestion, Template } from "./server/queries";

export interface LabVersion {
  id: string;
  version: number;
  prompt: string;
  guidance: string | null;
  createdAt: string;
}

export interface LabQuestion {
  id: string;
  key: string;
  versions: LabVersion[];
  templateIds: string[];
}

export interface LabBinding {
  interviewQuestionId: string;
  position: number;
  questionId: string;
  versionId: string;
  version: number;
  prompt: string;
  guidance: string | null;
  answer: string | null;
}

export interface LabInterview {
  id: string;
  candidate: string;
  status: "in_progress" | "completed";
  startedAt: string;
  templateName: string;
  bindings: LabBinding[];
}

export interface LabData {
  tenant: string;
  /** When these rows were read from the database (ISO, UTC). */
  readAt: string;
  questions: LabQuestion[];
  templates: { id: string; name: string; questionIds: string[] }[];
  candidates: { id: string; label: string }[];
  interviews: LabInterview[];
}

export function toLabData(input: {
  tenant: string;
  readAt: string;
  questions: LibraryQuestion[];
  templates: Template[];
  candidates: { id: string; name: string; role_applied: string }[];
  interviews: InterviewRow[];
}): LabData {
  const templates = input.templates.map((t) => ({
    id: t.id,
    name: t.name,
    questionIds: t.items.map((item) => item.questionId),
  }));
  return {
    tenant: input.tenant,
    readAt: input.readAt,
    // Only questions an interview can bind: those in at least one template.
    questions: input.questions
      .map((q) => ({
        id: q.id,
        key: q.key,
        versions: q.versions.map((v) => ({
          id: v.id,
          version: v.version,
          prompt: v.prompt,
          guidance: v.guidance,
          createdAt: v.created_at,
        })),
        templateIds: templates.filter((t) => t.questionIds.includes(q.id)).map((t) => t.id),
      }))
      .filter((q) => q.templateIds.length > 0),
    templates,
    candidates: input.candidates.map((c) => ({ id: c.id, label: `${c.name} · ${c.role_applied}` })),
    interviews: input.interviews.map((i) => ({
      id: i.id,
      candidate: i.candidates?.name ?? "Unknown candidate",
      status: i.status,
      startedAt: i.started_at,
      templateName: i.interview_templates?.name ?? "Unknown template",
      bindings: i.interview_questions
        .filter((q) => q.question_versions !== null)
        .map((q) => ({
          interviewQuestionId: q.id,
          position: q.position,
          questionId: q.question_versions!.question_id,
          versionId: q.question_versions!.id,
          version: q.question_versions!.version,
          prompt: q.question_versions!.prompt,
          guidance: q.question_versions!.guidance,
          answer: q.interview_answers?.answer ?? null,
        })),
    })),
  };
}
