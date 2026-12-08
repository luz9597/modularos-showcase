"use client";

import { useRef } from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import {
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  LoaderCircleIcon,
  XIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

import type { GalleryPhoto } from "../../schema";

const SWIPE_PX = 50;

const control =
  "inline-flex h-11 min-w-11 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium text-white outline-none transition-colors hover:bg-white/15 focus-visible:ring-3 focus-visible:ring-white/70 aria-disabled:opacity-60 disabled:opacity-60";

/**
 * Full-screen photo viewer. Radix Dialog traps focus and closes on Escape; the caller
 * decides where focus goes on close (the tile of the photo last shown).
 */
export function PhotoViewer({
  photos,
  index,
  onIndexChange,
  onClose,
  onCloseAutoFocus,
  canSelect,
  atLimit,
  onToggle,
  onDownload,
  downloading,
  onImageError,
}: {
  photos: GalleryPhoto[];
  index: number | null;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  canSelect: boolean;
  atLimit: boolean;
  onToggle: (photo: GalleryPhoto) => void;
  onDownload: (photo: GalleryPhoto) => void;
  downloading: boolean;
  onImageError: () => void;
}) {
  const start = useRef<{ x: number; y: number } | null>(null);
  const photo = index === null ? null : photos[index];
  const total = photos.length;

  function go(delta: number) {
    if (index === null || total === 0) return;
    onIndexChange((index + delta + total) % total);
  }

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      go(1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(-1);
    }
  }

  function onPointerDown(event: React.PointerEvent) {
    start.current = { x: event.clientX, y: event.clientY };
  }

  function onPointerUp(event: React.PointerEvent) {
    const from = start.current;
    start.current = null;
    if (!from) return;
    const dx = event.clientX - from.x;
    const dy = event.clientY - from.y;
    if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
  }

  const blocked = Boolean(photo && !photo.selected && atLimit);

  return (
    <DialogPrimitive.Root open={photo !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/95 data-open:animate-in data-open:fade-in-0" />
        <DialogPrimitive.Content
          data-testid="photo-viewer"
          onKeyDown={onKeyDown}
          onCloseAutoFocus={onCloseAutoFocus}
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col text-white outline-none data-open:animate-in data-open:fade-in-0"
        >
          {photo ? (
            <>
              <div className="flex shrink-0 items-center gap-1 px-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 sm:px-4">
                <DialogPrimitive.Title className="mr-auto truncate pl-1 text-sm font-medium tabular">
                  Photo {index! + 1} of {total}
                </DialogPrimitive.Title>
                {canSelect ? (
                  <button
                    type="button"
                    aria-pressed={photo.selected}
                    aria-disabled={blocked || undefined}
                    onClick={() => onToggle(photo)}
                    className={cn(control, photo.selected && "bg-white/15")}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "flex size-5 items-center justify-center rounded-full border-2",
                        photo.selected ? "border-white bg-white text-black" : "border-white/80",
                      )}
                    >
                      {photo.selected ? <CheckIcon className="size-3.5" strokeWidth={3} /> : null}
                    </span>
                    <span>{photo.selected ? "Selected" : blocked ? "Limit reached" : "Select"}</span>
                  </button>
                ) : photo.selected ? (
                  <span className="inline-flex h-11 items-center gap-1.5 px-2 text-sm">
                    <CheckIcon aria-hidden className="size-4" /> In your selection
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => onDownload(photo)}
                  disabled={downloading}
                  className={control}
                >
                  {downloading ? (
                    <LoaderCircleIcon aria-hidden className="size-4 motion-safe:animate-spin" />
                  ) : (
                    <DownloadIcon aria-hidden className="size-4" />
                  )}
                  <span className="max-sm:sr-only">Download</span>
                </button>
                <DialogPrimitive.Close className={control}>
                  <XIcon aria-hidden className="size-5" />
                  <span className="sr-only">Close</span>
                </DialogPrimitive.Close>
              </div>

              <div
                className="relative flex min-h-0 flex-1 touch-pan-y items-center justify-center px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] select-none sm:px-16"
                onPointerDown={onPointerDown}
                onPointerUp={onPointerUp}
                onPointerCancel={() => (start.current = null)}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL from private storage; explicit size, no optimizer */}
                <img
                  key={photo.id}
                  src={photo.url ?? undefined}
                  alt={photo.alt || `Photo ${photo.position}`}
                  width={photo.width}
                  height={photo.height}
                  draggable={false}
                  onError={onImageError}
                  className="max-h-full w-auto max-w-full object-contain sm:rounded-2xl"
                  style={{ aspectRatio: `${photo.width} / ${photo.height}` }}
                />
                <button
                  type="button"
                  onClick={() => go(-1)}
                  className={cn(control, "absolute top-1/2 left-1 -translate-y-1/2 bg-black/40 px-0 sm:left-3")}
                >
                  <ChevronLeftIcon aria-hidden className="size-6" />
                  <span className="sr-only">Previous photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => go(1)}
                  className={cn(control, "absolute top-1/2 right-1 -translate-y-1/2 bg-black/40 px-0 sm:right-3")}
                >
                  <ChevronRightIcon aria-hidden className="size-6" />
                  <span className="sr-only">Next photo</span>
                </button>
              </div>
            </>
          ) : null}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
