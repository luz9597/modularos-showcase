import {
  CalendarClockIcon,
  ClipboardListIcon,
  FileCheck2Icon,
  ImagesIcon,
  LayoutDashboardIcon,
  type LucideIcon,
  MessagesSquareIcon,
  NetworkIcon,
  RecycleIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShieldHalfIcon,
  WaypointsIcon,
} from "lucide-react";

import type { ShellWorkspace } from "./types";

export interface NavItemDefinition {
  key: string;
  label: string;
  icon: LucideIcon;
  href: (workspaceSlug: string) => string;
  /** Shown only when the current workspace has this capability enabled. */
  requiresCapability?: string;
  /**
   * Set to true when the route exists. Planned but unbuilt features never appear
   * in navigation (DESIGN_SYSTEM.md, "no control is rendered unless it works").
   */
  built: boolean;
}

export interface NavSectionDefinition {
  key: string;
  label: string;
  items: NavItemDefinition[];
}

export const NAV_SECTIONS: NavSectionDefinition[] = [
  {
    key: "workspace",
    label: "Workspace",
    items: [
      {
        key: "overview",
        label: "Overview",
        icon: LayoutDashboardIcon,
        href: (s) => `/w/${s}`,
        built: true,
      },
      {
        key: "messages",
        label: "Messages",
        icon: MessagesSquareIcon,
        href: (s) => `/w/${s}/messages`,
        requiresCapability: "messaging",
        built: true,
      },
      {
        key: "bookings",
        label: "Bookings",
        icon: CalendarClockIcon,
        href: (s) => `/w/${s}/bookings`,
        built: false,
      },
      {
        key: "recruitment",
        label: "Recruitment",
        icon: ClipboardListIcon,
        href: (s) => `/w/${s}/recruitment`,
        requiresCapability: "recruitment",
        built: true,
      },
      {
        key: "gallery",
        label: "Gallery",
        icon: ImagesIcon,
        href: (s) => `/w/${s}/gallery`,
        requiresCapability: "gallery",
        built: true,
      },
      {
        key: "settings",
        label: "Settings",
        icon: SettingsIcon,
        href: (s) => `/w/${s}/settings`,
        built: true,
      },
    ],
  },
  {
    key: "lab",
    label: "Engineering Lab",
    items: [
      {
        key: "isolation",
        label: "Isolation",
        icon: ShieldHalfIcon,
        href: (s) => `/w/${s}/lab/isolation`,
        built: false,
      },
      {
        key: "ai-safety",
        label: "AI Safety",
        icon: ShieldCheckIcon,
        href: (s) => `/w/${s}/lab/ai-safety`,
        built: true,
      },
      {
        key: "integrity",
        label: "Integrity",
        icon: WaypointsIcon,
        href: (s) => `/w/${s}/lab/integrity`,
        built: true,
      },
      {
        key: "reuse",
        label: "Reuse",
        icon: RecycleIcon,
        href: (s) => `/w/${s}/lab/reuse`,
        built: false,
      },
      {
        key: "evidence",
        label: "Evidence",
        icon: FileCheck2Icon,
        href: (s) => `/w/${s}/lab/evidence`,
        built: false,
      },
      {
        key: "architecture",
        label: "Architecture",
        icon: NetworkIcon,
        href: (s) => `/w/${s}/lab/architecture`,
        built: false,
      },
    ],
  },
];

export interface NavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  href: string;
}

export interface NavSection {
  key: string;
  label: string;
  items: NavItem[];
}

/**
 * Resolves the navigation for one workspace. Capability-gated items are kept only
 * when the workspace has the capability; empty sections are dropped.
 */
export function buildNav(
  workspace: ShellWorkspace,
  sections: NavSectionDefinition[] = NAV_SECTIONS,
): NavSection[] {
  return sections
    .map((section) => ({
      key: section.key,
      label: section.label,
      items: section.items
        .filter((item) => item.built)
        .filter(
          (item) =>
            !item.requiresCapability ||
            workspace.capabilities.includes(item.requiresCapability),
        )
        .map((item) => ({
          key: item.key,
          label: item.label,
          icon: item.icon,
          href: item.href(workspace.slug),
        })),
    }))
    .filter((section) => section.items.length > 0);
}

/** Longest href that is the pathname or a parent of it. */
export function findActiveItem(
  sections: NavSection[],
  pathname: string,
): NavItem | undefined {
  let best: NavItem | undefined;
  for (const section of sections) {
    for (const item of section.items) {
      const matches =
        pathname === item.href || pathname.startsWith(`${item.href}/`);
      if (matches && (!best || item.href.length > best.href.length))
        best = item;
    }
  }
  return best;
}
