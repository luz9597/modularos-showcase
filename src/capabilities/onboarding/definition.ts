// Form state for a new business and the definition JSON it produces. Pure functions,
// shared by the form, the live JSON preview and the unit tests.
import { freeSlug, initialsOf, nextPhoneNumberId, parseTimes, slugify } from "./compare";
import type { FingerprintRow } from "./schema";

export interface DefinitionForm {
  name: string;
  slug: string;
  /** False while the slug follows the name. */
  slugEdited: boolean;
  industry: string;
  timezone: string;
  color: string;
  initials: string;
  initialsEdited: boolean;
  phoneNumberId: string;
  displayPhone: string;
  capabilities: Record<string, boolean>;
  greeting: string;
  resource: string;
  localTimes: string;
  rerequest: "decline" | "handoff";
  offerTemplate: string;
  expiryDays: string;
  reminderHours: string;
  defaultTemplate: string;
}

/** Neutral starting colour for the picker; a colour input always needs a value. */
const NEUTRAL_COLOR = "#52606d";

/**
 * An empty form. The only defaults are read from the sandbox: the next free number
 * after the highest one in use, and the time zone of the workspace you came from.
 */
export function emptyForm(rows: FingerprintRow[], timezone: string): DefinitionForm {
  return {
    name: "",
    slug: "",
    slugEdited: false,
    industry: "",
    timezone,
    color: NEUTRAL_COLOR,
    initials: "",
    initialsEdited: false,
    phoneNumberId: nextPhoneNumberId(rows.flatMap((row) => row.phoneNumberIds)),
    displayPhone: "",
    capabilities: {},
    greeting: "",
    resource: "",
    localTimes: "",
    rerequest: "decline",
    offerTemplate: "",
    expiryDays: "",
    reminderHours: "",
    defaultTemplate: "",
  };
}

/**
 * A neutral example business that is not one of the seeded ones. Slug and number are
 * chosen to be free in the rows that were read.
 */
export function exampleForm(
  rows: FingerprintRow[],
  timezones: string[],
  fallbackTimezone: string,
  catalog: string[],
): DefinitionForm {
  const name = "Linden Physiotherapy";
  const wanted = ["messaging", "booking"].filter((key) => catalog.includes(key));
  return {
    ...emptyForm(rows, fallbackTimezone),
    name,
    slug: freeSlug(slugify(name), rows.map((row) => row.slug)),
    slugEdited: true,
    industry: "Physiotherapy clinic",
    timezone: timezones.includes("Europe/Berlin") ? "Europe/Berlin" : fallbackTimezone,
    color: "#5a4fcf",
    initials: initialsOf(name),
    initialsEdited: false,
    displayPhone: "+1 555 0110",
    capabilities: Object.fromEntries(wanted.map((key) => [key, true])),
    greeting: name,
    resource: "Treatment room",
    localTimes: "08:30, 12:00, 17:30",
    rerequest: "decline",
    offerTemplate: "We can see you on {time} ({resource}). Shall we hold it?",
  };
}

function optional(text: string): string | undefined {
  const trimmed = text.trim();
  return trimmed ? trimmed : undefined;
}

function integer(text: string): number {
  return text.trim() === "" ? Number.NaN : Number(text);
}

/** The definition exactly as it will be sent. Only checked capabilities are included. */
export function toDefinition(form: DefinitionForm, catalog: string[]): Record<string, unknown> {
  const capabilities: Record<string, unknown> = {};
  for (const key of catalog) {
    if (!form.capabilities[key]) continue;
    switch (key) {
      case "messaging":
        capabilities.messaging = { greeting: optional(form.greeting) };
        break;
      case "booking": {
        const offer = optional(form.offerTemplate);
        capabilities.booking = {
          rejected_slot_rerequest: form.rerequest,
          resource: form.resource.trim(),
          local_times: parseTimes(form.localTimes),
          ...(offer ? { templates: { offer } } : {}),
        };
        break;
      }
      case "gallery":
        capabilities.gallery = {
          expiry_days: integer(form.expiryDays),
          reminder_hours: integer(form.reminderHours),
        };
        break;
      case "recruitment":
        capabilities.recruitment = { default_template: optional(form.defaultTemplate) };
        break;
      default:
        capabilities[key] = {};
    }
  }
  // JSON round trip drops undefined values, so the preview equals what is sent.
  return JSON.parse(
    JSON.stringify({
      slug: form.slug,
      name: form.name.trim(),
      industry: form.industry.trim(),
      timezone: form.timezone,
      brand: { color: form.color, initials: form.initials },
      phone_number_id: form.phoneNumberId,
      display_phone: form.displayPhone.trim(),
      capabilities,
    }),
  ) as Record<string, unknown>;
}

/** Applies a name change, keeping the slug and initials in step until edited by hand. */
export function withName(form: DefinitionForm, name: string, takenSlugs: string[]): DefinitionForm {
  return {
    ...form,
    name,
    slug: form.slugEdited ? form.slug : freeSlug(slugify(name), takenSlugs),
    initials: form.initialsEdited ? form.initials : initialsOf(name),
  };
}
