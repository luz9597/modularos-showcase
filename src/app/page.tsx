import { ProductMark } from "@/components/shell/app-shell";
import { ThemeToggle } from "@/components/theme/theme-toggle";

import { startDemo } from "./actions";
import { StartDemoButton } from "./start-demo-button";

const CHECKS = [
  {
    title: "Tenant isolation",
    body: "Every business is a tenant. Row level security and composite keys keep rows apart, and the lab shows which layer refused each probe.",
  },
  {
    title: "Booking safety",
    body: "Once a customer rejects a slot, the system never offers it again. The model only picks from filtered candidates and Postgres re-checks every offer.",
  },
  {
    title: "Historical integrity",
    body: "Published question versions are immutable, so past interviews keep the exact wording they used.",
  },
  {
    title: "Reuse by configuration",
    body: "The three businesses share one codebase. Their differences live in capability config, not in code that checks names.",
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex h-14 items-center gap-2 border-b px-4 md:h-12 md:px-6">
        <ProductMark />
        <span className="text-sm font-semibold">ModularOS</span>
        <span className="ml-auto">
          <ThemeToggle />
        </span>
      </header>

      <main
        id="main"
        className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-4 py-10 md:px-6 md:py-16"
      >
        <section className="flex flex-col gap-4">
          <p className="text-label text-muted-foreground">
            Independent engineering showcase
          </p>
          <h1 className="text-2xl font-semibold tracking-tight">
            One platform, three synthetic businesses, guarantees you can check
            yourself.
          </h1>
          <p className="max-w-prose text-base text-muted-foreground">
            Start a private demo session without an account. You get your own
            sandbox copy of the businesses, a WhatsApp simulator and an
            Engineering Lab that runs the checks live and says where every
            result came from.
          </p>
          <form action={startDemo} className="pt-2">
            <StartDemoButton />
          </form>
        </section>

        <section
          aria-labelledby="checks-heading"
          className="flex flex-col gap-3"
        >
          <h2 id="checks-heading" className="text-sm font-semibold">
            What you can verify
          </h2>
          <ul className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2">
            {CHECKS.map((check) => (
              <li
                key={check.title}
                className="flex flex-col gap-1 bg-card px-4 py-3"
              >
                <span className="text-sm font-medium">{check.title}</span>
                <span className="text-sm text-muted-foreground">
                  {check.body}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            All businesses, people and messages in the demo are synthetic. No
            real WhatsApp numbers or customers.
          </p>
        </section>
      </main>
    </div>
  );
}
