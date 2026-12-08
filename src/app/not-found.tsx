import type { Metadata } from "next";
import Link from "next/link";

import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: "Not available" };

export default function NotFound() {
  return (
    <main
      id="main"
      className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-3 px-4"
    >
      <h1 className="text-xl font-semibold">Not available</h1>
      <p className="text-sm text-muted-foreground">
        This page or workspace is not part of your demo session.
      </p>
      <div>
        <Button asChild variant="outline" className="h-11 md:h-8">
          <Link href="/">Back to start</Link>
        </Button>
      </div>
    </main>
  );
}
