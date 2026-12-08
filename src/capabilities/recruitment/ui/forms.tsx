"use client";

import { useActionState, useId, useState, type ReactNode } from "react";
import { CheckIcon, LockIcon, PlayIcon, PlusIcon, SaveIcon, UploadIcon } from "lucide-react";

import { StatusIcon } from "@/components/product/status";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { IDLE, type FormState } from "../schema";
import { inputClass, textareaClass } from "./form-styles";
import {
  completeInterview,
  createQuestion,
  publishVersion,
  recordAnswer,
  startInterview,
} from "../server/actions";

export function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-label font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** Field accessibility attributes: invalid state and the message that explains it. */
export function describedBy(id: string, state: FormState, field: string, hasHint = false) {
  const error = state.status === "error" ? state.fields?.[field] : undefined;
  return {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": error ? `${id}-error` : hasHint ? `${id}-hint` : undefined,
    error,
  };
}

/** The outcome of the last submit, announced politely. Database codes are shown as given. */
export function FormStatus({ state, className }: { state: FormState; className?: string }) {
  return (
    <p role="status" aria-live="polite" className={cn("min-h-5 text-sm", className)}>
      {state.status === "ok" ? (
        <span className="inline-flex items-center gap-1.5">
          <CheckIcon aria-hidden className="size-4 text-success" />
          {state.message}
        </span>
      ) : state.status === "error" ? (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <StatusIcon status="error" />
          {state.message}
          {state.code ? <code className="rounded-sm bg-muted px-1 text-xs">{state.code}</code> : null}
        </span>
      ) : null}
    </p>
  );
}

function split<T extends { error?: string }>(props: T): [Omit<T, "error">, string | undefined] {
  const { error, ...rest } = props;
  return [rest, error];
}

export function NewQuestionForm({ tenant }: { tenant: string }) {
  const [state, action, pending] = useActionState(createQuestion, IDLE);
  const uid = useId();
  const [keyProps, keyError] = split(describedBy(`${uid}-key`, state, "key", true));
  const [promptProps, promptError] = split(describedBy(`${uid}-prompt`, state, "prompt"));
  const [guidanceProps, guidanceError] = split(describedBy(`${uid}-guidance`, state, "guidance"));
  return (
    <form action={action} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <input type="hidden" name="tenant" value={tenant} />
      <Field id={keyProps.id} label="Key" hint="Lowercase, for example system-design" error={keyError}>
        <input {...keyProps} name="key" required autoComplete="off" className={cn(inputClass, "font-mono")} />
      </Field>
      <Field id={promptProps.id} label="Prompt" error={promptError}>
        <textarea {...promptProps} name="prompt" required minLength={5} maxLength={1000} className={textareaClass} />
      </Field>
      <Field id={guidanceProps.id} label="Guidance for the interviewer (optional)" error={guidanceError}>
        <textarea {...guidanceProps} name="guidance" maxLength={1000} className={textareaClass} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="h-11 md:h-8">
          <PlusIcon aria-hidden />
          {pending ? "Creating" : "Create question"}
        </Button>
        <FormStatus state={state} />
      </div>
    </form>
  );
}

export function PublishVersionForm({
  tenant,
  questionId,
  nextVersion,
  prompt,
  guidance,
  onPublished,
  onSubmit,
  submitLabel,
}: {
  tenant: string;
  questionId: string;
  nextVersion: number;
  prompt: string;
  guidance: string | null;
  onPublished?: (state: Extract<FormState, { status: "ok" }>) => void;
  /** Runs when the form is submitted, before the request leaves. */
  onSubmit?: () => void;
  submitLabel?: string;
}) {
  const [state, action, pending] = useActionState(async (previous: FormState, form: FormData) => {
    const next = await publishVersion(previous, form);
    if (next.status === "ok") onPublished?.(next);
    return next;
  }, IDLE);
  const uid = useId();
  const [promptProps, promptError] = split(describedBy(`${uid}-prompt`, state, "prompt", true));
  const [guidanceProps, guidanceError] = split(describedBy(`${uid}-guidance`, state, "guidance"));
  return (
    <form action={action} onSubmit={onSubmit} className="flex flex-col gap-3">
      <input type="hidden" name="tenant" value={tenant} />
      <input type="hidden" name="questionId" value={questionId} />
      <Field
        id={promptProps.id}
        label={`Prompt for version ${nextVersion}`}
        hint="Starts from the current text. Earlier versions stay as they are."
        error={promptError}
      >
        <textarea
          {...promptProps}
          name="prompt"
          required
          minLength={5}
          maxLength={1000}
          defaultValue={prompt}
          className={textareaClass}
        />
      </Field>
      <Field id={guidanceProps.id} label="Guidance (optional)" error={guidanceError}>
        <textarea
          {...guidanceProps}
          name="guidance"
          maxLength={1000}
          defaultValue={guidance ?? ""}
          className={textareaClass}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="h-11 md:h-8">
          <UploadIcon aria-hidden />
          {pending ? "Publishing" : (submitLabel ?? `Publish version ${nextVersion}`)}
        </Button>
        <FormStatus state={state} />
      </div>
    </form>
  );
}

