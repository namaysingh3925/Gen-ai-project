import { assertSameOrigin, checkLogin, createSession, endSession, limitLogins, loginSchema, publicUser, SESSION_COOKIE, setSessionCookie } from "@/lib/accounts";
import { json, readJson, route } from "@/lib/http";

export const runtime = "nodejs";

/** Log in with email and password. Any session this browser already had is ended. */
export const POST = route(async (c) => {
  assertSameOrigin(c);
  const body = await readJson(c.req, loginSchema);
  await limitLogins(c, body.email);
  const user = await checkLogin(body);
  await endSession(c.req.cookies.get(SESSION_COOKIE)?.value);
  return setSessionCookie(c, json({ user: publicUser(user) }), await createSession(user.id));
});
