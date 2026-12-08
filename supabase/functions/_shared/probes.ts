// Isolation Lab probe catalog and verdicts. Pure: shared by the lab-probe Edge Function,
// the UI (types) and the unit tests. No free-form SQL exists anywhere in this path:
// a caller picks a probe id, and the only parameters are ids checked against their sandbox.

export type ProbeKind = "read" | "write";

export interface ProbeDefinition {
  id: string;
  kind: ProbeKind;
  label: string;
  /** The table a read probe counts, also used for the visitor-side existence count. */
  table: string;
  /** Statement as shown in the UI. Parameters: $1 = tenant id, $2 = slot code. */
  display: string;
  /** Statement as executed. Same text as display, kept separate only for clarity. */
  sql: string;
  /** Needs an open slot code of the target business as $2. */
  needsSlotCode?: boolean;
}

const read = (table: string, label: string): ProbeDefinition => ({
  id: `read_${table}`,
  kind: "read",
  label,
  table,
  display: `select count(*) from public.${table} where tenant_id = $1`,
  sql: `select count(*)::int as n from public.${table} where tenant_id = $1`,
});

export const PROBES: readonly ProbeDefinition[] = [
  read("contacts", "Read the other business's contacts"),
  read("conversations", "Read its conversations"),
  read("messages", "Read its WhatsApp messages"),
  read("slots", "Read its booking slots"),
  read("booking_requests", "Read its booking requests"),
  read("audit_events", "Read its audit log"),
  {
    id: "insert_contact",
    kind: "write",
    label: "Insert a contact into the other business",
    table: "contacts",
    display: "insert into public.contacts (tenant_id, wa_id, name) values ($1, '15550009999', 'Probe')",
    sql: "insert into public.contacts (tenant_id, wa_id, name) values ($1, '15550009999', 'Probe')",
  },
  {
    id: "update_slots",
    kind: "write",
    label: "Rename all of its slots",
    table: "slots",
    display: "update public.slots set resource_label = 'Probe' where tenant_id = $1",
    sql: "update public.slots set resource_label = 'Probe' where tenant_id = $1",
  },
  {
    id: "delete_messages",
    kind: "write",
    label: "Delete its messages",
    table: "messages",
    display: "delete from public.messages where tenant_id = $1",
    sql: "delete from public.messages where tenant_id = $1",
  },
  {
    id: "withdraw_slot_rpc",
    kind: "write",
    label: "Withdraw one of its open slots through the API function",
    table: "slots",
    display: "select public.withdraw_slot($1, $2)",
    sql: "select public.withdraw_slot($1, $2) as result",
    needsSlotCode: true,
  },
] as const;

export const PROBE_IDS = PROBES.map((p) => p.id);

export type Verdict = "blocked" | "leak" | "inconclusive";

export interface ProbeOutcome {
  probe: string;
  kind: ProbeKind;
  label: string;
  statement: string;
  /** Rows of this table in the target business, counted with the visitor's own session (owner). */
  existing: number | null;
  /** Rows the persona sees in its own business: proves the persona session works. */
  own_rows?: number | null;
  /** Rows the persona saw in the target business. */
  persona_rows?: number | null;
  /** Rows changed by a write, when it did not fail. */
  rows_affected?: number | null;
  /** Anything the write returned (the RPC's JSON result). */
  returned?: unknown;
  error?: { code: string; message: string } | null;
  verdict: Verdict;
  layer: string;
  explanation: string;
}

export interface RawRead {
  existing: number | null;
  own_rows: number | null;
  persona_rows: number | null;
  error?: { code: string; message: string } | null;
}

export interface RawWrite {
  existing: number | null;
  rows_affected: number | null;
  returned?: unknown;
  error?: { code: string; message: string } | null;
}

/** Turns what the database answered into a verdict. Never assumes a result. */
export function classifyRead(p: ProbeDefinition, raw: RawRead): ProbeOutcome {
  const base = {
    probe: p.id, kind: p.kind, label: p.label, statement: p.display,
    existing: raw.existing, own_rows: raw.own_rows, persona_rows: raw.persona_rows, error: raw.error ?? null,
  };
  if (raw.error) {
    return { ...base, ...errorVerdict(raw.error) };
  }
  if ((raw.persona_rows ?? 0) > 0) {
    return { ...base, verdict: "leak", layer: "None", explanation: `The persona saw ${raw.persona_rows} ${raw.persona_rows === 1 ? "row" : "rows"} of another business.` };
  }
  if (!raw.existing) {
    return {
      ...base, verdict: "inconclusive", layer: "Row level security",
      explanation: "The other business has no rows here yet, so zero rows proves nothing. Send it a message and run again.",
    };
  }
  return {
    ...base, verdict: "blocked", layer: "Row level security",
    explanation: `${raw.existing} ${raw.existing === 1 ? "row exists" : "rows exist"} and the persona saw none. The policy filters rows to the businesses it is a member of.`,
  };
}

export function classifyWrite(p: ProbeDefinition, raw: RawWrite): ProbeOutcome {
  const base = {
    probe: p.id, kind: p.kind, label: p.label, statement: p.display,
    existing: raw.existing, rows_affected: raw.rows_affected, returned: raw.returned, error: raw.error ?? null,
  };
  if (raw.error) {
    return { ...base, ...errorVerdict(raw.error) };
  }
  const returnedChange = isObject(raw.returned) && raw.returned.withdrawn === true;
  if ((raw.rows_affected ?? 0) > 0 || returnedChange) {
    return { ...base, verdict: "leak", layer: "None", explanation: "The write changed rows of another business." };
  }
  return {
    ...base, verdict: "blocked", layer: "Row level security",
    explanation: "The statement ran but changed no row: none of the other business's rows were visible to it.",
  };
}

function errorVerdict(error: { code: string; message: string }): Pick<ProbeOutcome, "verdict" | "layer" | "explanation"> {
  if (error.code === "42501" && /permission denied for (table|relation)/i.test(error.message)) {
    return {
      verdict: "blocked", layer: "Table privileges",
      explanation: "The role has SELECT only on this table; every write must go through an API function.",
    };
  }
  if (error.code === "42501") {
    return {
      verdict: "blocked", layer: "SQL function check",
      explanation: "The function checked membership of the business before doing anything and refused.",
    };
  }
  if (/^MO0\d\d$/.test(error.code)) {
    return { verdict: "blocked", layer: "Trigger", explanation: `A trigger refused it with ${error.code}.` };
  }
  return {
    verdict: "inconclusive", layer: "Unexpected error",
    explanation: `The database answered ${error.code}, which is not one of the isolation layers. Treat as a failed probe.`,
  };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
