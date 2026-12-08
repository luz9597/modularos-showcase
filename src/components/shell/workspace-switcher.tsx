"use client";

import Link from "next/link";
import { CheckIcon, ChevronsUpDownIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import type { ShellWorkspace } from "./types";
import { WorkspaceAvatar } from "./workspace-avatar";

export function WorkspaceSwitcher({
  current,
  workspaces,
}: {
  current: ShellWorkspace;
  workspaces: ShellWorkspace[];
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-11 max-w-[14rem] min-w-0 shrink gap-2 px-2 md:h-8 lg:max-w-[18rem] xl:max-w-[28rem]"
        >
          <WorkspaceAvatar workspace={current} />
          <span className="truncate font-medium">{current.name}</span>
          <span className="hidden truncate text-xs font-normal text-muted-foreground xl:inline">
            {current.industry}
          </span>
          <span className="sr-only">, switch workspace</span>
          <ChevronsUpDownIcon aria-hidden className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Synthetic workspaces
        </DropdownMenuLabel>
        {workspaces.map((workspace) => {
          const isCurrent = workspace.id === current.id;
          return (
            <DropdownMenuItem
              key={workspace.id}
              asChild
              className="min-h-11 md:min-h-0"
            >
              <Link
                href={`/w/${workspace.slug}`}
                aria-current={isCurrent ? "page" : undefined}
              >
                <WorkspaceAvatar workspace={workspace} />
                <span className="flex min-w-0 flex-col">
                  <span className="truncate">{workspace.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {workspace.industry}
                  </span>
                </span>
                {isCurrent ? (
                  <CheckIcon aria-hidden className="ml-auto" />
                ) : null}
              </Link>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
