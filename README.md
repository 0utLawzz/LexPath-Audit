# LexPath Audit

Read-only Google Drive and CSV/TSV naming audit workspace scoped strictly to two folders:

1. `ALL CLIENTS`
2. `CONSULTANTS`

Nothing is ever renamed, moved, or deleted. All Google Drive access uses the read-only `https://www.googleapis.com/auth/drive.readonly` scope with OAuth access tokens kept strictly in memory.

## Deliverables

- **Inventory tree**: `Root (ALL CLIENTS / CONSULTANTS) → Client/Consultant → Case → Stage/Subfolder → File`
- **1. Naming rules**: Recurring filename variations grouped with **Unique** vs **Raw** counts (repeated copies count once), official-document priority over majority patterns, concrete before → after examples, and an unseen **~30% holdout sample check**
- **2. Preview table**: `Current Path`, `Proposed Filename`, `Rule Used`, `Evidence`, and `Status`, with targeted read-only content inspection triggered only for ambiguous Drive files
- **3. Exceptions & collisions**: Duplicate-name collisions, case/TM conflicts, missing identifiers marked `Review`, generic filenames, collapsed copies, and out-of-scope paths
- **Exports**: CSV, TSV, Markdown, and JSON reports

## Local Development

```bash
npm install
npm run dev
```

Run typecheck and production build locally:

```bash
npm run lint
npm run build
```

## Deploy to Vercel

1. Push this repository to GitHub (always confirm before pushing).
2. In [Vercel](https://vercel.com), click **Add New → Project** and import your GitHub repository.
3. Vercel automatically reads `vercel.json`:
   - Framework Preset: `Vite`
   - Build Command: `npm run build`
   - Output Directory: `dist`
4. *(Optional)* Configure the `VITE_FIREBASE_*` variables listed in `.env.example` under **Project Settings → Environment Variables** if overriding `firebase-applet-config.json`.
5. **Required for Google Sign-In**: Open Firebase Console → **Authentication → Settings → Authorized domains** and add your deployed Vercel domain (e.g., `your-project.vercel.app`) and any custom domain.
6. Deploy.

> Note: `vercel.json` sets `Cross-Origin-Opener-Policy: same-origin-allow-popups` so Google Sign-In popups work cleanly in production browsers.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for a log of every change.
