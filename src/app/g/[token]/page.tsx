import { Suspense } from "react";
import type { Metadata } from "next";

import { galleryZipUrl } from "@/capabilities/gallery/access";
import { loadPublicGallery } from "@/capabilities/gallery/server/public";
import { ClientGallery } from "@/capabilities/gallery/ui/public/client-gallery";
import { GalleryLoadError, GalleryUnavailable } from "@/capabilities/gallery/ui/public/unavailable";
import { Skeleton } from "@/components/ui/skeleton";

const TITLES = {
  ok: "Your photo gallery",
  // The same title for unknown, replaced and expired links, like the page itself.
  unavailable: "Gallery not available",
  error: "Gallery could not load",
} as const;

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const result = await loadPublicGallery(token);
  return {
    title: { absolute: TITLES[result.kind] },
    // The link is the credential: keep it out of search indexes and Referer headers.
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

/**
 * Public client gallery. No session: the token in the URL is the only credential and
 * every read and write goes through the gallery-access Edge Function.
 */
export default function PublicGalleryPage({ params }: { params: Promise<{ token: string }> }) {
  return (
    <Suspense fallback={<GalleryLoading />}>
      <PublicGallery params={params} />
    </Suspense>
  );
}

async function PublicGallery({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const result = await loadPublicGallery(token);
  if (result.kind === "unavailable") return <GalleryUnavailable />;
  if (result.kind === "error") return <GalleryLoadError retryHref={`/g/${encodeURIComponent(token)}`} />;
  return <ClientGallery token={token} initial={result.view} now={result.now} zipUrl={galleryZipUrl(token)} />;
}

function GalleryLoading() {
  return (
    <div className="flex min-h-dvh flex-col" aria-busy="true">
      <div className="h-12 bg-muted" />
      <div className="mx-auto flex w-full max-w-screen-2xl flex-col gap-4 py-4 md:px-6 md:py-6">
        <div className="flex flex-col gap-2 px-3 md:px-0">
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-4 w-64" />
        </div>
        <div className="grid grid-cols-2 gap-1 min-[480px]:grid-cols-3 md:grid-cols-4 md:gap-2 xl:grid-cols-5">
          {Array.from({ length: 10 }, (_, i) => (
            <Skeleton key={i} className="aspect-[4/5] rounded-none md:rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}
