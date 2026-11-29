# Alpha Mate Admin 2 — Railway deployment

1. Push the contents of this ZIP to the separate Admin 2 GitHub repository (repository root must contain package.json and server.mjs).
2. Railway should deploy the `main` branch with build command `npm run build` and start command `npm start`.
3. Add Railway variable `FIREBASE_SERVICE_ACCOUNT_JSON` with the Firebase service-account JSON for the existing Alpha Mate Firebase project. Do not commit this key to GitHub.
4. In Firebase Console → Authentication → Settings → Authorized domains, add:
   - `admin2.alphamate.app`
   - `alphametesuper-admin-production.up.railway.app`
5. Enable Email/Password and Google providers in Firebase Authentication. Configure the Google provider with the existing Firebase project's OAuth setup.
6. Password reset uses Firebase's built-in email reset link. Add/keep both domains in Firebase authorized domains.
7. Both attached Railway domains point to the same service and therefore use the same login and API.

## Allowed Admin 2 accounts
- alphamateapp@gmail.com (Owner)
- faiziromeo102@gmail.com (Sub Admin)

The allowlist is enforced in the frontend and backend. The Sub Admin's Firestore `admin_access` permissions remain managed by the existing Admin 2 access logic. Existing Firestore database ID and management modules are preserved.

## Login
- Email + password account creation/sign-in
- Remember Me (Firebase browser persistence)
- Continue with Google
- Forgot Password sends Firebase password-reset link

The Firebase web config is public client configuration; the private service-account JSON must remain only in Railway Variables.
