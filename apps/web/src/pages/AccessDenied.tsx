import { signOut } from "firebase/auth";
import { auth } from "../firebase";

export function AccessDenied() {
  return (
    <div class="page">
      <div class="card" style="text-align:center;max-width:480px">
        <h2>Access restricted</h2>
        <p>
          This builder is invite-only. If you were invited, make sure you're signing in
          with the correct Google account.
        </p>
        <button
          class="btn btn-ghost"
          onClick={() => void signOut(auth)}
        >
          Sign out
        </button>
      </div>
    </div>
  );
}
