import type { Metadata } from "next";

import { ArchitectureExplorer } from "@/capabilities/lab/ui/architecture-explorer";

export const metadata: Metadata = { title: "Architecture Explorer" };

export default function ArchitecturePage() {
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        How the platform is cut into capabilities, how a request travels through it, and which layer enforces
        each guarantee. This page is explanation written from the code; the live checks are in the Isolation,
        AI Safety and Integrity labs.
      </p>
      <ArchitectureExplorer />
    </div>
  );
}
