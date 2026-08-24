import { useEffect, useState } from "preact/hooks";
import { doc, onSnapshot } from "firebase/firestore";
import type { User } from "firebase/auth";
import { db } from "../firebase";
import type { JobDoc, Resume } from "../types";

const STATUS_LABEL: Record<string, string> = {
  pending: "Queued",
  processing: "Extracting resume…",
  done: "Done",
  failed: "Failed",
};

interface Props {
  user: User;
  jobId: string;
  onDone: (resume: Resume) => void;
}

export function Processing({ user: _user, jobId, onDone }: Props) {
  const [status, setStatus] = useState<string>("pending");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, "jobs", jobId), (snap) => {
      if (!snap.exists()) return;
      const job = snap.data() as JobDoc;
      setStatus(job.status);
      if (job.status === "done" && job.resumeJson) {
        onDone(job.resumeJson);
      }
      if (job.status === "failed") {
        setErrorMsg("Extraction failed. Please try again.");
      }
    });
    return unsub;
  }, [jobId, onDone]);

  return (
    <div class="page">
      <div class="card" style="text-align:center;max-width:480px">
        <div class="status-row" style="justify-content:center">
          {status !== "failed" && (
            <div class="spinner" />
          )}
          <span>{STATUS_LABEL[status] ?? status}</span>
        </div>
        {errorMsg && <p class="error-text">{errorMsg}</p>}
        <p style="font-size:0.85em">Job: {jobId}</p>
      </div>
    </div>
  );
}
