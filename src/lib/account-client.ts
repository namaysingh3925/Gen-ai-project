/**
 * Browser-side account state: who is logged in, shared by the header and the log in / sign up pages.
 * The session itself is an httpOnly cookie that scripts cannot read, so the state comes from /api/auth/me.
 */
import { useEffect, useSyncExternalStore } from "react";
import type { PublicUser } from "./accounts";

/** `undefined` = not known yet, `null` = logged out. */
type AccountState = PublicUser | null | undefined;

let current: AccountState;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: AccountState) {
  current = next;
  for (const l of listeners) l();
}

function load() {
  loading ??= fetch("/api/auth/me")
    .then((r) => (r.ok ? r.json() : { user: null }))
    .then((d: { user: PublicUser | null }) => {
      // A log in or log out that finished while this was in flight is newer: keep it.
      if (current === undefined) set(d.user);
    })
    .catch(() => {
      if (current === undefined) set(null);
      loading = null;
    });
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function useAccount(): AccountState {
  useEffect(load, []);
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => undefined,
  );
}

export type Field = "name" | "email" | "password";

/** A failed log in or sign up. `fields` holds messages that belong to one input. */
export class AccountError extends Error {
  constructor(
    message: string,
    public fields: Partial<Record<Field, string>> = {},
  ) {
    super(message);
  }
}

interface ErrorBody {
  error?: { code?: string; message?: string; details?: { path: string; message: string }[] };
}

async function post(path: string, body?: unknown): Promise<{ user: PublicUser } | null> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new AccountError("Network error. Check your connection and try again.");
  }
  if (res.status === 204) return null;
  const data = (await res.json().catch(() => null)) as ({ user: PublicUser } & ErrorBody) | null;
  if (res.ok && data) return data;

  const error = data?.error;
  if (error?.code === "email_taken") throw new AccountError("", { email: error.message });
  if (error?.code === "validation_error" && Array.isArray(error.details)) {
    throw new AccountError("", Object.fromEntries(error.details.map((d) => [d.path, d.message])));
  }
  throw new AccountError(error?.message ?? "Something went wrong. Try again.");
}

export async function logIn(input: { email: string; password: string }) {
  set((await post("/api/auth/login", input))?.user ?? null);
}

export async function signUp(input: { name: string; email: string; password: string }) {
  set((await post("/api/auth/signup", input))?.user ?? null);
}

export async function logOut() {
  await post("/api/auth/logout");
  set(null);
}
