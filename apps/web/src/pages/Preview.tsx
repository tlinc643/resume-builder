import { useEffect, useRef, useState } from "preact/hooks";
import type { User } from "firebase/auth";
import { renderResume } from "@resume/renderer";
import type { ThemeName } from "@resume/renderer";
import { publishJob } from "../api";
import type { Resume } from "../types";

const THEMES: ThemeName[] = ["classic", "modern", "minimal"];

interface Props {
  user: User;
  jobId: string;
  resume: Resume;
  onStartOver: () => void;
}

export function Preview({ user, jobId, resume, onStartOver }: Props) {
  const [theme, setTheme] = useState<ThemeName>("modern");
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const html = renderResume(resume, theme);
    const iframe = iframeRef.current;
    if (!iframe) return;
    // srcdoc is the simplest approach; works for all resume sizes
    iframe.srcdoc = html;
  }, [resume, theme]);

  async function handlePublish() {
    setPublishing(true);
    setError(null);
    try {
      const { url } = await publishJob(user, jobId);
      setPublishedUrl(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div style="display:flex;flex-direction:column;height:100vh">
      <div class="preview-bar">
        <span style="font-weight:600;font-size:0.95rem">{resume.basics.name}</span>
        <div class="spacer" />
        {THEMES.map((t) => (
          <button
            key={t}
            class={`theme-option${theme === t ? " selected" : ""}`}
            style="min-width:auto;flex:none;padding:0.35em 0.75em;font-size:0.8rem"
            onClick={() => setTheme(t)}
          >
            {t}
          </button>
        ))}
        <div class="spacer" />
        {publishedUrl ? (
          <a href={publishedUrl} target="_blank" rel="noreferrer" class="btn btn-ghost" style="font-size:0.85rem">
            View live ↗
          </a>
        ) : (
          <button
            class="btn btn-primary"
            style="font-size:0.85rem"
            onClick={() => void handlePublish()}
            disabled={publishing}
          >
            {publishing ? "Publishing…" : "Publish"}
          </button>
        )}
        <button class="btn btn-ghost" style="font-size:0.85rem" onClick={onStartOver}>
          Start over
        </button>
      </div>

      {error && (
        <div style="padding:0.5rem 1.5rem;background:var(--bg)">
          <p class="error-text">{error}</p>
        </div>
      )}

      <iframe ref={iframeRef} class="preview-frame" title="Resume preview" />
    </div>
  );
}
