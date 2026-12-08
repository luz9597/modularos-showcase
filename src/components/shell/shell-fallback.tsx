import { Skeleton } from "@/components/ui/skeleton";

/** Static placeholder for the workspace shell while its data streams in. Mirrors the shell geometry so nothing shifts. */
export function ShellFallback() {
  return (
    <div className="flex min-h-dvh" aria-busy="true">
      <div className="sticky top-0 hidden h-dvh w-14 shrink-0 flex-col border-r bg-sidebar md:flex lg:w-60">
        <div className="flex h-12 items-center gap-2 border-b px-4">
          <Skeleton className="size-6 rounded-md" />
        </div>
        <div className="flex flex-col gap-2 p-3">
          <Skeleton className="h-6" />
          <Skeleton className="h-6" />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-14 items-center gap-3 border-b px-3 md:h-12 md:px-4">
          <Skeleton className="h-6 w-40" />
        </div>
        <p className="sr-only" role="status">
          Loading workspace
        </p>
      </div>
    </div>
  );
}
