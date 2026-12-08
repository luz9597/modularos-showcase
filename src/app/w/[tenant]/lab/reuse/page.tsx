import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { listCapabilities, listTimezones, readFingerprints } from "@/capabilities/onboarding/server/queries";
import { ReuseLab } from "@/capabilities/onboarding/ui/reuse-lab";
import { getWorkspace } from "@/capabilities/tenancy/server/shell";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Capability Reuse Lab" };

export default function ReuseLabPage({ params }: { params: Promise<{ tenant: string }> }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Add a business to your sandbox from a definition, then check that the existing businesses&apos;
        configuration is unchanged and that a message to the new number lands in the new business. Every
        step runs against your sandbox and shows its result only after it ran.
      </p>
      <Suspense fallback={<Skeleton className="h-[32rem] rounded-xl" />}>
        <Lab params={params} />
      </Suspense>
    </div>
  );
}

async function Lab({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const workspace = await getWorkspace(tenant);
  if (!workspace) notFound();
  const [read, catalog] = await Promise.all([readFingerprints(), listCapabilities()]);
  const timezones = listTimezones();
  const current = read.rows.find((row) => row.tenantId === workspace.id);
  const defaultTimezone = current && timezones.includes(current.timezone) ? current.timezone : "UTC";
  return (
    <ReuseLab initialRead={read} catalog={catalog} timezones={timezones} defaultTimezone={defaultTimezone} />
  );
}
