// Word-level diff for question versions. Pure, runs on the server and in tests.

export type DiffPart = { kind: "same" | "added" | "removed"; text: string };

/** Splits into words and the whitespace between them, so joining the tokens restores the text. */
function tokenize(text: string): string[] {
  return text.match(/\s+|[^\s]+/g) ?? [];
}

function push(parts: DiffPart[], kind: DiffPart["kind"], text: string) {
  const last = parts[parts.length - 1];
  if (last && last.kind === kind) last.text += text;
  else parts.push({ kind, text });
}

/**
 * Longest common subsequence over tokens. Returns parts in reading order: `removed`
 * belongs to `before`, `added` to `after`, `same` to both. Inputs are capped by the
 * table check (1000 characters), so the quadratic table stays small.
 */
export function diffWords(before: string, after: string): DiffPart[] {
  const a = tokenize(before);
  const b = tokenize(after);
  const rows = a.length + 1;
  const cols = b.length + 1;
  const lcs = new Uint16Array(rows * cols);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * cols + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * cols + j + 1] + 1
          : Math.max(lcs[(i + 1) * cols + j], lcs[i * cols + j + 1]);
    }
  }
  const parts: DiffPart[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push(parts, "same", a[i]);
      i++;
      j++;
    } else if (lcs[(i + 1) * cols + j] >= lcs[i * cols + j + 1]) {
      push(parts, "removed", a[i++]);
    } else {
      push(parts, "added", b[j++]);
    }
  }
  while (i < a.length) push(parts, "removed", a[i++]);
  while (j < b.length) push(parts, "added", b[j++]);
  return parts;
}

/** The parts to show on one side of a side-by-side view. */
export function sideOf(parts: DiffPart[], side: "before" | "after"): DiffPart[] {
  const hidden = side === "before" ? "added" : "removed";
  return parts.filter((part) => part.kind !== hidden);
}

export function changedWordCount(parts: DiffPart[]): { added: number; removed: number } {
  const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
  return parts.reduce(
    (count, part) =>
      part.kind === "added"
        ? { ...count, added: count.added + words(part.text) }
        : part.kind === "removed"
          ? { ...count, removed: count.removed + words(part.text) }
          : count,
    { added: 0, removed: 0 },
  );
}
