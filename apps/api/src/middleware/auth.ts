import { getAuth } from "firebase-admin/auth";
import type { MiddlewareHandler } from "hono";
import type { Env } from "../types.js";

export const verifyIdToken: MiddlewareHandler<Env> = async (c, next) => {
  const header = c.req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    return c.json({ error: "Unauthorized" }, 401);
  }
  const idToken = header.slice(7);
  try {
    const decoded = await getAuth().verifyIdToken(idToken);
    c.set("uid", decoded.uid);
    c.set("email", decoded.email ?? "");
    await next();
  } catch {
    return c.json({ error: "Unauthorized" }, 401);
  }
};
