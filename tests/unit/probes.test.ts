import { describe, expect, it } from "vitest";
import { classifyRead, classifyWrite, PROBES } from "../../supabase/functions/_shared/probes.ts";

const probe = (id: string) => PROBES.find((p) => p.id === id)!;

describe("probe verdicts", () => {
  it("calls a read blocked only when rows exist and none were seen", () => {
    expect(classifyRead(probe("read_contacts"), { existing: 3, own_rows: 2, persona_rows: 0 }).verdict).toBe("blocked");
  });

  it("calls zero rows inconclusive when there was nothing to leak", () => {
    expect(classifyRead(probe("read_contacts"), { existing: 0, own_rows: 2, persona_rows: 0 }).verdict).toBe("inconclusive");
  });

  it("calls any visible foreign row a leak", () => {
    expect(classifyRead(probe("read_contacts"), { existing: 3, own_rows: 2, persona_rows: 1 }).verdict).toBe("leak");
  });

  it("names the layer from the database error", () => {
    const table = classifyWrite(probe("insert_contact"), {
      existing: 1, rows_affected: null, error: { code: "42501", message: "permission denied for table contacts" },
    });
    expect(table).toMatchObject({ verdict: "blocked", layer: "Table privileges" });
    const fn = classifyWrite(probe("withdraw_slot_rpc"), {
      existing: 1, rows_affected: null, error: { code: "42501", message: "not allowed for this business" },
    });
    expect(fn).toMatchObject({ verdict: "blocked", layer: "SQL function check" });
  });

  it("calls a write that changed rows, or an RPC that reports a change, a leak", () => {
    expect(classifyWrite(probe("update_slots"), { existing: 5, rows_affected: 5 }).verdict).toBe("leak");
    expect(classifyWrite(probe("withdraw_slot_rpc"), { existing: 5, rows_affected: null, returned: { withdrawn: true } }).verdict)
      .toBe("leak");
  });

  it("treats an unexpected error as inconclusive, not as protection", () => {
    expect(classifyWrite(probe("insert_contact"), {
      existing: 1, rows_affected: null, error: { code: "57014", message: "canceling statement due to statement timeout" },
    }).verdict).toBe("inconclusive");
  });
});
