import { SourceBadge } from "@/components/product/source-badge";

interface Layer {
  name: string;
  kind: string;
  note: string;
  file: string;
}

const LAYERS: Layer[] = [
  {
    name: "app.member_tenant_ids()",
    kind: "SQL function",
    note: "Returns the businesses the signed-in principal is a member of. Security definer with an empty search_path, so a caller cannot swap the tables it reads.",
    file: "supabase/migrations/20261208000100_tenancy.sql",
  },
  {
    name: "tenant_id in (select app.member_tenant_ids())",
    kind: "RLS",
    note: "The policy on every tenant table. Rows of other businesses are filtered out before a count or a write sees them.",
    file: "the RLS section of each capability migration",
  },
  {
    name: "SELECT-only grants",
    kind: "Table privileges",
    note: "The authenticated role may read tenant tables and nothing more. Inserts, updates and deletes fail with 42501 before any row is looked at; writes go through API functions.",
    file: "supabase/migrations/20261208000100_tenancy.sql",
  },
  {
    name: "app.can_write(tenant) in API functions",
    kind: "SQL function check",
    note: "Functions such as withdraw_slot check membership as their first statement and refuse with 42501.",
    file: "supabase/migrations/20261208000300_booking.sql",
  },
  {
    name: "lab_runner",
    kind: "Login role",
    note: "NOINHERIT, member of authenticated and nothing else, 3 second statement timeout. Each probe sets the persona's claims inside a transaction that is always rolled back. lab_personas() limits personas and businesses to your own sandbox.",
    file: "supabase/migrations/20261208001100_lab.sql",
  },
];

const TESTS = [
  "supabase/tests/database/01_coverage.sql",
  "supabase/tests/database/02_isolation.sql",
  "supabase/tests/database/10_lab.sql",
  "tests/integration/lab.test.ts",
  "supabase/functions/_shared/probes.ts",
  "supabase/functions/lab-probe/index.ts",
];

export function IsolationWhy() {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm">
      <SourceBadge source="explanation" className="self-start" />
      <p>
        Each visitor gets a private sandbox of three businesses. Separating visitors and separating businesses
        is the same rule, enforced by Postgres, so there is no second mechanism to get wrong. The workspace in
        the URL is navigation; the database decides what a session may see.
      </p>
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium text-muted-foreground">Enforced in</p>
        <ul className="flex flex-col gap-2.5">
          {LAYERS.map((l) => (
            <li key={l.name} className="flex flex-col gap-0.5">
              <span className="flex flex-wrap items-center gap-1.5">
                <code className="font-mono text-xs font-medium break-all">{l.name}</code>
                <span className="rounded-md border px-1 text-[0.6875rem] text-muted-foreground">{l.kind}</span>
              </span>
              <span className="text-muted-foreground">{l.note}</span>
              <code className="font-mono text-[0.6875rem] break-all text-muted-foreground">{l.file}</code>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium text-muted-foreground">Tested in</p>
        <ul className="flex flex-col gap-0.5">
          {TESTS.map((t) => (
            <li key={t}>
              <code className="font-mono text-xs break-all">{t}</code>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium text-muted-foreground">Residual risk</p>
        <p>
          A leaked <code className="font-mono text-xs">lab_runner</code> password would let its holder set any
          claims after becoming <code className="font-mono text-xs">authenticated</code>, which is
          impersonation of any user. The password exists only in Edge Function secrets, the role has a 3 second
          statement timeout, and lab-probe accepts only personas and businesses that lab_personas() returns
          for your own session.
        </p>
      </div>
    </div>
  );
}
