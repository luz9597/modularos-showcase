import Link from "next/link";
import { ClipboardListIcon } from "lucide-react";

import type { ShellWorkspace } from "@/components/shell/types";
import { EmptyState } from "@/components/product/empty-state";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { RECRUITMENT_CAPABILITY } from "../schema";

export function hasRecruitment(workspace: ShellWorkspace): boolean {
  return workspace.capabilities.includes(RECRUITMENT_CAPABILITY);
}

/**
 * Shown when the current workspace does not have the recruitment capability. The
 * suggested workspace comes from the visitor's own workspace list (capability data),
 * never from a business name.
 */
export function NoRecruitment({
  workspace,
  suggestion,
  path,
}: {
  workspace: ShellWorkspace;
  suggestion?: ShellWorkspace;
  /** Path below /w/[slug], for example "/recruitment". */
  path: string;
}) {
  return (
    <EmptyState
      icon={ClipboardListIcon}
      title={`Recruitment is not enabled for ${workspace.name}`}
      description={
        suggestion
          ? `Capabilities are configured per business. ${suggestion.name} has this one.`
          : "Capabilities are configured per business, and none of your workspaces has this one."
      }
      action={
        suggestion ? (
          <Link
            href={`/w/${suggestion.slug}${path}`}
            className={cn(buttonVariants({ variant: "outline" }), "h-11 md:h-8")}
          >
            Open {suggestion.name}
          </Link>
        ) : undefined
      }
    />
  );
}
