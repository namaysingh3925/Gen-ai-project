/**
 * What an uploaded project may contain. Shared by the browser (which slims a ZIP before uploading it)
 * and the server (which applies the same rules again, because API clients upload whatever they like).
 */
import { SKIP_DIRS, SKIP_EXT } from "./rank";

/** Vercel refuses request bodies over 4.5 MB, so this leaves room for the rest of the form. */
export const MAX_ZIP_BYTES = 4_000_000;
export const MAX_FILE_BYTES = 200_000;
export const MAX_ENTRIES = 20_000;

/** Files that commonly hold credentials. They never leave the browser and the server never opens them. */
const SECRET_FILE =
  /^(\.env(\..+)?|\.npmrc|\.pypirc|\.netrc|\.htpasswd|\.pgpass|id_(rsa|dsa|ecdsa|ed25519)(\.pub)?|.*\.(pem|key|p12|pfx|jks|keystore|ppk|kdbx)|(.*[-_.])?(credentials?|secrets?)\.(json|ya?ml|toml|ini|txt)|(service[-_]?account|firebase[-_]adminsdk).*\.json|.*\.tfvars|terraform\.tfstate.*)$/i;
const SECRET_EXAMPLE = /^(\.env\.(example|sample|template|dist)|env\.example)$/i;

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export function isSecretFile(path: string): boolean {
  const file = baseName(path);
  return SECRET_FILE.test(file) && !SECRET_EXAMPLE.test(file);
}

/** Forward slashes, no `./`. Returns null for directories and for paths no honest archive contains. */
export function cleanPath(raw: string): string | null {
  const path = raw.replace(/\\/g, "/").replace(/^(\.\/)+/, "");
  if (!path || path.endsWith("/") || path.length > 400) return null;
  // Control characters and angle brackets could break out of the prompt's file tags.
  if (/[\u0000-\u001f\u007f<>]/.test(path)) return null;
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) return null;
  const parts = path.split("/");
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null;
  return path;
}

/** Junk the operating system adds, dependencies, build output, binaries. */
export function isNoise(path: string): boolean {
  const parts = path.split("/");
  const file = parts.pop()!.toLowerCase();
  if (parts.some((d) => d === "__MACOSX" || SKIP_DIRS.has(d.toLowerCase()) || (d.startsWith(".") && d !== ".github"))) return true;
  if (file === ".ds_store" || file === "thumbs.db" || file === "desktop.ini" || file.startsWith("._")) return true;
  return SKIP_EXT.has(file.includes(".") ? file.split(".").pop()! : "");
}

export const isWanted = (path: string, size: number) => size > 0 && size <= MAX_FILE_BYTES && !isNoise(path) && !isSecretFile(path);

/** Folders that are never a project themselves. Others, like "build" or "public", can be what someone named theirs. */
const NEVER_A_PROJECT = new Set(["node_modules", ".git", "__pycache__", "site-packages", "bower_components", "vendor", "venv", ".venv", "__MACOSX"]);

/** "project-main/" when every file sits inside that one folder, otherwise "". */
export function commonRoot(paths: string[]): string {
  const first = paths.find((p) => p.includes("/"))?.split("/")[0];
  return first && !NEVER_A_PROJECT.has(first) && paths.every((p) => p.startsWith(`${first}/`)) ? `${first}/` : "";
}

/** A display name that is safe in prompts, file names and headers. */
export function projectName(...candidates: (string | null | undefined)[]): string {
  for (const c of candidates) {
    const name = (c ?? "")
      .replace(/\.zip$/i, "")
      .replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, " ")
      .replace(/\s+/g, " ")
      .replace(/^[ ._-]+|[ ._-]+$/g, "")
      .replace(/-(main|master)$/i, "") // GitHub's own ZIPs are called <repo>-<branch>
      .slice(0, 80)
      .trim();
    if (name) return name;
  }
  return "project";
}
