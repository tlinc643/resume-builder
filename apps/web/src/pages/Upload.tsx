import { useRef, useState } from "preact/hooks";
import { signOut } from "firebase/auth";
import type { User } from "firebase/auth";
import { auth } from "../firebase";
import { createJob, triggerJob, AccessDeniedError } from "../api";
import type { ThemeName } from "../types";

const THEMES: ThemeName[] = ["classic", "modern", "minimal"];
const MAX_SIZE_MB = 10;

interface Props {
  user: User;
  onStarted: (jobId: string) => void;
  onDenied: () => void;
}

export function Upload({ user, onStarted, onDenied }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [theme, setTheme] = useState<ThemeName>("modern");
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function accept(f: File) {
    if (f.type !== "application/pdf") {
      setError("Please select a PDF file.");
      return;
    }
    if (f.size > MAX_SIZE_MB * 1024 * 1024) {
      setError(`File must be under ${MAX_SIZE_MB} MB.`);
      return;
    }
    setError(null);
    setFile(f);
  }

  async function handleUpload() {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const { jobId, uploadUrl } = await createJob(user, theme, file.name);

      // PUT the PDF to the GCS signed URL (step 6 provides this URL)
      const put = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "application/pdf" },
        body: file,
      });
      if (!put.ok) throw new Error(`Upload failed: ${put.status}`);

      // Kick off processor (dev only; in prod Eventarc fires automatically)
      await triggerJob(user, jobId);
      onStarted(jobId);
    } catch (e) {
      if (e instanceof AccessDeniedError) {
        onDenied();
      } else {
        setError(e instanceof Error ? e.message : String(e));
        setBusy(false);
      }
    }
  }

  return (
    <div class="page">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:baseline;margin-bottom:1.5rem">
          <h2 style="margin:0">Upload your resume</h2>
          <button class="btn btn-ghost" style="font-size:0.85rem" onClick={() => void signOut(auth)}>
            {user.email} · Sign out
          </button>
        </div>

        <div
          class={`drop-zone${dragOver ? " drag-over" : ""}`}
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer?.files[0];
            if (f) accept(f);
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf"
            onChange={(e) => {
              const f = (e.target as HTMLInputElement).files?.[0];
              if (f) accept(f);
            }}
          />
          {file ? (
            <p style="margin:0;color:var(--fg)">
              <strong>{file.name}</strong>
              {" "}
              <span style="color:var(--fg-muted)">({(file.size / 1024).toFixed(0)} KB)</span>
            </p>
          ) : (
            <p style="margin:0">
              Drop a PDF here, or click to browse
              <br />
              <span style="font-size:0.85em;color:var(--fg-muted)">Max {MAX_SIZE_MB} MB</span>
            </p>
          )}
        </div>

        <div class="theme-picker">
          {THEMES.map((t) => (
            <button
              key={t}
              class={`theme-option${theme === t ? " selected" : ""}`}
              onClick={() => setTheme(t)}
            >
              {t.charAt(0).toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>

        {error && <p class="error-text">{error}</p>}

        <button
          class="btn btn-primary"
          onClick={() => void handleUpload()}
          disabled={!file || busy}
          style="width:100%;margin-top:0.5rem;justify-content:center"
        >
          {busy
            ? <><span class="spinner" style="width:16px;height:16px;border-width:2px" /> Processing…</>
            : "Extract & Build"}
        </button>
      </div>
    </div>
  );
}
