"use client";

import { useFormStatus } from "react-dom";
import { ArrowRightIcon } from "lucide-react";

import { Button } from "@/components/ui/button";

export function StartDemoButton() {
  const { pending } = useFormStatus();
  return (
    <Button
      type="submit"
      size="lg"
      disabled={pending}
      className="h-11 px-4 md:h-9"
    >
      {pending ? "Starting demo" : "Start demo"}
      {pending ? null : <ArrowRightIcon aria-hidden data-icon="inline-end" />}
    </Button>
  );
}
