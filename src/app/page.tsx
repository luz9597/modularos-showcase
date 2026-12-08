import { ProductMark } from "@/components/shell/app-shell";
import { ThemeToggle } from "@/components/theme/theme-toggle";

import { StartDemoForm } from "./start-demo-button";

const AVAILABLE = [
  {
    title: "Operations overview",
    body: "Each business opens on its own overview, with its latest audit events read through row level security.",
  },
  {
    title: "Routing simulator",
    body: "Send a WhatsApp-shaped message to any of three business numbers, or to one that is not registered, and see how it was routed, deduplicated or refused.",
  },
  {
    title: "AI Safety Lab",
    body: "Eight scenarios try to make the booking assistant offer a slot it must not offer. Each run shows the model output, every database check and what the customer receives.",
  },
  {
    title: "Versioned recruitment",
    body: "Editing an interview question publishes a new version. Completed interviews keep the wording they were asked with, and the Integrity Lab tries to rewrite that history.",
  },
  {
    title: "Client photo gallery",
    body: "Issue a private link, choose photos as the client and see the selection and downloads arrive on the business side. Links expire and can be replaced.",
  },
  {
    title: "Isolation Lab",
    body: "Live probes act as staff of one business against another business's data, inside a transaction that is always rolled back, and name the layer that refused.",
  },
  {
    title: "Onboarding by configuration",
    body: "Add a business from a form. It is created by the same database function that created the three seeded businesses, with no code change.",
  },
  {
    title: "Evidence and architecture",
    body: "The last recorded test run with the commit it ran on, and a map of every route, Edge Function and database function, kept in step with the code by a test.",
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
            One platform shared by three synthetic businesses.
          </h1>
          <p className="max-w-prose text-base text-muted-foreground">
            Start a demo to get a private sandbox: your own copy of the
            businesses, visible only to your session. No account needed. The
            sandbox is deleted after 24 hours.
          </p>
          <StartDemoForm />
        </section>

        <section aria-labelledby="available-heading" className="flex flex-col gap-3">
          <h2 id="available-heading" className="text-sm font-semibold">
            What you can try today
          </h2>
          <ul className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2">
            {AVAILABLE.map((item) => (
              <li key={item.title} className="flex flex-col gap-1 bg-card px-4 py-3">
                <span className="text-sm font-medium">{item.title}</span>
                <span className="text-sm text-muted-foreground">{item.body}</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground">
            All businesses, people and messages are synthetic. No real WhatsApp
            number is connected; outbound messages go to a simulated provider.
          </p>
        </section>
      </main>
    </div>
  );
}
