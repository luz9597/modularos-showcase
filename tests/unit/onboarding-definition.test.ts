import { describe, expect, it } from "vitest";

import { emptyForm, exampleForm } from "../../src/capabilities/onboarding/definition";
import type { FingerprintRow } from "../../src/capabilities/onboarding/schema";

const rows: FingerprintRow[] = [
  {
    tenantId: "t1",
    slug: "first",
    name: "First",
    timezone: "America/Sao_Paulo",
    capabilities: ["messaging"],
    phoneNumberIds: ["100000000000001"],
    hash: "1".repeat(64),
    origin: "seeded",
    config: {},
  },
];

describe("exampleForm", () => {
  it("takes the time zone of the current workspace, like the empty form", () => {
    for (const timezone of ["America/Sao_Paulo", "Asia/Tokyo", "UTC"]) {
      expect(exampleForm(rows, timezone, ["messaging", "booking"]).timezone).toBe(timezone);
      expect(emptyForm(rows, timezone).timezone).toBe(timezone);
    }
  });

  it("only turns on capabilities that exist in the catalog", () => {
    expect(exampleForm(rows, "UTC", ["messaging"]).capabilities).toEqual({ messaging: true });
  });
});
