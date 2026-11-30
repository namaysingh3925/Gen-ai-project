import { assertSameOrigin, createSession, createUser, endSession, limitSignups, publicUser, SESSION_COOKIE, setSessionCookie, signupSchema } from "@/lib/accounts";
import { json, readJson, route } from "@/lib/http";

export const runtime = "nodejs";

/** Create an account and log the browser in. */
export const POST = route(async (c) => {
  assertSameOrigin(c);
  const body = await readJson(c.req, signupSchema);
  await limitSignups(c);
  const user = await createUser(body);
  await endSession(c.req.cookies.get(SESSION_COOKIE)?.value);
  return setSessionCookie(c, json({ user: publicUser(user) }, 201), await createSession(user.id));
});
