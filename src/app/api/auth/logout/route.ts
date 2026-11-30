import { assertSameOrigin, endSession, SESSION_COOKIE, setSessionCookie } from "@/lib/accounts";
import { noContent, route } from "@/lib/http";

export const runtime = "nodejs";

/** End the session in the store, then clear the cookie. */
export const POST = route(async (c) => {
  assertSameOrigin(c);
  await endSession(c.req.cookies.get(SESSION_COOKIE)?.value);
  return setSessionCookie(c, noContent(), null);
});
