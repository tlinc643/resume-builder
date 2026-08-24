import { useState } from "preact/hooks";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { auth } from "../firebase";

const provider = new GoogleAuthProvider();

export function SignIn() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSignIn() {
    setBusy(true);
    setError(null);
    try {
      await signInWithPopup(auth, provider);
      // onAuthStateChanged in app.tsx takes over from here
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <div class="page">
      <div class="card" style="text-align:center;max-width:420px">
        <h1>Resume Builder</h1>
        <p>Upload a PDF, get a live personal site. Invite-only.</p>
        <button
          class="btn btn-primary"
          onClick={() => void handleSignIn()}
          disabled={busy}
        >
          {busy ? <span class="spinner" style="width:16px;height:16px;border-width:2px" /> : null}
          Sign in with Google
        </button>
        {error && <p class="error-text">{error}</p>}
      </div>
    </div>
  );
}
