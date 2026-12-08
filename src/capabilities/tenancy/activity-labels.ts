// Human labels for audit_events actions. Unknown actions are shown as the raw action.

const ACTIONS: Record<string, string> = {
  "tenant.seeded": "Business created from the seed definition",
  "tenant.onboarded": "Business added from a definition",
  "question.created": "Interview question created",
  "question.version_published": "Question version published",
  "interview.started": "Interview started",
  "interview.completed": "Interview completed",
  "gallery.link_issued": "Client gallery link issued",
  "gallery.selection_confirmed": "Client confirmed their photo selection",
};

export function actionLabel(action: string): string | undefined {
  return ACTIONS[action];
}

/** A short detail from the event data for the actions that carry one. */
export function actionDetail(action: string, data: Record<string, unknown>): string | undefined {
  switch (action) {
    case "question.created":
      return typeof data.key === "string" ? `key ${data.key}` : undefined;
    case "question.version_published":
      return typeof data.version === "number" ? `version ${data.version}` : undefined;
    case "interview.started":
      return typeof data.questions === "number" ? `${data.questions} questions bound` : undefined;
    case "gallery.selection_confirmed":
      return typeof data.photos === "number" ? `${data.photos} photos` : undefined;
    case "tenant.onboarded":
      return Array.isArray(data.capabilities) ? `capabilities ${data.capabilities.join(", ")}` : undefined;
    default:
      return data.synthetic === true ? "synthetic" : undefined;
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** "You" for the visitor's own actions; other actors as recorded. */
export function actorLabel(actor: string, userId: string | null): string {
  if (userId && actor === userId) return "You";
  if (UUID.test(actor)) return "Another member";
  return actor.charAt(0).toUpperCase() + actor.slice(1);
}
