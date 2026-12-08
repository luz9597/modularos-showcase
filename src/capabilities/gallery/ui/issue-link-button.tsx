"use client";

import { useRef, useState, useTransition } from "react";
import { CopyIcon, ExternalLinkIcon, LinkIcon } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

import { issueGalleryLink } from "../server/actions";

/**
 * Issues a new client link and shows it once. The raw token lives only in this
 * component's state; closing the dialog forgets it. The dialog has no trigger of its own
 * (it opens when the server answers), so focus is handed back to the button on close.
 */
export function IssueLinkButton({
  galleryId,
  galleryTitle,
  expired,
}: {
  galleryId: string;
  galleryTitle: string;
  expired: boolean;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const button = useRef<HTMLButtonElement>(null);

  function issue() {
    setError(null);
    startTransition(async () => {
      const result = await issueGalleryLink(galleryId);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setUrl(`${window.location.origin}/g/${result.token}`);
    });
  }

  async function copy() {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Could not copy. Select the link and copy it manually.");
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <Button
        ref={button}
        variant="outline"
        onClick={issue}
        disabled={pending}
        className="h-11 self-start md:h-8"
        aria-label={`Issue client link for ${galleryTitle}`}
      >
        <LinkIcon aria-hidden />
        {pending ? "Issuing link" : "Issue client link"}
      </Button>
      {error ? (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      ) : null}

      <Dialog open={url !== null} onOpenChange={(open) => !open && setUrl(null)}>
        <DialogContent
          className="sm:max-w-lg"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            button.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Client link for {galleryTitle}</DialogTitle>
            <DialogDescription>
              Shown once. The database stores only a SHA-256 hash of this token, so the link
              cannot be displayed again. Issuing another link stops this one from working.
            </DialogDescription>
          </DialogHeader>
          <label htmlFor={`link-${galleryId}`} className="sr-only">
            Client link
          </label>
          <input
            id={`link-${galleryId}`}
            data-testid="issued-link"
            readOnly
            value={url ?? ""}
            onFocus={(e) => e.currentTarget.select()}
            className="h-11 w-full min-w-0 rounded-lg border border-input bg-muted px-2.5 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring md:h-9"
          />
          {expired ? (
            <p className="text-xs text-muted-foreground">
              This gallery has expired, so the link opens the same &ldquo;not available&rdquo;
              page as an unknown link.
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={copy} className="h-11 md:h-8">
              <CopyIcon aria-hidden />
              Copy link
            </Button>
            <Button asChild className="h-11 md:h-8">
              <a href={url ?? undefined} target="_blank" rel="noopener noreferrer">
                <ExternalLinkIcon aria-hidden />
                Open gallery
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
