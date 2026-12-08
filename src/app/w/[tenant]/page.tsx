import type { Metadata } from "next";
import { LayoutDashboardIcon } from "lucide-react";

import { EmptyState } from "@/components/product/empty-state";

export const metadata: Metadata = { title: "Overview" };

export default function WorkspaceOverviewPage() {
  return (
    <div className="flex max-w-5xl flex-col gap-4">
      <EmptyState
        icon={LayoutDashboardIcon}
        title="No sandbox data yet"
        description="The overview fills in from your sandbox once tenancy queries are connected."
      />
    </div>
  );
}
