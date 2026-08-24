import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { User } from "firebase/auth";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { auth } from "./firebase";
import { getMe, AccessDeniedError } from "./api";
import type { AppState, Resume } from "./types";
import { SignIn } from "./pages/SignIn";
import { Upload } from "./pages/Upload";
import { Processing } from "./pages/Processing";
import { Editor } from "./pages/Editor";
import { AccessDenied } from "./pages/AccessDenied";

const INACTIVITY_MS = 60 * 60 * 1000; // 1 hour
const LAST_ACTIVE_KEY = "rba";

function updateLastActive() {
  localStorage.setItem(LAST_ACTIVE_KEY, Date.now().toString());
}

function isInactive(): boolean {
  const t = localStorage.getItem(LAST_ACTIVE_KEY);
  return t !== null && Date.now() - Number(t) > INACTIVITY_MS;
}

export function App() {
  const [state, setState] = useState<AppState>({ tag: "boot" });
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const checkAccess = useCallback(async (user: User) => {
    setState({ tag: "checking", user });
    try {
      await getMe(user);
      setState({ tag: "home", user });
    } catch (e) {
      if (e instanceof AccessDeniedError) {
        setState({ tag: "denied" });
      } else {
        setState({ tag: "api_error", user, message: String(e) });
      }
    }
  }, []);

  const resetTimer = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    updateLastActive();
    timerRef.current = setTimeout(() => void signOut(auth), INACTIVITY_MS);
  }, []);

  useEffect(() => {
    return onAuthStateChanged(auth, (user) => {
      if (!user) {
        setState({ tag: "unauthed" });
        return;
      }
      if (isInactive()) {
        // Clear the key so the next sign-in attempt isn't immediately rejected.
        localStorage.removeItem(LAST_ACTIVE_KEY);
        void signOut(auth);
        return;
      }
      updateLastActive();
      void checkAccess(user);
    });
  }, [checkAccess]);

  // Start/reset the inactivity timer whenever the user is actively using the app.
  useEffect(() => {
    const active = ["home", "processing", "preview", "api_error"].includes(state.tag);
    if (!active) return;
    resetTimer();
    const events = ["pointerdown", "keydown", "scroll"] as const;
    events.forEach((e) => document.addEventListener(e, resetTimer, { passive: true }));
    return () => {
      events.forEach((e) => document.removeEventListener(e, resetTimer));
      if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    };
  }, [state.tag, resetTimer]);

  switch (state.tag) {
    case "boot":
    case "checking":
      return (
        <div class="page">
          <div class="spinner" />
        </div>
      );

    case "unauthed":
      return <SignIn />;

    case "denied":
      return <AccessDenied />;

    case "api_error":
      return (
        <div class="page">
          <div class="card" style="text-align:center">
            <h2>Sign-in check failed</h2>
            <p>
              {state.message.includes("401")
                ? "Token verification failed — check that the API's project ID matches the Firebase project."
                : "Make sure the API server is running, then try again."}
            </p>
            <p class="error-text">{state.message}</p>
            <button class="btn btn-primary" onClick={() => void checkAccess(state.user)}>
              Retry
            </button>
          </div>
        </div>
      );

    case "home":
      return (
        <Upload
          user={state.user}
          onStarted={(jobId) => setState({ tag: "processing", user: state.user, jobId })}
          onDenied={() => setState({ tag: "denied" })}
        />
      );

    case "processing":
      return (
        <Processing
          user={state.user}
          jobId={state.jobId}
          onDone={(resume: Resume) =>
            setState({ tag: "editing", user: state.user, jobId: state.jobId, resume })
          }
        />
      );

    case "editing":
      return (
        <Editor
          user={state.user}
          jobId={state.jobId}
          resume={state.resume}
          onStartOver={() => setState({ tag: "home", user: state.user })}
        />
      );
  }
}
