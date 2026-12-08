import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { connection } from "next/server";

import { parseEvidence, type EvidenceLoad } from "../evidence";

/** Where the recorded report lives. EVIDENCE_PATH overrides it (tests point it elsewhere). */
export function evidencePath(): string {
  return process.env.EVIDENCE_PATH || path.join(process.cwd(), "evidence", "latest.json");
}

/**
 * Reads the recorded report at request time. A missing file is the honest empty state;
 * a file that does not match schema 1 is shown as unreadable, never partly.
 */
export async function loadEvidence(): Promise<EvidenceLoad> {
  await connection();
  let text: string;
  try {
    text = await readFile(evidencePath(), "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
    return { kind: "invalid", problems: ["The report file exists but could not be read."] };
  }
  return parseEvidence(text);
}

/**
 * The commit this build was made from, when the platform says so. Nothing here runs git:
 * on Vercel there is no repository at runtime, so anything else is unknown.
 */
export function buildCommit(): string | null {
  return process.env.VERCEL_GIT_COMMIT_SHA || null;
}
