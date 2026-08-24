import type { User } from "firebase/auth";
import type { Resume } from "@resume/schema";
import type { ThemeName } from "@resume/renderer";

export type { User, Resume, ThemeName };

export type JobStatus = "pending" | "processing" | "done" | "failed";

export interface JobDoc {
  uid: string;
  status: JobStatus;
  theme: ThemeName;
  resumeJson: Resume | null;
  published: { url: string; at: string; noindex: boolean } | null;
  attemptCount: number;
  lastModel: string | null;
}

export type AppState =
  | { tag: "boot" }
  | { tag: "unauthed" }
  | { tag: "checking"; user: User }
  | { tag: "denied" }
  | { tag: "api_error"; user: User; message: string }
  | { tag: "home"; user: User }
  | { tag: "processing"; user: User; jobId: string }
  | { tag: "editing"; user: User; jobId: string; resume: Resume };
