// Real values go in apps/web/.env.development (gitignored).
// See apps/web/.env.example for the required variable names.
export const firebaseConfig = {
  apiKey:            import.meta.env["VITE_FIREBASE_API_KEY"]            as string,
  authDomain:        import.meta.env["VITE_FIREBASE_AUTH_DOMAIN"]        as string,
  projectId:         import.meta.env["VITE_FIREBASE_PROJECT_ID"]         as string,
  storageBucket:     import.meta.env["VITE_FIREBASE_STORAGE_BUCKET"]     as string,
  messagingSenderId: import.meta.env["VITE_FIREBASE_MESSAGING_SENDER_ID"] as string,
  appId:             import.meta.env["VITE_FIREBASE_APP_ID"]             as string,
};