export interface Option {
  id: string;
  label: string;
}

export function StartInterviewForm({
  tenant,
  candidates,
  templates,
  open,
  defaultTemplateId,
  showExtra = true,
  onStarted,
}: {
  tenant: string;
  candidates: Option[];
  templates: Option[];
  open: "detail" | "stay";
  defaultTemplateId?: string;
  showExtra?: boolean;
  onStarted?: (state: Extract<FormState, { status: "ok" }>) => void;
}) {
  const [state, action, pending] = useActionState(async (previous: FormState, form: FormData) => {
    const next = await startInterview(previous, form);
    if (next.status === "ok") onStarted?.(next);
    return next;
  }, IDLE);
  const uid = useId();
  const [candidateProps, candidateError] = split(describedBy(`${uid}-candidate`, state, "candidateId"));
  const [templateProps, templateError] = split(describedBy(`${uid}-template`, state, "templateId", true));
  const [extraProps, extraError] = split(describedBy(`${uid}-extra`, state, "extraPrompts", true));
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="tenant" value={tenant} />
      <input type="hidden" name="open" value={open} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id={candidateProps.id} label="Candidate" error={candidateError}>
          <select {...candidateProps} name="candidateId" required className={inputClass} defaultValue={candidates[0]?.id}>
            {candidates.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id={templateProps.id}
          label="Template"
          hint="Binds the latest version of each question now."
          error={templateError}
        >
          <select
            {...templateProps}
            name="templateId"
            required
            className={inputClass}
            defaultValue={defaultTemplateId ?? templates[0]?.id}
          >
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {showExtra ? (
        <Field
          id={extraProps.id}
          label="Extra questions for this candidate (optional)"
          hint="One per line, up to 5. Each becomes a candidate-specific question at version 1."
          error={extraError}
        >
          <textarea {...extraProps} name="extraPrompts" className={textareaClass} />
        </Field>
      ) : (
        <input type="hidden" name="extraPrompts" value="" />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending} className="h-11 md:h-8">
          <PlayIcon aria-hidden />
          {pending ? "Starting" : "Start interview"}
        </Button>
        <FormStatus state={state} />
      </div>
    </form>
  );
}

export function AnswerForm({
  tenant,
  interviewQuestionId,
  answer,
  label,
}: {
  tenant: string;
  interviewQuestionId: string;
  answer: string | null;
  label: string;
}) {
  const [state, action, pending] = useActionState(recordAnswer, IDLE);
  const uid = useId();
  const [answerProps, answerError] = split(describedBy(`${uid}-answer`, state, "answer"));
  const [draft, setDraft] = useState(answer ?? "");
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="tenant" value={tenant} />
      <input type="hidden" name="interviewQuestionId" value={interviewQuestionId} />
      <Field id={answerProps.id} label={label} error={answerError}>
        <textarea
          {...answerProps}
          name="answer"
          required
          maxLength={4000}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className={textareaClass}
        />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="outline"
          disabled={pending || draft.trim() === "" || draft === (answer ?? "")}
          className="h-11 md:h-8"
        >
          <SaveIcon aria-hidden />
          {pending ? "Saving" : answer ? "Update answer" : "Save answer"}
        </Button>
        <FormStatus state={state} />
      </div>
    </form>
  );
}

export function CompleteInterviewButton({
  tenant,
  interviewId,
  unanswered,
}: {
  tenant: string;
  interviewId: string;
  unanswered: number;
}) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(async (previous: FormState, form: FormData) => {
    const next = await completeInterview(previous, form);
    setOpen(false);
    return next;
  }, IDLE);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Dialog open={open} onOpenChange={(next) => !pending && setOpen(next)}>
        <DialogTrigger asChild>
          <Button className="h-11 md:h-8">
            <LockIcon aria-hidden />
            Complete interview
          </Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Complete this interview?</DialogTitle>
            <DialogDescription>
              The database locks a completed interview. Its answers can no longer change and it never
              reopens.
              {unanswered > 0 ? ` ${unanswered} question${unanswered === 1 ? " has" : "s have"} no answer yet.` : ""}
            </DialogDescription>
          </DialogHeader>
          <form action={action}>
            <input type="hidden" name="tenant" value={tenant} />
            <input type="hidden" name="interviewId" value={interviewId} />
            <DialogFooter>
              <DialogClose asChild>
                <Button type="button" variant="outline" disabled={pending} className="h-11 md:h-8">
                  Cancel
                </Button>
              </DialogClose>
              <Button type="submit" disabled={pending} className="h-11 md:h-8">
                <LockIcon aria-hidden />
                {pending ? "Completing" : "Complete and lock"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <FormStatus state={state} />
    </div>
  );
}
