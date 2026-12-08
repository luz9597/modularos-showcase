import { cn } from "@/lib/utils";

import { initials, tenantBrandStyle } from "./brand";
import type { ShellWorkspace } from "./types";

/** Tenant brand colour appears here, in the gallery header and in outbound chat bubbles only. */
export function WorkspaceAvatar({
  workspace,
  className,
}: {
  workspace: Pick<ShellWorkspace, "name" | "brandColor">;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      style={tenantBrandStyle(workspace.brandColor)}
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-tenant text-[0.6875rem] font-semibold text-tenant-foreground",
        className,
      )}
    >
      {initials(workspace.name)}
    </span>
  );
}
