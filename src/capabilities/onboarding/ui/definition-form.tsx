"use client";

import type { ReactNode } from "react";

import type { z } from "zod";

import { cn } from "@/lib/utils";

import type { DefinitionForm } from "../definition";
import type { Capability } from "../schema";

const field =
  "w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive disabled:opacity-50";
export const inputClass = cn(field, "h-11 md:h-9");

type Issues = z.core.$ZodIssue[];

/** The first issue at or below this path, for example "capabilities.booking". */
export function issueAt(issues: Issues | null, path: string): string | undefined {
  if (!issues) return undefined;
  const hit = issues.find((issue) => {
    const p = issue.path.map(String).join(".");
    return p === path || p.startsWith(`${path}.`);
  });
  return hit?.message;
}

function Field({
  id,
  label,
  hint,
  error,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <label htmlFor={id} className="text-label font-medium">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function describedBy(id: string, hint: boolean, error: string | undefined) {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

export function DefinitionFields({
  form,
  onChange,
  onName,
  catalog,
  timezones,
  issues,
  disabled,
}: {
  form: DefinitionForm;
  onChange: (patch: Partial<DefinitionForm>) => void;
  onName: (name: string) => void;
  catalog: Capability[];
  timezones: string[];
  /** Validation issues, shown after the first attempt to add. */
  issues: Issues | null;
  disabled: boolean;
}) {
  const err = (path: string) => issueAt(issues, path);
  const input = (
    id: string,
    path: string,
    props: React.ComponentProps<"input">,
    hint = false,
  ) => {
    const { className, ...rest } = props;
    return (
      <input
        id={id}
        disabled={disabled}
        aria-invalid={err(path) ? true : undefined}
        aria-describedby={describedBy(id, hint, err(path))}
        className={cn(inputClass, className)}
        {...rest}
      />
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field id="def-name" label="Business name" error={err("name")}>
          {input("def-name", "name", {
            value: form.name,
            onChange: (e) => onName(e.target.value),
            maxLength: 80,
            autoComplete: "off",
          })}
        </Field>
        <Field id="def-slug" label="Slug" hint="Used in the workspace URL. Follows the name until you edit it." error={err("slug")}>
          {input(
            "def-slug",
            "slug",
            {
              value: form.slug,
              onChange: (e) => onChange({ slug: e.target.value.toLowerCase(), slugEdited: true }),
              maxLength: 40,
              autoComplete: "off",
              spellCheck: false,
              className: "font-mono",
            },
            true,
          )}
        </Field>
        <Field id="def-industry" label="Industry" error={err("industry")}>
          {input("def-industry", "industry", {
            value: form.industry,
            onChange: (e) => onChange({ industry: e.target.value }),
            maxLength: 80,
            autoComplete: "off",
          })}
        </Field>
        <Field id="def-timezone" label="Time zone" error={err("timezone")}>
          <select
            id="def-timezone"
            value={form.timezone}
            disabled={disabled}
            onChange={(e) => onChange({ timezone: e.target.value })}
            aria-invalid={err("timezone") ? true : undefined}
            className={inputClass}
          >
            {timezones.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </Field>
        <Field id="def-color" label="Brand colour" error={err("brand.color")}>
          <div className="flex items-center gap-2">
            {input("def-color", "brand.color", {
              type: "color",
              value: form.color,
              onChange: (e) => onChange({ color: e.target.value }),
              className: "w-16 shrink-0 cursor-pointer p-1",
            })}
            <code className="font-mono text-xs text-muted-foreground">{form.color}</code>
          </div>
        </Field>
        <Field id="def-initials" label="Initials" hint="One to three capital letters." error={err("brand.initials")}>
          {input(
            "def-initials",
            "brand.initials",
            {
              value: form.initials,
              onChange: (e) => onChange({ initials: e.target.value.toUpperCase(), initialsEdited: true }),
              maxLength: 3,
              autoComplete: "off",
            },
            true,
          )}
        </Field>
        <Field
          id="def-number"
          label="WhatsApp phone_number_id"
          hint="The only field routing uses. Suggested: the next number after the highest one in your sandbox."
          error={err("phone_number_id")}
        >
          {input(
            "def-number",
            "phone_number_id",
            {
              value: form.phoneNumberId,
              onChange: (e) => onChange({ phoneNumberId: e.target.value.replace(/\D/g, "") }),
              inputMode: "numeric",
              maxLength: 20,
              autoComplete: "off",
              className: "font-mono",
            },
            true,
          )}
        </Field>
        <Field id="def-display" label="Display phone" hint="Shown to people. Never used for routing." error={err("display_phone")}>
          {input(
            "def-display",
            "display_phone",
            {
              value: form.displayPhone,
              onChange: (e) => onChange({ displayPhone: e.target.value }),
              maxLength: 30,
              autoComplete: "off",
            },
            true,
          )}
        </Field>
      </div>

      <fieldset
        className="flex min-w-0 flex-col gap-2"
        aria-describedby={err("capabilities") ? "def-caps-error" : undefined}
      >
        <legend className="mb-1 text-label font-medium">Capabilities</legend>
        {catalog.map((capability) => {
          const checked = Boolean(form.capabilities[capability.key]);
          const id = `def-cap-${capability.key}`;
          return (
            <div key={capability.key} className="rounded-xl border bg-background">
              <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-3 px-3 py-2.5">
                <input
                  id={id}
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={(e) =>
                    onChange({ capabilities: { ...form.capabilities, [capability.key]: e.target.checked } })
                  }
                  className="mt-0.5 size-5 shrink-0 accent-primary md:size-4"
                />
                <span className="flex min-w-0 flex-col">
                  <span className="text-sm font-medium">
                    {capability.name}{" "}
                    <code className="font-mono text-xs font-normal text-muted-foreground">{capability.key}</code>
                  </span>
                  {capability.description ? (
                    <span className="text-xs text-muted-foreground">{capability.description}</span>
                  ) : null}
                </span>
              </label>
              {checked ? (
                <div className="grid gap-3 border-t px-3 py-3 sm:grid-cols-2">
                  <CapabilityConfig
                    capabilityKey={capability.key}
                    form={form}
                    onChange={onChange}
                    input={input}
                    err={err}
                    disabled={disabled}
                  />
                </div>
              ) : null}
            </div>
          );
        })}
        {err("capabilities") && !Object.values(form.capabilities).some(Boolean) ? (
          <p id="def-caps-error" className="text-xs text-danger">
            {err("capabilities")}
          </p>
        ) : null}
      </fieldset>
    </div>
  );
}

function CapabilityConfig({
  capabilityKey,
  form,
  onChange,
  input,
  err,
  disabled,
}: {
  capabilityKey: string;
  form: DefinitionForm;
  onChange: (patch: Partial<DefinitionForm>) => void;
  input: (id: string, path: string, props: React.ComponentProps<"input">, hint?: boolean) => ReactNode;
  err: (path: string) => string | undefined;
  disabled: boolean;
}) {
  switch (capabilityKey) {
    case "messaging":
      return (
        <Field id="def-greeting" label="Greeting (optional)" error={err("capabilities.messaging.greeting")} className="sm:col-span-2">
          {input("def-greeting", "capabilities.messaging.greeting", {
            value: form.greeting,
            onChange: (e) => onChange({ greeting: e.target.value }),
            maxLength: 80,
          })}
        </Field>
      );
    case "booking":
      return (
        <>
          <Field id="def-resource" label="Resource" error={err("capabilities.booking.resource")}>
            {input("def-resource", "capabilities.booking.resource", {
              value: form.resource,
              onChange: (e) => onChange({ resource: e.target.value }),
              maxLength: 60,
            })}
          </Field>
          <Field
            id="def-times"
            label="Local slot times"
            hint="HH:MM, comma separated, one to eight. Slots are created on the next ten weekdays."
            error={err("capabilities.booking.local_times")}
          >
            {input(
              "def-times",
              "capabilities.booking.local_times",
              {
                value: form.localTimes,
                onChange: (e) => onChange({ localTimes: e.target.value }),
                placeholder: "09:00, 14:00",
                className: "font-mono",
              },
              true,
            )}
          </Field>
          <Field
            id="def-rerequest"
            label="When a customer asks for a slot they rejected"
            error={err("capabilities.booking.rejected_slot_rerequest")}
          >
            <select
              id="def-rerequest"
              value={form.rerequest}
              disabled={disabled}
              onChange={(e) => onChange({ rerequest: e.target.value === "handoff" ? "handoff" : "decline" })}
              className={inputClass}
            >
              <option value="decline">decline: fixed template plus alternatives</option>
              <option value="handoff">handoff: staff takes over</option>
            </select>
          </Field>
          <Field
            id="def-offer"
            label="Offer template (optional)"
            hint={
              <>
                <code className="font-mono">{"{time}"}</code> and <code className="font-mono">{"{resource}"}</code> are
                filled in by the server. Empty uses the platform default.
              </>
            }
            error={err("capabilities.booking.templates")}
          >
            {input(
              "def-offer",
              "capabilities.booking.templates",
              {
                value: form.offerTemplate,
                onChange: (e) => onChange({ offerTemplate: e.target.value }),
                maxLength: 300,
              },
              true,
            )}
          </Field>
        </>
      );
    case "gallery":
      return (
        <>
          <Field id="def-expiry" label="Gallery expiry (days)" hint="1 to 30" error={err("capabilities.gallery.expiry_days")}>
            {input(
              "def-expiry",
              "capabilities.gallery.expiry_days",
              {
                value: form.expiryDays,
                onChange: (e) => onChange({ expiryDays: e.target.value.replace(/\D/g, "") }),
                inputMode: "numeric",
                maxLength: 2,
              },
              true,
            )}
          </Field>
          <Field id="def-reminder" label="Reminder before expiry (hours)" hint="1 to 168" error={err("capabilities.gallery.reminder_hours")}>
            {input(
              "def-reminder",
              "capabilities.gallery.reminder_hours",
              {
                value: form.reminderHours,
                onChange: (e) => onChange({ reminderHours: e.target.value.replace(/\D/g, "") }),
                inputMode: "numeric",
                maxLength: 3,
              },
              true,
            )}
          </Field>
        </>
      );
    case "recruitment":
      return (
        <Field
          id="def-template"
          label="Default interview template name (optional)"
          error={err("capabilities.recruitment.default_template")}
          className="sm:col-span-2"
        >
          {input("def-template", "capabilities.recruitment.default_template", {
            value: form.defaultTemplate,
            onChange: (e) => onChange({ defaultTemplate: e.target.value }),
            maxLength: 80,
          })}
        </Field>
      );
    default:
      return (
        <p className="text-xs text-muted-foreground sm:col-span-2">
          No configuration fields. Sent with an empty config.
        </p>
      );
  }
}
