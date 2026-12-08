import { ImageOffIcon } from "lucide-react";

/**
 * One page for unknown, replaced and expired links. The function answers all three
 * identically, so this page cannot name the studio either: nothing here depends on
 * whether the token ever existed.
 */
export function GalleryUnavailable() {
  return (
    <main
      id="main"
      data-testid="gallery-unavailable"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-3 px-5 py-10"
    >
      <span className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <ImageOffIcon aria-hidden className="size-5" />
      </span>
      <h1 className="text-xl font-semibold">This gallery is not available</h1>
      <p className="text-sm text-muted-foreground">
        The link may have expired or been replaced by a newer one. If you were expecting photos,
        contact the studio that sent you this link and ask for a new one.
      </p>
    </main>
  );
}

/** The gallery service could not be reached. Says nothing about the link itself. */
export function GalleryLoadError({ retryHref }: { retryHref: string }) {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-3 px-5 py-10"
    >
      <h1 className="text-xl font-semibold">We could not load your photos</h1>
      <p className="text-sm text-muted-foreground">
        Something went wrong on our side. Please try again in a moment.
      </p>
      <a
        href={retryHref}
        className="inline-flex h-11 items-center self-start rounded-lg border bg-card px-3 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        Try again
      </a>
    </main>
  );
}
