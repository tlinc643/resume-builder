import { getFirestore } from "firebase-admin/firestore";
import type { MiddlewareHandler } from "hono";
import type { Env } from "../types.js";

export const checkAllowlist: MiddlewareHandler<Env> = async (c, next) => {
  const email = c.get("email");
  const snap = await getFirestore().collection("allowlist").doc(email).get();
  if (!snap.exists) {
    return c.json({ error: "Not on the access list" }, 403);
  }
  await next();
};
