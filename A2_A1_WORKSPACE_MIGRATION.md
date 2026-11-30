# Admin 2 Railway workspace migration

This package uses the complete Admin 1 Railway frontend workspace (including its full User Management,
Coins & Wallet, Device Security, Gifts, Live, Reels, Agency, and other admin screens) with Admin 2's
existing Railway backend and Firebase web configuration.

Preserved from Admin 2:
- backend/index.ts and its original Firestore database ID
- Firebase web config and Firebase Authentication project
- Admin 2 allowlist / Owner + Sub Admin access logic
- Admin 2 advanced-gifts and extra backend routes
- Railway server runtime and environment-variable setup

Adaptations:
- AuthGate allows only alphamateapp@gmail.com and faiziromeo102@gmail.com.
- AuthGate checks the existing /api/admin/firebase-status endpoint.
- Gift media upload and category calls match Admin 2 backend route shapes.

Deploy by replacing the Admin 2 repository contents with this ZIP and pushing to its existing main branch.
Keep the existing Railway FIREBASE_SERVICE_ACCOUNT_JSON and VITE_RAILWAY_API_URL variables.
