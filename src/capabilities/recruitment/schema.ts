// Shapes at the recruitment boundary: rows read through RLS, RPC results and form input.
// Every value that crosses into the app is parsed here first.
import { z } from "zod";

export const RECRUITMENT_CAPABILITY = "recruitment";

const uuid = z.uuid();

/** Either a single embedded row or a one-element array, depending on how PostgREST sees the FK. */
function oneOf<T extends z.ZodType>(schema: T) {
  return z.union([schema, z.array(schema)]).transform((value) =>
    Array.isArray(value) ? (value[0] ?? null) : value,
  );
}

export const versionRow = z.object({
  id: uuid,
  version: z.number().int().positive(),
  prompt: z.string(),
  guidance: z.string().nullable(),
  created_at: z.string(),
});
export type QuestionVersion = z.infer<typeof versionRow>;

export const questionRows = z.array(
  z.object({
    id: uuid,
    key: z.string(),
    scope: z.enum(["library", "candidate"]),
    created_at: z.string(),
    question_versions: z.array(versionRow),
    template_items: z.array(
      z.object({ interview_templates: oneOf(z.object({ id: uuid, name: z.string() })).nullable() }),
    ),
  }),
);

export const candidateRows = z.array(
  z.object({ id: uuid, name: z.string(), role_applied: z.string() }),
);
export type Candidate = z.infer<typeof candidateRows>[number];

export const templateRows = z.array(
  z.object({
    id: uuid,
    name: z.string(),
    template_items: z.array(
      z.object({ position: z.number().int(), question_id: uuid, questions: oneOf(z.object({ key: z.string() })).nullable() }),
    ),
  }),
);

const interviewStatus = z.enum(["in_progress", "completed"]);
export type InterviewStatus = z.infer<typeof interviewStatus>;

const boundVersion = z.object({
  id: uuid,
  version: z.number().int().positive(),
  prompt: z.string(),
  guidance: z.string().nullable(),
  created_at: z.string(),
  question_id: uuid,
  questions: oneOf(z.object({ key: z.string(), scope: z.enum(["library", "candidate"]) })).nullable(),
});

export const interviewRows = z.array(
  z.object({
    id: uuid,
    status: interviewStatus,
    started_at: z.string(),
    completed_at: z.string().nullable(),
    candidates: oneOf(z.object({ id: uuid, name: z.string(), role_applied: z.string() })).nullable(),
    interview_templates: oneOf(z.object({ id: uuid, name: z.string() })).nullable(),
    interview_questions: z.array(
      z.object({
        id: uuid,
        position: z.number().int(),
        question_version_id: uuid,
        question_versions: oneOf(boundVersion).nullable(),
        interview_answers: z
          .union([
            z.array(z.object({ answer: z.string(), recorded_at: z.string() })),
            z.object({ answer: z.string(), recorded_at: z.string() }),
            z.null(),
          ])
          .transform((value) => (Array.isArray(value) ? (value[0] ?? null) : value)),
      }),
    ),
  }),
);
export type InterviewRow = z.infer<typeof interviewRows>[number];
export type BoundQuestion = InterviewRow["interview_questions"][number];

// RPC results (supabase/migrations/20261208000600_recruitment.sql)
export const createQuestionResult = z.object({
  question_id: uuid,
  version_id: uuid,
  version: z.literal(1),
});
export const publishVersionResult = z.object({
  question_id: uuid,
  version_id: uuid,
  version: z.number().int().positive(),
});
export const startInterviewResult = z.object({
  interview_id: uuid,
  questions: z.number().int().positive(),
});

// Form input. Limits mirror the table checks so most mistakes are caught before the RPC;
// the database still enforces them.
const prompt = z
  .string()
  .trim()
  .min(5, "Write at least 5 characters.")
  .max(1000, "Keep it under 1000 characters.");
const guidance = z
  .string()
  .trim()
  .max(1000, "Keep it under 1000 characters.")
  .transform((value) => (value === "" ? null : value));

export const createQuestionInput = z.object({
  tenant: z.string().regex(/^[a-z0-9-]{2,40}$/),
  key: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9_-]{1,60}$/, "Use 2 to 61 lowercase letters, digits, - or _."),
  prompt,
  guidance,
});

export const publishVersionInput = z.object({
  tenant: z.string().regex(/^[a-z0-9-]{2,40}$/),
  questionId: uuid,
  prompt,
  guidance,
});

export const startInterviewInput = z.object({
  tenant: z.string().regex(/^[a-z0-9-]{2,40}$/),
  open: z.enum(["detail", "stay"]).default("stay"),
  candidateId: z.uuid("Choose a candidate."),
  templateId: z.uuid("Choose a template."),
  extraPrompts: z
    .string()
    .transform((value) =>
      value
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
    )
    .pipe(
      z
        .array(z.string().min(5, "Each extra question needs at least 5 characters.").max(1000))
        .max(5, "At most 5 extra questions."),
    ),
});

export const recordAnswerInput = z.object({
  tenant: z.string().regex(/^[a-z0-9-]{2,40}$/),
  interviewQuestionId: uuid,
  answer: z.string().trim().min(1, "Write an answer first.").max(4000, "Keep it under 4000 characters."),
});

export const completeInterviewInput = z.object({
  tenant: z.string().regex(/^[a-z0-9-]{2,40}$/),
  interviewId: uuid,
});

/** Result of a form Server Action. `fields` carries per-field messages. */
export type FormState =
  | { status: "idle" }
  | { status: "ok"; message: string; id?: string; version?: number; at?: string }
  | { status: "error"; message: string; code?: string; fields?: Record<string, string> };

export const IDLE: FormState = { status: "idle" };
