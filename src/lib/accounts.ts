/**
 * User accounts and browser sessions for the web app (email + password).
 *
 * Separate from API keys on purpose: programs authenticate with `rsk_` keys (lib/auth.ts), people with a
 * session cookie. Passwords are salted and hashed with scrypt. Sessions live in the store under a hash
 * of their token, so reading the store never yields a usable cookie, and logging out really ends them.
 */
import { randomBytes, scrypt as scryptCb, type ScryptOptions } from "node:crypto";
import type { NextResponse } from "next/server";
import { z } from "zod";
import { newId, randomToken, safeEqual, sha256 } from "./crypto";
import { ApiError, clientIp, type Ctx } from "./http";
import { hit, rateLimitedError } from "./ratelimit";
import { kv } from "./store";

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface PublicUser {
  id: string;
  name: string;
  email: string;
}

export const publicUser = (u: UserRecord): PublicUser => ({ id: u.id, name: u.name, email: u.email });

const email = z.string().trim().toLowerCase().max(254).pipe(z.email("Enter a valid email address."));

export const signupSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(60, "Use at most 60 characters."),
  email,
  // The upper bound keeps someone from feeding megabytes into the password hash.
  password: z.string().min(8, "Use at least 8 characters.").max(200, "Use at most 200 characters."),
});

export const loginSchema = z.object({ email, password: z.string().min(1, "Enter your password.").max(200) });

/* -------------------------------- passwords -------------------------------- */

// OWASP-recommended scrypt settings: 32 MB of memory per hash.
const COST = { N: 2 ** 15, r: 8, p: 3 };

const scrypt = (password: string, salt: Buffer, opts: ScryptOptions) =>
  new Promise<Buffer>((resolve, reject) =>
    scryptCb(password.normalize("NFKC"), salt, 32, { ...opts, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );

/** `scrypt$N$r$p$salt$hash`: the settings travel with the hash so they can be raised later. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [, N, r, p, salt, hash] = stored.split("$");
  const key = await scrypt(password, Buffer.from(salt, "base64url"), { N: Number(N), r: Number(r), p: Number(p) });
  return safeEqual(key.toString("base64url"), hash);
}

/* ---------------------------------- users ---------------------------------- */

const userKey = (id: string) => `user:${id}`;
const emailKey = (address: string) => `useremail:${sha256(address)}`;

export async function createUser(input: z.output<typeof signupSchema>): Promise<UserRecord> {
  const taken = () => new ApiError(409, "email_taken", "An account with this email already exists. Log in instead.");
  if (await kv().get(emailKey(input.email))) throw taken();

  const user: UserRecord = {
    id: newId("usr"),
    name: input.name,
    email: input.email,
    passwordHash: await hashPassword(input.password),
    createdAt: new Date().toISOString(),
  };
  await kv().set(userKey(user.id), user);
  // setnx decides the winner if two sign-ups for the same address arrive together.
  if (!(await kv().setnx(emailKey(user.email), user.id))) {
    await kv().del(userKey(user.id));
    throw taken();
  }
  return user;
}

let decoy: Promise<string> | null = null;

/** Same error, and the same hashing work, whether the email is unknown or the password is wrong. */
export async function checkLogin(input: z.output<typeof loginSchema>): Promise<UserRecord> {
  const id = await kv().get<string>(emailKey(input.email));
  const user = id ? await kv().get<UserRecord>(userKey(id)) : null;
  const valid = await verifyPassword(input.password, user?.passwordHash ?? (await (decoy ??= hashPassword(randomToken()))));
  if (!user || !valid) throw new ApiError(401, "invalid_login", "That email and password don't match an account.");
  return user;
}

/* --------------------------------- sessions --------------------------------- */

export const SESSION_COOKIE = "rs_session";
const SESSION_SECONDS = 30 * 86400;
const sessionKey = (token: string) => `session:${sha256(token)}`;

export async function createSession(userId: string): Promise<string> {
  const token = randomToken(32);
  await kv().set(sessionKey(token), { userId, createdAt: new Date().toISOString() }, SESSION_SECONDS);
  return token;
}

export async function sessionUser(token: string | undefined): Promise<UserRecord | null> {
  if (!token) return null;
  const session = await kv().get<{ userId: string }>(sessionKey(token));
  return session ? kv().get<UserRecord>(userKey(session.userId)) : null;
}

export async function endSession(token: string | undefined) {
  if (token) await kv().del(sessionKey(token));
}

export function setSessionCookie(c: Ctx, res: NextResponse, token: string | null) {
  res.cookies.set(SESSION_COOKIE, token ?? "", {
    httpOnly: true,
    sameSite: "lax",
    secure: c.origin.startsWith("https://"),
    path: "/",
    maxAge: token ? SESSION_SECONDS : 0,
  });
  return res;
}

/* ---------------------------------- guards ---------------------------------- */

/** Cookie endpoints only accept requests from our own pages (cross-site request forgery guard). */
export function assertSameOrigin(c: Ctx) {
  const site = c.req.headers.get("sec-fetch-site");
  const origin = c.req.headers.get("origin");
  const ours = site ? site === "same-origin" : origin === null || origin === c.origin;
  if (!ours) throw new ApiError(403, "cross_origin", "This endpoint only accepts requests from the MinRead site.");
}

async function limit(bucket: string, max: number, seconds: number, what: string) {
  const rate = await hit(bucket, max, seconds);
  if (!rate.allowed) throw rateLimitedError(rate, what);
}

const ipHash = (c: Ctx) => sha256(clientIp(c.req)).slice(0, 16);

// Per-IP limits are roomy because a whole classroom can share one address.
export const limitSignups = (c: Ctx) => limit(`signup:${ipHash(c)}`, 30, 3600, "sign-ups");

export async function limitLogins(c: Ctx, address: string) {
  await limit(`login:ip:${ipHash(c)}`, 60, 900, "login attempts");
  await limit(`login:email:${sha256(address).slice(0, 16)}`, 10, 900, "login attempts");
}
