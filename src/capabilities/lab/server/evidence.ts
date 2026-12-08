import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import { connection } from "next/server";

import { parseEvidence, type EvidenceLoad } from "../evidence";

/**
 * Reads the report file. The default path is static so the build traces the file into
 * the deployment; EVIDENCE_PATH (tests only) is read as given and left out of tracing.
 */
function readReport(): Promise<string> {
  const override = process.env.EVIDENCE_PATH;
  if (override) return readFile(/*turbopackIgnore: true*/ override, "utf8");
  return readFile(path.join(process.cwd(), "evidence", "latest.json"), "utf8");
}

/**
 * Reads the recorded report at request time. A missing file is the honest empty state;
 * a file that does not match schema 1 is shown as unreadable, never partly.
 */
export async function loadEvidence(): Promise<EvidenceLoad> {
  await connection();
  let text: string;
  try {
    text = await readReport();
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
