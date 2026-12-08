import { cn } from "@/lib/utils";

// Plain class strings, importable from Server and Client Components alike.
export const fieldClass =
  "w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive disabled:opacity-50";
export const inputClass = cn(fieldClass, "h-11 md:h-9");
export const textareaClass = cn(fieldClass, "min-h-24 py-2 field-sizing-content");
