// Firebase Admin is used for Authentication only (verifying ID tokens, managing
// staff accounts). App data lives in Supabase; see src/lib/db/docstore.ts.
import { initializeApp, getApps, cert, App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";

let app: App | undefined;

// Initialize Firebase Admin (server-side only)
if (getApps().length === 0) {
  try {
    const privateKey = process.env.FIREBASE_PRIVATE_KEY
      ? process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n")
      : undefined;

    if (!privateKey || !process.env.FIREBASE_PROJECT_ID || !process.env.FIREBASE_CLIENT_EMAIL) {
      console.warn("[Firebase Admin] Missing required environment variables. Server-side auth checks will be disabled.");
    } else {
      app = initializeApp({
        credential: cert({
          projectId: process.env.FIREBASE_PROJECT_ID,
          clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
          privateKey: privateKey,
        }),
      });
      console.log("[Firebase Admin] Initialized successfully");
    }
  } catch (error) {
    console.error("[Firebase Admin] Initialization error:", error);
    console.error("[Firebase Admin] Server-side auth checks will fail without proper initialization.");
  }
} else {
  app = getApps()[0];
  console.log("[Firebase Admin] Using existing app");
}

// Export services
export const adminAuth = app ? getAuth(app) : null;

export default app;
