import { describe, expect, it } from "vitest";

import { changedWordCount, diffWords, sideOf } from "../../src/capabilities/recruitment/diff";

describe("diffWords", () => {
  it("marks changed words and keeps both texts reconstructible", () => {
    const before = "How would you protect customer data?";
    const after = "How would you prove customer data stays private?";
    const parts = diffWords(before, after);
    expect(sideOf(parts, "before").map((p) => p.text).join("")).toBe(before);
    expect(sideOf(parts, "after").map((p) => p.text).join("")).toBe(after);
    expect(parts.filter((p) => p.kind === "removed").map((p) => p.text.trim())).toEqual(["protect", "data?"]);
    expect(changedWordCount(parts)).toEqual({ added: 4, removed: 2 });
  });

  it("returns one unchanged part for identical text", () => {
    expect(diffWords("same text", "same text")).toEqual([{ kind: "same", text: "same text" }]);
  });

  it("handles empty sides", () => {
    expect(diffWords("", "new words")).toEqual([{ kind: "added", text: "new words" }]);
    expect(diffWords("old words", "")).toEqual([{ kind: "removed", text: "old words" }]);
  });
});
