import "server-only";

import type { z } from "zod";

import type { FormState } from "../schema";

export interface DbError {
  message: string;
  code?: string;
  details?: string | null;
  hint?: string | null;
}

/** Human text for the codes the recruitment functions raise. The code is always kept. */
export function describeDbError(error: DbError): FormState {
  const code = error.code;
  const message = (() => {
    switch (code) {
      case "MO006":
        return "Published versions cannot be changed. Publish a new version instead.";
      case "MO007":
        return "This interview is completed and locked.";
      case "MO010":
        return "Rate limited. Try again in a minute.";
      case "42501":
        return "Your session is not allowed to change this business.";
      case "23505":
        return "A question with this key already exists in this business.";
      case "23514":
        return "The database refused the value (check constraint).";
      default:
        return error.message || "The database refused the request.";
    }
  })();
  return { status: "error", message, code };
}

export function invalidInput(error: z.ZodError): FormState {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    fields[key] ??= issue.message;
  }
  return { status: "error", message: "Check the highlighted fields.", fields };
}
