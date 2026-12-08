// "Why it matters" content for the Historical Integrity Lab. Names point at real SQL
// objects in the migration below; keep them in sync with it.

export const RECRUITMENT_SQL = "supabase/migrations/20261208000600_recruitment.sql";
export const RECRUITMENT_TESTS = "supabase/tests/database/06_recruitment.sql";

export interface Enforcer {
  name: string;
  kind: "Trigger" | "SQL function" | "Constraint" | "Table privileges";
  code?: string;
  note: string;
}

export const INTEGRITY_INFO = {
  why: "An interview record is evidence. If editing a library question rewrote what earlier candidates were asked, their answers would be judged against words they never saw.",
  invariant:
    "Publishing a new version never changes an interview that already started. Each interview keeps the exact version it bound at start, and a completed interview never changes again.",
  enforcedBy: [
    {
      name: "question_versions_immutable",
      kind: "Trigger",
      code: "MO006",
      note: "BEFORE UPDATE OR DELETE on question_versions, via app.reject_version_mutation. Refuses every client role, the service role included. A DELETE running as the table owner passes, so tenant cascades work. A sibling trigger blocks TRUNCATE.",
    },
    {
      name: "public.publish_question_version",
      kind: "SQL function",
      note: "Locks the question row and inserts version n+1. It never touches version n.",
    },
    {
      name: "app.start_interview",
      kind: "SQL function",
      note: "Binds the version id that is latest at that moment into interview_questions, in the same transaction that creates the interview.",
    },
    {
      name: "interview_questions_immutable",
      kind: "Trigger",
      code: "MO006",
      note: "A binding cannot be re-pointed or removed once written.",
    },
    {
      name: "interview_questions_bind_at_start",
      kind: "Trigger",
      code: "MO007",
      note: "app.bind_only_at_start: questions can be added only in the transaction that starts the interview.",
    },
    {
      name: "interview_answers_locked_after_completion",
      kind: "Trigger",
      code: "MO007",
      note: "app.answer_while_in_progress: answers of a completed interview cannot be inserted, changed or deleted.",
    },
    {
      name: "interviews_transition",
      kind: "Trigger",
      code: "MO007",
      note: "app.interview_transition: a completed interview never reopens, and its identity columns never change.",
    },
    {
      name: "grant select … to authenticated",
      kind: "Table privileges",
      code: "42501",
      note: "Visitors get SELECT only on recruitment tables. Every write goes through the functions above.",
    },
  ] satisfies Enforcer[],
};
