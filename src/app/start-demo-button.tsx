"use client";

import { useActionState } from "react";
import { ArrowRightIcon } from "lucide-react";

import { startDemo } from "@/capabilities/tenancy/server/actions";
import { Button } from "@/components/ui/button";

export function StartDemoForm() {
  const [state, action, pending] = useActionState(
    async () => (await startDemo()) ?? null,
    null,
  );

  return (
    <form action={action} className="flex flex-col items-start gap-2 pt-2">
      <Button
        type="submit"
        size="lg"
        disabled={pending}
        className="h-11 px-4 md:h-9"
      >
        {pending ? "Starting demo" : "Start demo"}
        {pending ? null : <ArrowRightIcon aria-hidden data-icon="inline-end" />}
      </Button>
      <p role="status" aria-live="polite" className="text-sm text-danger">
        {state?.error ?? ""}
      </p>
    </form>
  );
}
