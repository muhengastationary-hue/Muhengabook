<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# MuhengaBook

MuhengaBook is a Vite + React business management app for sales, inventory, purchases, customers, suppliers, reporting, and cloud sync.

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Create `.env.local` from `.env.example`
3. Set your Firebase and optional Gemini keys in `.env.local`
3. Run the app:
   `npm run dev`

## Deploy to Render

Render static sites are a good fit for this app because the project builds to `dist/` and uses client-side routing.

This repo includes [render.yaml](render.yaml), which configures:
- Render `Static Site`
- build command: `npm install && npm run build`
- publish directory: `dist`
- SPA rewrite: `/* -> /index.html`

### Steps

1. Push this repo to GitHub or GitLab
2. In Render, click `New` -> `Blueprint`
3. Connect your repo
4. Render will detect `render.yaml`
5. Add these environment variables in Render before deploy:
   - `VITE_FIREBASE_API_KEY`
   - `VITE_FIREBASE_AUTH_DOMAIN`
   - `VITE_FIREBASE_PROJECT_ID`
   - `VITE_FIREBASE_STORAGE_BUCKET`
   - `VITE_FIREBASE_MESSAGING_SENDER_ID`
   - `VITE_FIREBASE_APP_ID`
   - `VITE_FIREBASE_FIRESTORE_DATABASE_ID`
   - `GEMINI_API_KEY` if you use Gemini features
6. Start the deploy

### Important Firebase note

After Render gives you a URL like:

`https://muhengabook.onrender.com`

add its hostname to Firebase:

`Firebase Console -> Authentication -> Settings -> Authorized domains`

Add:
- `muhengabook.onrender.com`

If Render gives you a different service name, add that exact hostname instead.
