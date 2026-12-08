import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { diffWords, sideOf, type DiffPart } from "../diff";

/**
 * One side of a word diff. Removed words are struck through on the older side,
 * added words underlined on the newer side; text stays in the foreground colour
 * and the hue only tints the background, so contrast holds in both themes.
 */
export function DiffText({ parts, className }: { parts: DiffPart[]; className?: string }) {
  return (
    <span className={cn("break-words whitespace-pre-wrap", className)}>
      {parts.map((part, i) =>
        part.kind === "same" ? (
          <span key={i}>{part.text}</span>
        ) : part.kind === "removed" ? (
          <del
            key={i}
            className="rounded-sm bg-[color-mix(in_oklch,var(--mo-danger)_16%,var(--card))] decoration-1 [text-decoration-color:var(--mo-danger)]"
          >
            <span className="sr-only">[removed: </span>
            {part.text}
            <span className="sr-only">]</span>
          </del>
        ) : (
          <ins
            key={i}
            className="rounded-sm bg-[color-mix(in_oklch,var(--mo-success)_18%,var(--card))] underline decoration-1 underline-offset-2 [text-decoration-color:var(--mo-success)]"
          >
            <span className="sr-only">[added: </span>
            {part.text}
            <span className="sr-only">]</span>
          </ins>
        ),
      )}
    </span>
  );
}

export interface DiffSideProps {
  heading: ReactNode;
  meta?: ReactNode;
  prompt: DiffPart[];
  guidance: DiffPart[] | null;
  footer?: ReactNode;
}

function Side({ heading, meta, prompt, guidance, footer }: DiffSideProps) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-col gap-0.5">
        {heading}
        {meta ? <span className="text-xs text-muted-foreground tabular">{meta}</span> : null}
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium text-muted-foreground">Prompt</p>
        <p className="text-sm">
          <DiffText parts={prompt} />
        </p>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium text-muted-foreground">Guidance</p>
        {guidance && guidance.length > 0 ? (
          <p className="text-sm">
            <DiffText parts={guidance} />
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">No guidance</p>
        )}
      </div>
      {footer}
    </div>
  );
}

export interface VersionText {
  prompt: string;
  guidance: string | null;
}

/** Side-by-side versions with changed words highlighted (DESIGN_SYSTEM.md, VersionDiff). */
export function VersionDiff({
  before,
  after,
  beforeSide,
  afterSide,
  className,
}: {
  before: VersionText;
  after: VersionText;
  beforeSide: Omit<DiffSideProps, "prompt" | "guidance">;
  afterSide: Omit<DiffSideProps, "prompt" | "guidance">;
  className?: string;
}) {
  const prompt = diffWords(before.prompt, after.prompt);
  const hasGuidance = before.guidance !== null || after.guidance !== null;
  const guidance = hasGuidance ? diffWords(before.guidance ?? "", after.guidance ?? "") : null;
  return (
    <div className={cn("grid gap-3 md:grid-cols-2", className)}>
      <Side
        {...beforeSide}
        prompt={sideOf(prompt, "before")}
        guidance={guidance ? sideOf(guidance, "before") : null}
      />
      <Side
        {...afterSide}
        prompt={sideOf(prompt, "after")}
        guidance={guidance ? sideOf(guidance, "after") : null}
      />
    </div>
  );
}

export function DiffLegend() {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span>
        <del className="rounded-sm bg-[color-mix(in_oklch,var(--mo-danger)_16%,var(--card))] px-0.5 text-foreground [text-decoration-color:var(--mo-danger)]">
          struck
        </del>{" "}
        removed in the newer version
      </span>
      <span>
        <ins className="rounded-sm bg-[color-mix(in_oklch,var(--mo-success)_18%,var(--card))] px-0.5 text-foreground underline underline-offset-2 [text-decoration-color:var(--mo-success)]">
          underlined
        </ins>{" "}
        added in the newer version
      </span>
    </p>
  );
}
