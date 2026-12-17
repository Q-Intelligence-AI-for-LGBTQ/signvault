<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/17d15b35-e996-4033-98f2-4c9b21d387c7

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Copy [.env.example](.env.example) to `.env.local` and set `GEMINI_API_KEY`. The Microsoft Entra tenant ID is configured in [src/lib/firebase.ts](src/lib/firebase.ts); set `VITE_FIREBASE_MICROSOFT_TENANT_ID` only to override it. The Firebase web app configuration is in [src/firebase.js](src/firebase.js); set `VITE_FIREBASE_DATABASE_ID` only when using a non-default Firestore database.
3. In Firebase Console, enable Google and Microsoft under **Authentication → Sign-in method**, and add the app's host to **Authorized domains**. Microsoft also requires a single-tenant Entra app registration and its client ID and secret in Firebase; never put the secret in this app's source.
4. Run the app:
   `npm run dev`
