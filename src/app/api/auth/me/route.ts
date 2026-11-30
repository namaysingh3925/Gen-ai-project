import { publicUser, SESSION_COOKIE, sessionUser } from "@/lib/accounts";
import { json, route } from "@/lib/http";

export const runtime = "nodejs";

/** Who is logged in. Being logged out is a normal answer (`user: null`), not an error. */
export const GET = route(async (c) => {
  const user = await sessionUser(c.req.cookies.get(SESSION_COOKIE)?.value);
  return json({ user: user ? publicUser(user) : null });
});
