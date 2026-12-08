"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/navigation";
import { MonitorIcon, MoonIcon, SearchIcon, SunIcon } from "lucide-react";

import { useTheme } from "@/components/theme/use-theme";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";

import type { NavSection } from "./nav";
import type { ShellWorkspace } from "./types";
import { WorkspaceAvatar } from "./workspace-avatar";

const noopSubscribe = () => () => {};
const isApplePlatform = () => /Mac|iPhone|iPad/.test(navigator.platform);

/**
 * Cmd/Ctrl K command menu for moving between pages and workspaces.
 * Renders its own header trigger. Focus goes back to wherever it was when the menu opened.
 */
export function CommandMenu({
  sections,
  current,
  workspaces,
}: {
  sections: NavSection[];
  current: ShellWorkspace;
  workspaces: ShellWorkspace[];
}) {
  const router = useRouter();
  const { setPreference } = useTheme();
  const [open, setOpen] = useState(false);
  const returnFocus = useRef<HTMLElement | null>(null);

  const onOpenChange = useCallback((next: boolean) => {
    if (next) {
      returnFocus.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
    } else {
      const target = returnFocus.current;
      requestAnimationFrame(() => {
        if (target?.isConnected) target.focus();
      });
    }
    setOpen(next);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  function run(action: () => void) {
    onOpenChange(false);
    action();
  }

  return (
    <>
      <CommandMenuTrigger onOpen={() => onOpenChange(true)} />
      <CommandDialog
        open={open}
        onOpenChange={onOpenChange}
        title="Command menu"
        description="Jump to a page or another workspace"
        className="sm:max-w-lg"
      >
        <Command>
          <CommandInput placeholder="Jump to a page or workspace" />
          <CommandList>
            <CommandEmpty>No matches.</CommandEmpty>
            {sections.map((section) => (
              <CommandGroup key={section.key} heading={section.label}>
                {section.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <CommandItem
                      key={item.key}
                      value={`${section.label} ${item.label}`}
                      onSelect={() => run(() => router.push(item.href))}
                      className="min-h-11 md:min-h-0"
                    >
                      <Icon aria-hidden />
                      {item.label}
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
            <CommandSeparator />
            <CommandGroup heading="Switch workspace">
              {workspaces
                .filter((workspace) => workspace.id !== current.id)
                .map((workspace) => (
                  <CommandItem
                    key={workspace.id}
                    value={`workspace ${workspace.name} ${workspace.industry}`}
                    onSelect={() =>
                      run(() => router.push(`/w/${workspace.slug}`))
                    }
                    className="min-h-11 md:min-h-0"
                  >
                    <WorkspaceAvatar workspace={workspace} className="size-5" />
                    {workspace.name}
                    <span className="text-xs text-muted-foreground">
                      {workspace.industry}
                    </span>
                  </CommandItem>
                ))}
            </CommandGroup>
            <CommandSeparator />
            <CommandGroup heading="Theme">
              <CommandItem
                value="theme light"
                onSelect={() => run(() => setPreference("light"))}
                className="min-h-11 md:min-h-0"
              >
                <SunIcon aria-hidden />
                Light theme
              </CommandItem>
              <CommandItem
                value="theme dark"
                onSelect={() => run(() => setPreference("dark"))}
                className="min-h-11 md:min-h-0"
              >
                <MoonIcon aria-hidden />
                Dark theme
              </CommandItem>
              <CommandItem
                value="theme system"
                onSelect={() => run(() => setPreference("system"))}
                className="min-h-11 md:min-h-0"
              >
                <MonitorIcon aria-hidden />
                System theme
              </CommandItem>
            </CommandGroup>
          </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}

function CommandMenuTrigger({ onOpen }: { onOpen: () => void }) {
  const apple = useSyncExternalStore(
    noopSubscribe,
    isApplePlatform,
    () => false,
  );
  const shortcut = apple ? "⌘K" : "Ctrl K";

  return (
    <>
      <Button
        variant="outline"
        onClick={onOpen}
        aria-keyshortcuts={apple ? "Meta+K" : "Control+K"}
        className="hidden h-8 w-44 justify-start gap-2 px-2 font-normal text-muted-foreground md:inline-flex lg:w-56 xl:w-64"
      >
        <SearchIcon aria-hidden />
        <span className="flex-1 text-left">Jump to</span>
        <kbd className="rounded-sm border bg-muted px-1.5 font-mono text-[0.6875rem] text-muted-foreground">
          {shortcut}
        </kbd>
      </Button>
      <Button
        variant="ghost"
        size="icon"
        onClick={onOpen}
        aria-label="Open command menu"
        className="size-11 md:hidden"
      >
        <SearchIcon aria-hidden />
      </Button>
    </>
  );
}
