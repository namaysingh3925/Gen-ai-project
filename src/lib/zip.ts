/**
 * Reads an uploaded project ZIP, in memory only: nothing is written to disk and nothing is stored.
 *
 * An archive is untrusted input, so the sizes it declares are only used to skip files. Every file is
 * inflated with a hard output limit (a "zip bomb" stops there), only the handful of files that will be
 * shown to the model are inflated at all, and paths never touch the file system.
 */
import { inflateRawSync } from "node:zlib";
import { sha256 } from "./crypto";
import type { RepoSnapshot, TreeEntry } from "./github";
import { ApiError } from "./http";
import { SKIP_EXT } from "./rank";
import type { ReadFile } from "./selector";
import { cleanPath, commonRoot, isNoise, isWanted, MAX_ENTRIES, MAX_FILE_BYTES, MAX_ZIP_BYTES, projectName } from "./zip-rules";

export interface UploadedProject {
  snap: RepoSnapshot;
  read: ReadFile;
}

interface Entry {
  path: string;
  size: number;
  compressedSize: number;
  method: number;
  offset: number;
}

const invalid = (message: string) => new ApiError(422, "invalid_zip", message);
const damaged = () => invalid("The ZIP is damaged or incomplete. Create it again and retry.");

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;

/** List the files in the archive from its central directory. Throws RangeError on truncated input. */
function listEntries(view: DataView, bytes: Uint8Array): Entry[] {
  let end = bytes.length - 22;
  const stop = Math.max(0, end - 0xffff); // the end record may be followed by a comment
  while (end >= stop && view.getUint32(end, true) !== END) end--;
  if (end < stop) throw damaged();

  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (count === 0) throw invalid("The ZIP is empty.");
  if (count > MAX_ENTRIES) throw invalid(`The ZIP has more than ${MAX_ENTRIES.toLocaleString("en")} files. Leave out dependencies such as node_modules.`);

  const entries: Entry[] = [];
  const text = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== CENTRAL) throw damaged();
    const flags = view.getUint16(at + 8, true);
    const nameLength = view.getUint16(at + 28, true);
    const unixMode = view.getUint32(at + 38, true) >>> 16;
    const path = cleanPath(text.decode(bytes.subarray(at + 46, at + 46 + nameLength)));
    if (flags & 1) throw invalid("The ZIP is password protected. Upload one without a password.");
    const symlink = (unixMode & 0xf000) === 0xa000;
    if (path && !symlink) {
      entries.push({
        path,
        method: view.getUint16(at + 10, true),
        compressedSize: view.getUint32(at + 20, true),
        size: view.getUint32(at + 24, true),
        offset: view.getUint32(at + 42, true),
      });
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

/** One file's bytes, or null when it is unreadable or larger than it claimed to be. */
function inflate(view: DataView, bytes: Uint8Array, e: Entry): Uint8Array | null {
  try {
    if (view.getUint32(e.offset, true) !== LOCAL) return null;
    const start = e.offset + 30 + view.getUint16(e.offset + 26, true) + view.getUint16(e.offset + 28, true);
    const data = bytes.subarray(start, start + e.compressedSize);
    if (e.method === 0) return data.length <= MAX_FILE_BYTES ? data : null;
    if (e.method === 8) return inflateRawSync(data, { maxOutputLength: MAX_FILE_BYTES });
    return null;
  } catch {
    return null;
  }
}

function decode(data: Uint8Array): string | null {
  const utf16 = data[0] === 0xff && data[1] === 0xfe; // what PowerShell redirection writes
  const text = new TextDecoder(utf16 ? "utf-16le" : "utf-8").decode(data);
  return text.slice(0, 2000).includes("\u0000") ? null : text;
}

/* ----------------------------------- secrets ----------------------------------- */

const REDACTED = "[REDACTED]";
const TOKENS: RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bAIza[\w-]{35}/g,
  /\bAQ\.[\w-]{30,}/g,
  /\b(AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/g,
  /\bgithub_pat_\w{20,}/g,
  /\b(sk|rk|pk)[-_](ant|proj|live|test|or)[-_][\w-]{16,}/g,
  /\bsk-[A-Za-z0-9]{32,}/g,
  /\bxox[abprs]-[\w-]{10,}/g,
  /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g,
];

/** Hide credentials that were pasted into source code before any of it is sent to the model. */
export function redactSecrets(text: string): string {
  let out = text;
  for (const re of TOKENS) out = out.replace(re, REDACTED);
  return out
    .replace(/(\b[a-z][a-z0-9+.-]{1,20}:\/\/[^\s:@/'"]{0,80}:)[^\s@/'"]{1,200}@/gi, `$1${REDACTED}@`)
    .replace(/((?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)["']?\s*[:=]\s*)(["'])[^"'\s]{8,200}\2/gi, `$1$2${REDACTED}$2`);
}

/* ------------------------------------ facts ------------------------------------ */

const LANGUAGES: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", go: "Go", rs: "Rust", java: "Java", kt: "Kotlin", rb: "Ruby", php: "PHP", cs: "C#", cpp: "C++", cc: "C++",
  hpp: "C++", c: "C", h: "C", swift: "Swift", scala: "Scala", dart: "Dart", vue: "Vue", svelte: "Svelte", lua: "Lua", r: "R",
  sh: "Shell", ex: "Elixir", exs: "Elixir", sql: "SQL", html: "HTML", css: "CSS", scss: "SCSS", sol: "Solidity",
};

const LICENSES: [RegExp, string][] = [
  [/\bMIT License\b|Permission is hereby granted, free of charge/i, "MIT"],
  [/Apache License,?\s+Version 2\.0/i, "Apache-2.0"],
  [/GNU AFFERO GENERAL PUBLIC LICENSE/i, "AGPL-3.0"],
  [/GNU LESSER GENERAL PUBLIC LICENSE/i, "LGPL-3.0"],
  [/GNU GENERAL PUBLIC LICENSE\s+Version 3/i, "GPL-3.0"],
  [/GNU GENERAL PUBLIC LICENSE\s+Version 2/i, "GPL-2.0"],
  [/Mozilla Public License,? (Version )?2\.0/i, "MPL-2.0"],
  [/Redistribution and use in source and binary forms/i, "BSD"],
  [/This is free and unencumbered software/i, "Unlicense"],
];

function countLanguages(tree: TreeEntry[]): Record<string, number> {
  const bytes: Record<string, number> = {};
  for (const e of tree) {
    const language = LANGUAGES[e.path.split(".").pop()!.toLowerCase()];
    if (language) bytes[language] = (bytes[language] ?? 0) + (e.size ?? 0);
  }
  return bytes;
}

function packageDescription(text: string | null): string | null {
  try {
    const d = (JSON.parse(text ?? "") as { description?: unknown }).description;
    return typeof d === "string" && d.trim() ? d.trim().slice(0, 300) : null;
  } catch {
    return null;
  }
}

/* ------------------------------------ public ------------------------------------ */

export function openProjectZip(bytes: Uint8Array, opts: { name?: string; filename?: string } = {}): UploadedProject {
  if (bytes.length > MAX_ZIP_BYTES) {
    throw new ApiError(413, "zip_too_large", `The ZIP is larger than ${MAX_ZIP_BYTES / 1_000_000} MB. Leave out dependencies, build output and media, then retry.`);
  }
  if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    const start = String.fromCharCode(...bytes.subarray(0, 4));
    const other = start.startsWith("Rar!") ? "a RAR archive" : start.startsWith("7z") ? "a 7-Zip archive" : null;
    throw invalid(other ? `That is ${other}. Save the project as a .zip file instead.` : "That file is not a ZIP archive.");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let all: Entry[];
  try {
    all = listEntries(view, bytes);
  } catch (e) {
    throw e instanceof ApiError ? e : damaged();
  }

  // The folder everything sits in is judged without the junk macOS adds next to it.
  const real = all.filter((e) => !/^__MACOSX\//.test(e.path));
  const root = commonRoot(real.map((e) => e.path));
  const entries = new Map<string, Entry>();
  for (const e of real) entries.set(e.path.slice(root.length), e);

  const tree: TreeEntry[] = [...entries]
    .filter(([path, e]) => !isNoise(path) && isWanted(path, e.size))
    .map(([path, e]) => ({ path, type: "blob", size: e.size, sha: "" }));
  if (tree.length === 0) throw new ApiError(422, "nothing_to_document", "No readable source or documentation files were found in this ZIP.");
  const allowed = new Set(tree.map((e) => e.path));

  const readText = (path: string): string | null => {
    const entry = allowed.has(path) ? entries.get(path) : undefined;
    const data = entry && inflate(view, bytes, entry);
    const text = data ? decode(data) : null;
    return text === null ? null : redactSecrets(text);
  };

  const licenseFile = tree.find((e) => /^licen[sc]e(\.(md|txt|rst))?$/i.test(e.path));
  const licenseText = licenseFile ? (readText(licenseFile.path) ?? "").slice(0, 4000) : "";
  const languages = countLanguages(tree.filter((e) => !SKIP_EXT.has(e.path.split(".").pop()!.toLowerCase())));
  const name = projectName(opts.name, root.slice(0, -1), opts.filename);

  return {
    snap: {
      meta: {
        owner: "upload",
        name,
        fullName: name,
        url: "",
        description: packageDescription(readText("package.json")),
        defaultBranch: "",
        stars: 0,
        forks: 0,
        language: Object.entries(languages).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
        license: LICENSES.find(([re]) => re.test(licenseText))?.[1] ?? null,
        topics: [],
        isPrivate: true,
        archived: false,
        pushedAt: null,
        homepage: null,
      },
      branch: "",
      treeSha: sha256(tree.map((e) => `${e.path}:${e.size}`).sort().join("\n")).slice(0, 40),
      tree,
      truncated: false,
      languages,
    },
    read: async (path, maxChars) => {
      const text = readText(path);
      if (text === null) return null;
      return text.length > maxChars ? { text: text.slice(0, maxChars), truncated: true } : { text, truncated: false };
    },
  };
}
