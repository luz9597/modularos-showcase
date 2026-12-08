// Temporary fixture until tenancy queries land. Replaced in step 1e.
// Generic names on purpose: application code never names a seed business.

import type { ShellWorkspace } from "@/components/shell/types";

export const shellWorkspacesFixture: ShellWorkspace[] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    slug: "workspace-one",
    name: "Workspace One",
    industry: "Property management",
    brandColor: "#2f6f62",
    capabilities: ["messaging", "booking"],
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    slug: "workspace-two",
    name: "Workspace Two",
    industry: "Photography",
    brandColor: "#9a4b2c",
    capabilities: ["messaging", "booking", "gallery"],
  },
  {
    id: "00000000-0000-4000-8000-000000000003",
    slug: "workspace-three",
    name: "Workspace Three",
    industry: "Recruitment",
    brandColor: "#3c4f9a",
    capabilities: ["messaging", "booking", "recruitment"],
  },
];
