/**
 * Decides which repository files are worth sending to the LLM. A repo can contain thousands of
 * files, so we rank paths (manifests, entry points, routes, docs ...) and fill a fixed budget.
 */
import { fetchRawFile, type RepoSnapshot, type TreeEntry } from "./github";
import { MANIFESTS, scoreFile, SKIP_DIRS } from "./rank";

export { scoreFile, SKIP_DIRS };

export interface Candidate {
  path: string;
  size: number;
  score: number;
}

export function selectFiles(tree: TreeEntry[], maxFiles = 26): Candidate[] {
  return tree
    .filter((e) => e.type === "blob")
    .map((e) => ({ path: e.path, size: e.size ?? 0, score: scoreFile(e.path, e.size ?? 0) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.size - b.size)
    .slice(0, maxFiles);
}

export interface LoadedFile {
  path: string;
  content: string;
  bytes: number;
  truncated: boolean;
}

const perFileLimit = (path: string) => (/^readme/i.test(path) ? 8000 : MANIFESTS.has(path.toLowerCase()) ? 5000 : 6000);

/** Read one file as text. `null` = missing, binary or too big. */
export type ReadFile = (path: string, maxChars: number) => Promise<{ text: string; truncated: boolean } | null>;

/** Read the selected files (a few at a time) until the character budget is used up. */
export async function collectFiles(candidates: Candidate[], read: ReadFile, maxTotalChars = 100_000, concurrency = 6): Promise<LoadedFile[]> {
  const out: LoadedFile[] = [];
  let total = 0;
  for (let i = 0; i < candidates.length && total < maxTotalChars; i += concurrency) {
    const batch = candidates.slice(i, i + concurrency);
    const results = await Promise.all(batch.map((c) => read(c.path, perFileLimit(c.path))));
    results.forEach((r, idx) => {
      if (!r || total >= maxTotalChars) return;
      const content = r.text.length + total > maxTotalChars ? r.text.slice(0, maxTotalChars - total) : r.text;
      total += content.length;
      out.push({ path: batch[idx].path, content, bytes: batch[idx].size, truncated: r.truncated || content.length < r.text.length });
    });
  }
  return out;
}

/** Download the selected files of a GitHub repository. */
export const loadFiles = (snap: RepoSnapshot, candidates: Candidate[], userToken: string | undefined, maxTotalChars = 100_000) =>
  collectFiles(candidates, (path, maxChars) => fetchRawFile(snap, path, userToken, maxChars), maxTotalChars);

/** Compact directory listing (dirs to depth 3, files to depth 2) for the prompt. */
export function buildTreeSummary(tree: TreeEntry[], maxEntries = 200): string {
  const lines: string[] = [];
  const sorted = [...tree].sort((a, b) => a.path.localeCompare(b.path));
  for (const e of sorted) {
    const parts = e.path.split("/");
    if (parts.slice(0, -1).some((d) => SKIP_DIRS.has(d.toLowerCase()) || (d.startsWith(".") && d !== ".github"))) continue;
    if (e.type === "tree") {
      if (SKIP_DIRS.has(parts[parts.length - 1].toLowerCase()) || parts.length > 3) continue;
      lines.push(`${e.path}/`);
    } else if (e.type === "blob") {
      if (parts.length > 3) continue;
      lines.push(e.path);
    }
  }
  if (lines.length <= maxEntries) return lines.join("\n");
  return `${lines.slice(0, maxEntries).join("\n")}\n... (${lines.length - maxEntries} more entries)`;
}
