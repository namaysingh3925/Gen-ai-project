/**
 * Browser-side API client. The web app is just another client of the public API: on first use it
 * mints its own API key (POST /api/v1/keys), keeps it in localStorage, and sends it as a Bearer token.
 */
import type { DocJob } from "./types";

const KEY_STORE = "minread.apiKey";
const OLD_KEY_STORE = "reposcribe.apiKey"; // name before the site was renamed

/** Job as returned by the API (owner id and origin are stripped, links are added). */
export type JobView = Omit<DocJob, "keyId" | "origin"> & { links: { self: string; markdown: string; pdf: string; docx: string } };

export interface JobSummary {
  id: string;
  status: DocJob["status"];
  repo: { fullName: string; url: string | null; branch: string | null };
  types: string[];
  cached: boolean;
  health: { before: number | null; after: number | null } | null;
  createdAt: string;
}

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfter?: number,
  ) {
    super(message);
  }
}

export function getStoredKey(): string | null {
  try {
    const old = localStorage.getItem(OLD_KEY_STORE);
    if (old) {
      if (!localStorage.getItem(KEY_STORE)) localStorage.setItem(KEY_STORE, old);
      localStorage.removeItem(OLD_KEY_STORE);
    }
    return localStorage.getItem(KEY_STORE);
  } catch {
    return null;
  }
}

export function setStoredKey(key: string | null) {
  try {
    if (key) localStorage.setItem(KEY_STORE, key);
    else localStorage.removeItem(KEY_STORE);
  } catch {
    /* storage unavailable: key lives only for this page load */
  }
}

let memoryKey: string | null = null;

async function parse(res: Response) {
  if (res.status === 204) return undefined;
  return res.json().catch(() => null);
}

function toError(res: Response, data: { error?: { code?: string; message?: string } } | null) {
  return new ApiClientError(
    res.status,
    data?.error?.code ?? "request_failed",
    data?.error?.message ?? `Request failed (${res.status})`,
    Number(res.headers.get("retry-after")) || undefined,
  );
}

export async function issueKey(name = "Browser (web app)"): Promise<string> {
  const res = await fetch("/api/v1/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
  });
  const data = await parse(res);
  if (!res.ok) throw toError(res, data);
  memoryKey = data.apiKey;
  setStoredKey(data.apiKey);
  return data.apiKey as string;
}

/** One key-issuing request at a time: pages fire several API calls on mount, and each would otherwise mint its own key. */
let issuing: Promise<string> | null = null;

export async function ensureKey(): Promise<string> {
  const existing = getStoredKey() ?? memoryKey;
  if (existing) return existing;
  issuing ??= issueKey().finally(() => {
    issuing = null;
  });
  return issuing;
}

interface Options extends Omit<RequestInit, "body"> {
  json?: unknown;
  form?: FormData;
  githubToken?: string;
  retried?: boolean;
}

async function send(path: string, opts: Options): Promise<Response> {
  const key = await ensureKey();
  const headers = new Headers(opts.headers);
  headers.set("Authorization", `Bearer ${key}`);
  if (opts.json !== undefined) headers.set("Content-Type", "application/json");
  if (opts.githubToken?.trim()) headers.set("X-GitHub-Token", opts.githubToken.trim());

  const res = await fetch(path, {
    ...opts,
    headers,
    body: opts.form ?? (opts.json !== undefined ? JSON.stringify(opts.json) : undefined),
  });

  // The stored key was revoked/rotated elsewhere: mint a fresh one once and retry.
  if (res.status === 401 && !opts.retried) {
    memoryKey = null;
    setStoredKey(null);
    return send(path, { ...opts, retried: true });
  }
  return res;
}

export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const res = await send(path, opts);
  const data = await parse(res);
  if (!res.ok) throw toError(res, data as never);
  return data as T;
}

export function describeError(e: unknown): string {
  if (e instanceof ApiClientError) {
    return e.retryAfter && e.status === 429 ? `${e.message} (retry in ~${e.retryAfter}s)` : e.message;
  }
  return "Network error - check your connection and try again.";
}

/** Call an endpoint that answers with a file, and save it under the name the server gave it. */
export async function downloadFile(path: string, opts: Options, fallbackName: string) {
  const res = await send(path, opts);
  if (!res.ok) throw toError(res, await parse(res));
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  saveBlob(name, await res.blob());
}

export const downloadText = (filename: string, text: string) => saveBlob(filename, new Blob([text], { type: "text/markdown;charset=utf-8" }));

function saveBlob(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
