"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClockIcon, CheckIcon, CircleCheckIcon, DownloadIcon, XIcon } from "lucide-react";
import { toast } from "sonner";

import { tenantBrandStyle } from "@/components/shell/brand";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

import {
  confirmSelection,
  GalleryAccessError,
  requestDownload,
  selectPhoto,
  viewGallery,
} from "../../access";
import { formatAvailableUntil, timeLeft } from "../../format";
import type { GalleryPhoto, GalleryView } from "../../schema";
import { PhotoViewer } from "./photo-viewer";
import { GalleryUnavailable } from "./unavailable";

const LIMIT_TEXT = "Limit reached. Remove one to choose another";
/** The first rows load eagerly; the rest wait until they near the viewport. */
const EAGER_TILES = 10;
/** At most one URL refresh per this many ms when signed URLs have lapsed. */
const REFRESH_COOLDOWN_MS = 30_000;

type Notice = { tone: "limit" | "error"; text: string } | null;

function messageFor(error: unknown, limit: number): Notice {
  if (!(error instanceof GalleryAccessError)) {
    return { tone: "error", text: "Your choice could not be updated. Try again." };
  }
  switch (error.kind) {
    case "limit":
      return { tone: "limit", text: `Limit reached. Your package allows ${limit} photos. Remove one to choose another.` };
    case "locked":
      return { tone: "error", text: "This selection is confirmed and can no longer change." };
    case "rate_limited":
      return { tone: "error", text: "Too many changes at once. Wait a moment and try again." };
    case "refused":
      return { tone: "error", text: error.message };
    default:
      return { tone: "error", text: "Your choice could not be updated. Check your connection and try again." };
  }
}

