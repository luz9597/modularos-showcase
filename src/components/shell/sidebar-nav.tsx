"use client";

import Link from "next/link";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import type { NavItem, NavSection } from "./nav";

export type SidebarMode =
  /** Labels on desktop, icons on tablet (CSS decides, no flash). */
  "auto" | "expanded" | "collapsed";

export function SidebarNav({
  sections,
  activeKey,
  mode,
  showTooltips,
  touch = false,
  onNavigate,
}: {
  sections: NavSection[];
  activeKey: string | undefined;
  mode: SidebarMode;
  /** Tooltips carry the label when only icons are visible. */
  showTooltips: boolean;
  /** 44px rows for the mobile drawer. */
  touch?: boolean;
  onNavigate?: () => void;
}) {
  const labelClass = cn(
    "truncate",
    mode === "collapsed" && "sr-only",
    mode === "auto" && "sr-only lg:not-sr-only",
  );
  const headingClass = cn(
    "px-2 pb-1 text-xs font-medium text-muted-foreground",
    mode === "collapsed" && "sr-only",
    mode === "auto" && "sr-only lg:not-sr-only",
  );

  return (
    <nav aria-label="Main" className="flex flex-col gap-4">
      {sections.map((section) => (
        <div
          key={section.key}
          role="group"
          aria-labelledby={`nav-${section.key}`}
        >
          <div id={`nav-${section.key}`} className={headingClass}>
            {section.label}
          </div>
          <ul className="flex flex-col gap-0.5">
            {section.items.map((item) => (
              <li key={item.key}>
                <NavLink
                  item={item}
                  active={item.key === activeKey}
                  labelClass={labelClass}
                  mode={mode}
                  showTooltip={showTooltips}
                  touch={touch}
                  onNavigate={onNavigate}
                />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function NavLink({
  item,
  active,
  labelClass,
  mode,
  showTooltip,
  touch,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  labelClass: string;
  mode: SidebarMode;
  showTooltip: boolean;
  touch: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;
  const link = (
    <Link
      href={item.href}
      onClick={onNavigate}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-lg px-2 text-sm outline-none transition-colors",
        "focus-visible:ring-2 focus-visible:ring-ring",
        touch ? "h-11" : "h-8",
        mode === "collapsed" && "justify-center px-0",
        mode === "auto" && "justify-center px-0 lg:justify-start lg:px-2",
        active
          ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span className={labelClass}>{item.label}</span>
    </Link>
  );

  if (!showTooltip) return link;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{link}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={8}>
        {item.label}
      </TooltipContent>
    </Tooltip>
  );
}
