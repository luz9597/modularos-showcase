import { Suspense, type ReactNode } from "react";
import { notFound } from "next/navigation";

import { resetDemo } from "@/capabilities/tenancy/server/actions";
import { getShellData } from "@/capabilities/tenancy/server/shell";
import { AppShell } from "@/components/shell/app-shell";
import { ShellFallback } from "@/components/shell/shell-fallback";

interface WorkspaceLayoutProps {
  children: ReactNode;
  params: Promise<{ tenant: string }>;
}

/**
 * Workspace layout. The slug and the session are request data, so the shell streams in
 * behind Suspense and the static fallback is the prerendered shell (cacheComponents).
 */
export default function WorkspaceLayout({ children, params }: WorkspaceLayoutProps) {
  return (
    <Suspense fallback={<ShellFallback />}>
      <WorkspaceShell params={params}>{children}</WorkspaceShell>
    </Suspense>
  );
}

async function WorkspaceShell({ children, params }: WorkspaceLayoutProps) {
  const { tenant } = await params;
  const data = await getShellData(tenant);
  if (!data) notFound();
  return (
    <AppShell data={data} onReset={resetDemo}>
      {children}
    </AppShell>
  );
}
