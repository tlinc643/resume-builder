import type { User } from "firebase/auth";
import type { ThemeName } from "@resume/renderer";

const BASE = (import.meta.env["VITE_API_URL"] as string | undefined) ?? "";

async function authHeader(user: User): Promise<{ Authorization: string }> {
  return { Authorization: `Bearer ${await user.getIdToken()}` };
}

export async function getMe(user: User): Promise<{ uid: string; email: string }> {
  const res = await fetch(`${BASE}/me`, { headers: await authHeader(user) });
  if (res.status === 403) throw new AccessDeniedError();
  if (!res.ok) throw new ApiError(res.status, await res.text());
  return res.json() as Promise<{ uid: string; email: string }>;
}

export async function createJob(
  user: User,
  theme: ThemeName,
  filename: string,
): Promise<{ jobId: string; uploadUrl: string }> {
  const res = await fetch(`${BASE}/jobs`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await authHeader(user)) },
    body: JSON.stringify({ theme, filename }),
  });
  if (res.status === 403) throw new AccessDeniedError();
  if (!res.ok) throw new ApiError(res.status, await res.text());
  return res.json() as Promise<{ jobId: string; uploadUrl: string }>;
}

export async function reextractJob(user: User, jobId: string): Promise<void> {
  const res = await fetch(`${BASE}/jobs/${jobId}/reextract`, {
    method: "POST",
    headers: await authHeader(user),
  });
  if (!res.ok) throw new ApiError(res.status, await res.text());
}

export async function triggerJob(user: User, jobId: string): Promise<void> {
  await fetch(`${BASE}/jobs/${jobId}/trigger`, {
    method: "POST",
    headers: await authHeader(user),
  });
  // Ignore errors — if trigger fails, the UI just waits (Eventarc handles prod)
}

export async function publishJob(
  user: User,
  jobId: string,
): Promise<{ url: string }> {
  const res = await fetch(`${BASE}/jobs/${jobId}/publish`, {
    method: "POST",
    headers: await authHeader(user),
  });
  if (!res.ok) throw new ApiError(res.status, await res.text());
  return res.json() as Promise<{ url: string }>;
}

export class AccessDeniedError extends Error {
  override readonly name = "AccessDeniedError";
  constructor() {
    super("Not on the access list");
  }
}

export class ApiError extends Error {
  override readonly name = "ApiError";
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(`HTTP ${status}: ${message}`);
  }
}