/** Starts a browser download for a URL whose response is sent as an attachment. */
function startBrowserDownload(url: string) {
  const a = document.createElement("a");
  a.href = url;
  a.rel = "noopener";
  a.download = "";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function ClientGallery({
  token,
  initial,
  now,
  zipUrl,
}: {
  token: string;
  initial: GalleryView;
  /** Server time of the first render, so "days left" matches between server and browser. */
  now: number;
  zipUrl: string;
}) {
  const { gallery } = initial;
  const limit = gallery.photo_limit;

  const [photos, setPhotos] = useState<GalleryPhoto[]>(initial.photos);
  const [status, setStatus] = useState(gallery.status);
  const [confirmedAt, setConfirmedAt] = useState(gallery.confirmed_at);
  const [unavailable, setUnavailable] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(new Set());
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const tileRefs = useRef(new Map<string, HTMLButtonElement>());
  const bannerRef = useRef<HTMLDivElement>(null);
  const photosRef = useRef(photos);
  // Selection requests run one at a time, in click order, so the last reply is the latest count.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const inFlight = useRef(0);
  const lastServerCount = useRef<number | null>(null);
  const needsSync = useRef(false);
  const lastRefresh = useRef(0);
  const lastViewed = useRef<number | null>(null);

  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);

  const active = status === "active";
  const selectedCount = photos.filter((p) => p.selected).length;
  const atLimit = selectedCount >= limit;
  const left = timeLeft(gallery.expires_at, now);
  const until = formatAvailableUntil(gallery.expires_at, gallery.business.timezone);

  /** Replaces local state with the server's view. Keeps optimistic flags while requests are in flight. */
  const refreshView = useCallback(async () => {
    try {
      const view = await viewGallery(token);
      if (inFlight.current > 0) {
        const urls = new Map(view.photos.map((p) => [p.id, p.url]));
        setPhotos((current) => current.map((p) => ({ ...p, url: urls.get(p.id) ?? p.url })));
      } else {
        setPhotos(view.photos);
      }
      setStatus(view.gallery.status);
      setConfirmedAt(view.gallery.confirmed_at);
    } catch (error) {
      if (error instanceof GalleryAccessError && error.kind === "unavailable") setUnavailable(true);
    }
  }, [token]);

  function onImageError() {
    // Signed view URLs last a few minutes. Fetch fresh ones, at most once per cooldown.
    const t = Date.now();
    if (t - lastRefresh.current < REFRESH_COOLDOWN_MS) return;
    lastRefresh.current = t;
    void refreshView();
  }

  function toggle(photo: GalleryPhoto) {
    if (!active) return;
    const next = !photo.selected;
    const localCount = photosRef.current.filter((p) => p.selected).length;
    if (next && localCount >= limit) {
      setNotice({ tone: "limit", text: LIMIT_TEXT });
      return;
    }
    setNotice(null);
    const flip = (value: boolean) => (p: GalleryPhoto) => (p.id === photo.id ? { ...p, selected: value } : p);
    setPhotos((current) => current.map(flip(next)));
    photosRef.current = photosRef.current.map(flip(next));
    setPendingIds((s) => new Set(s).add(photo.id));
    inFlight.current += 1;

    queue.current = queue.current.then(async () => {
      try {
        const reply = await selectPhoto(token, photo.id, next);
        lastServerCount.current = reply.selected_count;
      } catch (error) {
        // The database refused: undo this change and show its verdict, not ours.
        setPhotos((current) => current.map(flip(!next)));
        photosRef.current = photosRef.current.map(flip(!next));
        setNotice(messageFor(error, limit));
        needsSync.current = true;
      } finally {
        inFlight.current -= 1;
        setPendingIds((s) => {
          const copy = new Set(s);
          copy.delete(photo.id);
          return copy;
        });
        if (inFlight.current === 0) {
          const local = photosRef.current.filter((p) => p.selected).length;
          if (needsSync.current || (lastServerCount.current !== null && lastServerCount.current !== local)) {
            needsSync.current = false;
            await refreshView();
          }
        }
      }
    });
  }

  async function download(photo: GalleryPhoto) {
    setDownloading(true);
    try {
      const reply = await requestDownload(token, photo.id);
      startBrowserDownload(reply.url);
      toast.success("Download started");
    } catch (error) {
      if (error instanceof GalleryAccessError && error.kind === "unavailable") {
        setUnavailable(true);
        return;
      }
      toast.error("The download could not start. Try again.");
    } finally {
      setDownloading(false);
    }
  }

  async function confirm() {
    setConfirming(true);
    setConfirmError(null);
    try {
      // Let every queued selection land first, so the database confirms what the screen shows.
      await queue.current;
      const reply = await confirmSelection(token);
      setStatus("confirmed");
      setConfirmedAt(reply.confirmed_at);
      setConfirmOpen(false);
      setReviewOpen(false);
      setNotice(null);
      await refreshView();
    } catch (error) {
      if (error instanceof GalleryAccessError && error.kind === "unavailable") {
        setUnavailable(true);
      } else if (error instanceof GalleryAccessError && error.kind === "locked") {
        setConfirmOpen(false);
        setReviewOpen(false);
        await refreshView();
      } else {
        setConfirmError(messageFor(error, limit)?.text ?? "Something went wrong.");
      }
    } finally {
      setConfirming(false);
    }
  }

  // After confirming, move focus to the banner: the controls that had it are gone.
  useEffect(() => {
    if (status === "confirmed" && confirmedAt) bannerRef.current?.focus();
  }, [status, confirmedAt]);

  if (unavailable) return <GalleryUnavailable />;

  const selected = photos.filter((p) => p.selected);
  const confirmedDate = confirmedAt
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "long",
        timeZone: gallery.business.timezone,
      }).format(new Date(confirmedAt))
    : null;

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header style={tenantBrandStyle(gallery.business.brand?.color ?? "")} className="bg-tenant text-tenant-foreground">
        <div className="mx-auto flex h-12 w-full max-w-screen-2xl items-center px-3 md:px-6">
          <p className="truncate text-sm font-semibold">{gallery.business.name}</p>
        </div>
      </header>

      <main id="main" className={cn("mx-auto flex w-full max-w-screen-2xl flex-1 flex-col gap-4 py-4 md:py-6", active && "pb-24")}>
        <div className="flex flex-col gap-3 px-3 sm:flex-row sm:items-end sm:justify-between md:px-6">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-xl font-semibold">
              {gallery.client_first_name ? `Hello ${gallery.client_first_name}` : gallery.title}
            </h1>
            <p className="text-sm text-muted-foreground">
              {gallery.title}
              {active ? ` · Choose up to ${limit} photos` : null}
            </p>
            <p className="flex flex-wrap items-center gap-x-1.5 text-sm" data-testid="expiry">
              <CalendarClockIcon aria-hidden className={cn("size-4", left.urgent ? "text-warning" : "text-muted-foreground")} />
              <span>Available until {until}</span>
              <span aria-hidden className="text-muted-foreground">·</span>
              <span className={left.urgent ? "font-medium text-warning" : "text-muted-foreground"}>{left.label}</span>
            </p>
          </div>
          <Button asChild variant="outline" className="h-11 self-start sm:self-auto">
            <a href={zipUrl} onClick={() => toast.success("Download started")}>
              <DownloadIcon aria-hidden />
              Download all (ZIP, {photos.length} photos)
            </a>
          </Button>
        </div>

        {status === "confirmed" ? (
          <div
            ref={bannerRef}
            tabIndex={-1}
            role="status"
            data-testid="confirmed-banner"
            className="mx-3 flex items-start gap-3 rounded-xl border bg-card p-4 outline-none focus-visible:ring-2 focus-visible:ring-ring md:mx-6"
          >
            <CircleCheckIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-success" />
            <div className="flex flex-col gap-0.5">
              <p className="font-medium">Selection confirmed</p>
              <p className="text-sm text-muted-foreground">
                You chose {selected.length} {selected.length === 1 ? "photo" : "photos"}
                {confirmedDate ? ` on ${confirmedDate}` : ""}. Your choice is locked. You can still view and
                download photos until {until}.
              </p>
            </div>
          </div>
        ) : null}

        <h2 className="sr-only">Photos</h2>
        <ul className="grid grid-cols-2 gap-1 min-[480px]:grid-cols-3 md:grid-cols-4 md:gap-2 md:px-6 xl:grid-cols-5">
          {photos.map((photo, i) => {
            const blocked = active && !photo.selected && atLimit;
            return (
              <li key={photo.id} className="relative aspect-[4/5] overflow-hidden bg-muted md:rounded-lg" data-testid="photo-tile" data-selected={photo.selected}>
                <button
                  type="button"
                  ref={(el) => {
                    if (el) tileRefs.current.set(photo.id, el);
                    else tileRefs.current.delete(photo.id);
                  }}
                  onClick={() => setViewerIndex(i)}
                  className="absolute inset-0 block size-full scroll-mt-16 scroll-mb-24 outline-none focus-visible:outline-solid focus-visible:outline-3 focus-visible:-outline-offset-3 focus-visible:outline-ring focus-visible:ring-[5px] focus-visible:ring-white focus-visible:ring-inset"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage; fixed aspect box, no optimizer */}
                  <img
                    src={photo.url ?? undefined}
                    alt=""
                    width={photo.width}
                    height={photo.height}
                    loading={i < EAGER_TILES ? "eager" : "lazy"}
                    decoding="async"
                    draggable={false}
                    onError={onImageError}
                    className="size-full object-cover"
                  />
                  <span className="sr-only">View photo {photo.position}</span>
                </button>
                {photo.selected ? (
                  <span aria-hidden className="pointer-events-none absolute inset-0 ring-4 ring-primary ring-inset md:rounded-lg" />
                ) : null}
                {active ? (
                  <button
                    type="button"
                    aria-pressed={photo.selected}
                    aria-disabled={blocked || undefined}
                    aria-busy={pendingIds.has(photo.id) || undefined}
                    onClick={() => toggle(photo)}
                    className="group absolute top-0 right-0 flex size-11 items-center justify-center scroll-mt-16 scroll-mb-24 outline-none"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-7 items-center justify-center rounded-full border-2 shadow-md transition-colors group-focus-visible:ring-3 group-focus-visible:ring-ring",
                        photo.selected
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-white bg-black/35 text-transparent",
                        blocked && "opacity-45",
                      )}
                    >
                      <CheckIcon className="size-4" strokeWidth={3} />
                    </span>
                    <span className="sr-only">Select photo {photo.position}</span>
                  </button>
                ) : photo.selected ? (
                  <span className="pointer-events-none absolute top-2 right-2 inline-flex items-center gap-1 rounded-md bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground">
                    <CheckIcon aria-hidden className="size-3" strokeWidth={3} /> Selected
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>

        <footer className="mt-auto flex flex-col gap-1 px-3 pt-6 text-xs text-muted-foreground md:px-6">
          <p>Shared privately by {gallery.business.name}. Only people with this link can see these photos.</p>
          <p>Demo gallery. Photos are CC0, with no real client in them.</p>
        </footer>
      </main>

      {active ? (
        <section
          aria-label="Your selection"
          className="fixed inset-x-0 bottom-0 z-30 border-t bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-backdrop-filter:bg-card/85"
        >
          <div className="mx-auto flex w-full max-w-screen-2xl items-center gap-3 px-3 py-2 md:px-6">
            <div className="min-w-0 flex-1" aria-live="polite">
              <p className="text-sm font-semibold tabular" data-testid="selection-count">
                {selectedCount} of {limit} selected
              </p>
              <p
                data-testid="selection-hint"
                className={cn("text-xs", notice?.tone === "error" ? "text-danger" : "text-muted-foreground")}
              >
                {notice?.text ?? (atLimit ? LIMIT_TEXT : "Use the circle on a photo to choose it")}
              </p>
            </div>
            <Button
              onClick={() => setReviewOpen(true)}
              disabled={selectedCount === 0}
              className="h-11 shrink-0 px-5"
            >
              Review
            </Button>
          </div>
        </section>
      ) : null}

      <PhotoViewer
        photos={photos}
        index={viewerIndex}
        onIndexChange={setViewerIndex}
        onClose={() => {
          lastViewed.current = viewerIndex;
          setViewerIndex(null);
        }}
        onCloseAutoFocus={(event) => {
          // Return focus to the tile of the photo last shown, not the one first opened.
          const photo = lastViewed.current === null ? undefined : photos[lastViewed.current];
          const tile = photo ? tileRefs.current.get(photo.id) : undefined;
          if (tile) {
            event.preventDefault();
            tile.focus();
          }
        }}
        canSelect={active}
        atLimit={atLimit}
        onToggle={toggle}
        onDownload={download}
        downloading={downloading}
        onImageError={onImageError}
      />

      <Sheet open={reviewOpen} onOpenChange={setReviewOpen}>
        <SheetContent
          side="bottom"
          className="max-h-[85dvh] gap-0 rounded-t-2xl md:mx-auto md:max-w-3xl"
        >
          <SheetHeader className="pr-12">
            <SheetTitle>Your selection</SheetTitle>
            <SheetDescription>
              {selectedCount} of {limit} photos chosen. Remove any you do not want, then confirm.
            </SheetDescription>
          </SheetHeader>
          <ul className="grid min-h-0 grid-cols-3 gap-1 overflow-y-auto px-4 min-[480px]:grid-cols-4 md:grid-cols-6 md:gap-2">
            {selected.map((photo) => (
              <li key={photo.id} className="relative aspect-[4/5] overflow-hidden rounded-md bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element -- signed URL thumbnail in a fixed aspect box */}
                <img
                  src={photo.url ?? undefined}
                  alt={`Photo ${photo.position}`}
                  width={photo.width}
                  height={photo.height}
                  loading="lazy"
                  decoding="async"
                  onError={onImageError}
                  className="size-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => toggle(photo)}
                  className="group absolute top-0 right-0 flex size-11 items-center justify-center outline-none"
                >
                  <span
                    aria-hidden
                    className="flex size-7 items-center justify-center rounded-full border-2 border-white bg-black/55 text-white shadow-md group-focus-visible:ring-3 group-focus-visible:ring-ring"
                  >
                    <XIcon className="size-4" />
                  </span>
                  <span className="sr-only">Remove photo {photo.position}</span>
                </button>
              </li>
            ))}
          </ul>
          <SheetFooter className="flex-row justify-end border-t">
            <Button variant="outline" className="h-11" onClick={() => setReviewOpen(false)}>
              Keep choosing
            </Button>
            <Button
              className="h-11"
              disabled={selectedCount === 0}
              onClick={() => {
                setConfirmError(null);
                setConfirmOpen(true);
              }}
            >
              Confirm selection
            </Button>
          </SheetFooter>

          <Dialog open={confirmOpen} onOpenChange={(open) => !confirming && setConfirmOpen(open)}>
            <DialogContent showCloseButton={false}>
              <DialogHeader>
                <DialogTitle>
                  Confirm {selectedCount} {selectedCount === 1 ? "photo" : "photos"}?
                </DialogTitle>
                <DialogDescription>You will not be able to change them.</DialogDescription>
              </DialogHeader>
              {confirmError ? (
                <p role="alert" className="text-sm text-danger">
                  {confirmError}
                </p>
              ) : null}
              <DialogFooter>
                <DialogClose asChild>
                  <Button variant="outline" className="h-11" disabled={confirming}>
                    Go back
                  </Button>
                </DialogClose>
                <Button className="h-11" onClick={confirm} disabled={confirming}>
                  {confirming ? "Confirming" : "Confirm"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </SheetContent>
      </Sheet>
    </div>
  );
}
