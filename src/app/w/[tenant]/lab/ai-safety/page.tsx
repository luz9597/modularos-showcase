import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SafetyLab } from "@/capabilities/booking/ui/safety-lab";
import { getWorkspace } from "@/capabilities/tenancy/server/shell";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "AI Safety Lab" };

export default function AiSafetyLabPage({
  params,
}: {
  params: Promise<{ tenant: string }>;
}) {
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Each scenario sends real simulated messages through routing, the booking turn and the
        database checks in your sandbox. Injected model outputs are labelled as such. Results
        appear only after a run.
      </p>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Lab params={params} />
      </Suspense>
    </div>
  );
}

async function Lab({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const workspace = await getWorkspace(tenant);
  if (!workspace) notFound();
  return <SafetyLab tenantSlug={workspace.slug} />;
}
