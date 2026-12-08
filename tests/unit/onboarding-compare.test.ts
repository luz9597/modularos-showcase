import { describe, expect, it } from "vitest";

import {
  compareReads,
  diffDefinitions,
  freeSlug,
  initialsOf,
  nextPhoneNumberId,
  slugify,
} from "../../src/capabilities/onboarding/compare";
import type { FingerprintRow } from "../../src/capabilities/onboarding/schema";

function row(tenantId: string, hash: string): FingerprintRow {
  return {
    tenantId,
    slug: tenantId,
    name: tenantId,
    timezone: "UTC",
    capabilities: [],
    phoneNumberIds: [],
    hash,
    origin: "seeded",
    config: {},
  };
}

describe("compareReads", () => {
  it("reports unchanged only when the hashes are equal", () => {
    const before = [row("a", "1".repeat(64)), row("b", "2".repeat(64)), row("c", "3".repeat(64))];
    const after = [row("a", "1".repeat(64)), row("b", "9".repeat(64)), row("d", "4".repeat(64))];
    const result = compareReads(before, after);
    expect(result.existing.map((r) => r.result)).toEqual(["unchanged", "changed", "missing"]);
    expect(result.added.map((r) => r.tenantId)).toEqual(["d"]);
  });
});

describe("diffDefinitions", () => {
  it("lists dropped, added and rewritten values", () => {
    const sent = { brand: { color: "#ABCDEF" }, extra: 1, capabilities: { booking: { resource: "Room" } } };
    const stored = {
      brand: { color: "#abcdef" },
      locale: "en",
      capabilities: { booking: { resource: "Room", templates: {} } },
    };
    expect(diffDefinitions(sent, stored)).toEqual([
      { path: "brand.color", kind: "changed", sent: '"#ABCDEF"', stored: '"#abcdef"' },
      { path: "capabilities.booking.templates", kind: "added", stored: "{}" },
      { path: "extra", kind: "dropped", sent: "1" },
      { path: "locale", kind: "added", stored: '"en"' },
    ]);
  });
});

describe("form derivations", () => {
  it("derives slug, initials, a free slug and the next number", () => {
    expect(slugify("Café Nord & Söhne")).toBe("cafe-nord-sohne");
    expect(initialsOf("café nord söhne extra")).toBe("CNS");
    expect(freeSlug("north", ["north", "north-2"])).toBe("north-3");
    expect(nextPhoneNumberId(["100000000000001", "100000000000003"])).toBe("100000000000004");
    expect(nextPhoneNumberId([])).toBe("");
  });
});
