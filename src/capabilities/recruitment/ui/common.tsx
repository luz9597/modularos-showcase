import type { ReactNode } from "react";
import Link from "next/link";
import { CircleDotIcon, LockIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import type { InterviewStatus as Status } from "../schema";
import { STATUS_LABEL } from "./format";

/** Section links inside the Recruitment module. */
export function RecruitmentTabs({
  slug,
  active,
}: {
  slug: string;
  active: "questions" | "interviews";
}) {
  const tabs = [
    { key: "questions", label: "Question library", href: `/w/${slug}/recruitment` },
    { key: "interviews", label: "Interviews", href: `/w/${slug}/recruitment/interviews` },
  ] as const;
  return (
    <nav aria-label="Recruitment sections" className="border-b">
      <ul className="-mb-px flex gap-1">
        {tabs.map((tab) => (
          <li key={tab.key}>
            <Link
              href={tab.href}
              aria-current={tab.key === active ? "page" : undefined}
              className={cn(
                "inline-flex min-h-11 items-center border-b-2 px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9",
                tab.key === active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Interview status in words; the icon carries the hue. */
export function InterviewStatusBadge({ status, className }: { status: Status; className?: string }) {
  const Icon = status === "completed" ? LockIcon : CircleDotIcon;
  return (
    <span
      data-status={status}
      className={cn("inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap", className)}
    >
      <Icon
        aria-hidden
        className={cn("size-3.5 shrink-0", status === "completed" ? "text-blocked" : "text-primary")}
      />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function VersionBadge({ version, className }: { version: number; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-5 items-center rounded-md border bg-muted px-1.5 font-mono text-[0.6875rem] font-medium whitespace-nowrap tabular",
        className,
      )}
    >
      v{version}
    </span>
  );
}

export function SyntheticNote({ children }: { children?: ReactNode }) {
  return (
    <p className="text-xs text-muted-foreground">
      Synthetic data · times in UTC{children}
    </p>
  );
}
