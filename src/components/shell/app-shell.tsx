"use client";

import {
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import {
  MenuIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  RotateCcwIcon,
} from "lucide-react";

import { ThemeToggle } from "@/components/theme/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

import { tenantBrandStyle } from "./brand";
import { CommandMenu } from "./command-menu";
import { buildNav, findActiveItem } from "./nav";
import { SidebarNav, type SidebarMode } from "./sidebar-nav";
import type { ShellData } from "./types";
import { WorkspaceSwitcher } from "./workspace-switcher";

const DESKTOP_QUERY = "(min-width: 1024px)";

function subscribeDesktop(onChange: () => void) {
  const media = window.matchMedia(DESKTOP_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

export interface AppShellProps {
  data: ShellData;
  /**
   * Called by the "Reset demo" button. The button is rendered only when this is
   * provided, so the shell never shows a control that does nothing.
   */
  onReset?: () => void | Promise<void>;
  children: ReactNode;
}

export function AppShell({ data, onReset, children }: AppShellProps) {
  const { current, workspaces } = data;
  const pathname = usePathname();
  const sections = buildNav(current);
  const active = findActiveItem(sections, pathname);
  const title = active?.label ?? current.name;

  const [mode, setMode] = useState<SidebarMode>("auto");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const isDesktop = useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  );
  const iconsOnly = mode === "collapsed" || (mode === "auto" && !isDesktop);

  return (
    <TooltipProvider delayDuration={300}>
      <div
        style={tenantBrandStyle(current.brandColor)}
        className="flex min-h-dvh"
      >
        <a
          href="#main"
          className="sr-only z-50 rounded-lg bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          Skip to content
        </a>

        <aside
          aria-label="Sidebar"
          className={cn(
            "sticky top-0 hidden h-dvh shrink-0 flex-col border-r bg-sidebar transition-[width] duration-180 md:flex",
            mode === "auto" && "w-14 lg:w-60",
            mode === "collapsed" && "w-14",
            mode === "expanded" && "w-60",
          )}
        >
          <div
            className={cn(
              "flex h-12 shrink-0 items-center gap-2 border-b px-4",
              iconsOnly && "justify-center px-0",
            )}
          >
            <ProductMark />
            <span
              className={cn("text-sm font-semibold", iconsOnly && "sr-only")}
            >
              ModularOS
            </span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
            <SidebarNav
              sections={sections}
              activeKey={active?.key}
              mode={mode}
              showTooltips={iconsOnly}
            />
          </div>
          <div
            className={cn("border-t p-2", iconsOnly && "flex justify-center")}
          >
            <Button
              variant="ghost"
              size={iconsOnly ? "icon" : "default"}
              onClick={() => setMode(iconsOnly ? "expanded" : "collapsed")}
              aria-label={iconsOnly ? "Expand sidebar" : "Collapse sidebar"}
              className={cn(
                !iconsOnly && "w-full justify-start text-muted-foreground",
              )}
            >
              {iconsOnly ? (
                <PanelLeftOpenIcon aria-hidden />
              ) : (
                <PanelLeftCloseIcon aria-hidden />
              )}
              {iconsOnly ? null : <span>Collapse</span>}
            </Button>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 border-b bg-background md:flex md:h-12 md:items-center md:gap-2 md:px-4">
            {/* Mobile: this row holds menu, switcher and actions; the title gets its own row. From md up the wrapper dissolves into one line. */}
            <div className="flex h-14 min-w-0 items-center gap-1 px-1 md:contents">
              <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-11 md:hidden"
                    aria-label="Open navigation"
                  >
                    <MenuIcon aria-hidden />
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="left"
                  className="w-72 gap-0 rounded-r-2xl p-0 md:hidden"
                >
                  <SheetHeader className="h-14 flex-row items-center gap-2 border-b px-4 py-0">
                    <ProductMark />
                    <SheetTitle className="text-sm font-semibold">
                      ModularOS
                    </SheetTitle>
                    <SheetDescription className="sr-only">
                      Main navigation
                    </SheetDescription>
                  </SheetHeader>
                  <div className="min-h-0 flex-1 overflow-y-auto px-2 py-3">
                    <SidebarNav
                      sections={sections}
                      activeKey={active?.key}
                      mode="expanded"
                      showTooltips={false}
                      touch
                      onNavigate={() => setDrawerOpen(false)}
                    />
                  </div>
                </SheetContent>
              </Sheet>
              <WorkspaceSwitcher current={current} workspaces={workspaces} />
              <span
                aria-hidden
                className="hidden h-4 w-px bg-border md:block"
              />
              <div className="ml-auto flex shrink-0 items-center gap-1 md:order-last md:gap-2">
                <CommandMenu
                  sections={sections}
                  current={current}
                  workspaces={workspaces}
                />
                <ThemeToggle />
                {onReset ? <ResetDemoButton onReset={onReset} /> : null}
              </div>
            </div>
            <h1 className="truncate px-4 pb-2 text-base font-semibold md:p-0 md:text-sm">
              {title}
            </h1>
          </header>

          <main
            id="main"
            tabIndex={-1}
            className="min-w-0 flex-1 px-4 py-5 outline-none md:px-6 md:py-6"
          >
            {children}
          </main>
        </div>
      </div>
    </TooltipProvider>
  );
}

function ResetDemoButton({ onReset }: { onReset: () => void | Promise<void> }) {
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={() => startTransition(async () => onReset())}
      aria-label="Reset demo"
      className="size-11 px-0 md:h-8 md:w-auto md:px-2.5"
    >
      <RotateCcwIcon
        aria-hidden
        className={cn(pending && "motion-safe:animate-spin")}
      />
      <span className="hidden md:inline">
        {pending ? "Resetting" : "Reset demo"}
      </span>
    </Button>
  );
}

export function ProductMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-foreground text-xs font-semibold text-background",
        className,
      )}
    >
      M
    </span>
  );
}
