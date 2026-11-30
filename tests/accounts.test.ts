import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as me } from "@/app/api/auth/me/route";
import { POST as signup } from "@/app/api/auth/signup/route";
import { createSession, createUser, hashPassword, sessionUser, verifyPassword } from "@/lib/accounts";
import { sha256 } from "@/lib/crypto";
import { kv, resetStoreForTests } from "@/lib/store";

const ORIGIN = "http://localhost:3000";
const person = { name: "Test User", email: "person@example.com", password: "correct horse" };

function request(path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new NextRequest(`${ORIGIN}${path}`, {
    method: body === undefined && path.endsWith("/me") ? "GET" : "POST",
    headers: { host: "localhost:3000", "sec-fetch-site": "same-origin", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

/** The session token from a Set-Cookie header ("" when the response clears the cookie). */
const token = (res: Response) => /rs_session=([^;]*)/.exec(res.headers.get("set-cookie") ?? "")?.[1];
const withCookie = (t: string) => ({ cookie: `rs_session=${t}` });
const whoami = async (t: string) => (await me(request("/api/auth/me", undefined, withCookie(t)))).json();

beforeEach(() => resetStoreForTests());

describe("passwords", () => {
  it("are salted, hashed and verifiable", async () => {
    const [a, b] = await Promise.all([hashPassword("correct horse"), hashPassword("correct horse")]);
    expect(a).not.toBe(b);
    expect(a).not.toContain("correct");
    expect(await verifyPassword("correct horse", a)).toBe(true);
    expect(await verifyPassword("correct horsf", a)).toBe(false);
  });
});

describe("sign up", () => {
  it("creates the account, logs in and never returns the hash", async () => {
    const res = await signup(request("/api/auth/signup", person));
    expect(res.status).toBe(201);
    const text = await res.text();
    expect(text).not.toMatch(/scrypt|passwordHash/);
    expect(JSON.parse(text).user).toMatchObject({ name: person.name, email: person.email });
    expect((await whoami(token(res)!)).user.email).toBe(person.email);
  });

  it("sets an httpOnly, SameSite=Lax cookie that is Secure over https", async () => {
    const plain = (await signup(request("/api/auth/signup", person))).headers.get("set-cookie")!;
    expect(plain).toMatch(/HttpOnly/i);
    expect(plain).toMatch(/SameSite=lax/i);
    expect(plain).not.toMatch(/Secure/i);
    const https = await login(request("/api/auth/login", person, { "x-forwarded-proto": "https" }));
    expect(https.headers.get("set-cookie")).toMatch(/Secure/i);
  });

  it("stores neither the password nor the session token", async () => {
    const res = await signup(request("/api/auth/signup", person));
    const { user } = await res.json();
    expect(JSON.stringify(await kv().get(`user:${user.id}`))).not.toContain(person.password);
    expect(await kv().get(`session:${token(res)}`)).toBeNull();
    expect(await kv().get(`session:${sha256(token(res)!)}`)).toMatchObject({ userId: user.id });
  });

  it("409s for an email that is taken, whatever its case or spacing", async () => {
    await signup(request("/api/auth/signup", person));
    const res = await signup(request("/api/auth/signup", { ...person, email: "  PERSON@Example.com " }));
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe("email_taken");
    expect(token(res)).toBeUndefined();
  });

  it("lets exactly one of two simultaneous sign-ups win", async () => {
    const results = await Promise.allSettled([createUser(person), createUser(person)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });

  it("422s with one message per bad field", async () => {
    const res = await signup(request("/api/auth/signup", { name: " ", email: "nope", password: "short" }));
    expect(res.status).toBe(422);
    const { error } = await res.json();
    expect(error.details.map((d: { path: string }) => d.path).sort()).toEqual(["email", "name", "password"]);
  });
});

describe("log in", () => {
  beforeEach(() => createUser(person).then(() => undefined));

  it("accepts the right password", async () => {
    const res = await login(request("/api/auth/login", { email: "Person@Example.com", password: person.password }));
    expect(res.status).toBe(200);
    expect((await whoami(token(res)!)).user.name).toBe(person.name);
  });

  it("answers the same for a wrong password and an unknown email", async () => {
    const wrong = await login(request("/api/auth/login", { ...person, password: "wrong password" }));
    const unknown = await login(request("/api/auth/login", { ...person, email: "nobody@example.com" }));
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect((await wrong.json()).error).toEqual((await unknown.json()).error);
    expect(token(wrong)).toBeUndefined();
  });

  it("429s after 10 attempts on one email, even from different addresses", async () => {
    const attempt = (i: number) => login(request("/api/auth/login", { ...person, password: "guess" }, { "x-forwarded-for": `10.0.0.${i}` }));
    for (let i = 0; i < 10; i++) expect((await attempt(i)).status).toBe(401);
    const blocked = await attempt(11);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
  }, 20_000);

  it("ends the session this browser had before", async () => {
    const first = token(await login(request("/api/auth/login", person)))!;
    const second = token(await login(request("/api/auth/login", person, withCookie(first))))!;
    expect(second).not.toBe(first);
    expect((await whoami(first)).user).toBeNull();
    expect((await whoami(second)).user).not.toBeNull();
  });
});

describe("sessions", () => {
  it("log out ends the session in the store and clears the cookie", async () => {
    const t = token(await signup(request("/api/auth/signup", person)))!;
    const res = await logout(request("/api/auth/logout", undefined, withCookie(t)));
    expect(res.status).toBe(204);
    expect(token(res)).toBe("");
    expect((await whoami(t)).user).toBeNull(); // a copied cookie is useless afterwards
  });

  it("treats a missing or made-up cookie as logged out", async () => {
    expect(await (await me(request("/api/auth/me"))).json()).toEqual({ user: null });
    expect((await whoami("made-up")).user).toBeNull();
    expect(await sessionUser(undefined)).toBeNull();
  });

  it("expires", async () => {
    const user = await createUser(person);
    const t = await createSession(user.id);
    const session = await kv().get(`session:${sha256(t)}`);
    await kv().set(`session:${sha256(t)}`, session, 0.001);
    await new Promise((r) => setTimeout(r, 10));
    expect(await sessionUser(t)).toBeNull();
  });
});

describe("cross-site requests", () => {
  it.each([
    ["another site", { "sec-fetch-site": "cross-site" }],
    ["a sibling subdomain", { "sec-fetch-site": "same-site" }],
    ["another origin, in a browser without Sec-Fetch-Site", { "sec-fetch-site": "", origin: "https://evil.example" }],
  ])("from %s are refused on every cookie endpoint", async (_, headers) => {
    for (const [handler, path] of [[signup, "signup"], [login, "login"], [logout, "logout"]] as const) {
      const res = await handler(request(`/api/auth/${path}`, person, headers));
      expect(res.status).toBe(403);
      expect(res.headers.get("set-cookie")).toBeNull();
    }
  });
});
