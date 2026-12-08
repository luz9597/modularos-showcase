// Pure helpers for the Capability Reuse Lab. No I/O: every result here is computed
// from values the page actually read or sent.
import type { FingerprintRow } from "./schema";

export type ComparisonResult = "unchanged" | "changed" | "missing";

export interface ExistingComparison {
  tenantId: string;
  slug: string;
  name: string;
  before: string;
  after: string | null;
  result: ComparisonResult;
}

export interface ReadComparison {
  existing: ExistingComparison[];
  added: FingerprintRow[];
}

/**
 * Compares two reads of tenant_config_hashes() by tenant id. "unchanged" means the two
 * hashes are equal strings, nothing else.
 */
export function compareReads(before: FingerprintRow[], after: FingerprintRow[]): ReadComparison {
  const afterById = new Map(after.map((row) => [row.tenantId, row]));
  const beforeIds = new Set(before.map((row) => row.tenantId));
  const existing = before.map((row): ExistingComparison => {
    const now = afterById.get(row.tenantId);
    return {
      tenantId: row.tenantId,
      slug: row.slug,
      name: row.name,
      before: row.hash,
      after: now?.hash ?? null,
      result: !now ? "missing" : now.hash === row.hash ? "unchanged" : "changed",
    };
  });
  return { existing, added: after.filter((row) => !beforeIds.has(row.tenantId)) };
}

export interface DefinitionChange {
  path: string;
  kind: "dropped" | "added" | "changed";
  sent?: string;
  stored?: string;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Leaves of a JSON value keyed by dotted path. Arrays and empty objects are leaves. */
function leaves(value: unknown, path = "", out = new Map<string, string>()): Map<string, string> {
  if (isPlainObject(value) && Object.keys(value).length > 0) {
    for (const [key, child] of Object.entries(value)) {
      leaves(child, path ? `${path}.${key}` : key, out);
    }
  } else if (value !== undefined) {
    out.set(path, JSON.stringify(value));
  }
  return out;
}

/** What the database kept, dropped, added or rewrote compared with what was sent. */
export function diffDefinitions(sent: unknown, stored: unknown): DefinitionChange[] {
  const a = leaves(sent);
  const b = leaves(stored);
  const changes: DefinitionChange[] = [];
  for (const [path, value] of a) {
    if (!b.has(path)) {
      // A sent object that came back with children is a rewrite, not a drop.
      const prefix = `${path}.`;
      const expanded = [...b.keys()].some((k) => k.startsWith(prefix));
      if (!expanded) changes.push({ path, kind: "dropped", sent: value });
    } else if (b.get(path) !== value) {
      changes.push({ path, kind: "changed", sent: value, stored: b.get(path) });
    }
  }
  for (const [path, value] of b) {
    if (a.has(path)) continue;
    const covered = [...a.keys()].some((k) => path.startsWith(`${k}.`));
    if (!covered) changes.push({ path, kind: "added", stored: value });
  }
  return changes.sort((x, y) => x.path.localeCompare(y.path));
}

/** A URL slug from a business name. The visitor can edit it. */
export function slugify(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

/** Up to three capital initials from a business name. */
export function initialsOf(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^A-Za-z0-9]+/)
    .map((word) => word.charAt(0).toUpperCase())
    .filter((c) => /[A-Z]/.test(c))
    .slice(0, 3)
    .join("");
}

/** The first slug from base, base-2, base-3 ... that no row uses. */
export function freeSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base.slice(0, 37)}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

/**
 * The next phone_number_id after the highest one in the sandbox, same width. Derived
 * from the numbers read, so it is free at read time; the database still decides.
 */
export function nextPhoneNumberId(taken: Iterable<string>): string {
  const numbers = [...taken].filter((n) => /^[0-9]{6,20}$/.test(n));
  if (numbers.length === 0) return "";
  const highest = numbers.reduce((max, n) => (BigInt(n) > BigInt(max) ? n : max));
  const next = (BigInt(highest) + BigInt(1)).toString().padStart(highest.length, "0");
  return next.length <= 20 ? next : "";
}

/** "08:30, 12:00" to ["08:30", "12:00"]. Order and duplicates are kept as typed. */
export function parseTimes(text: string): string[] {
  return text
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
}
