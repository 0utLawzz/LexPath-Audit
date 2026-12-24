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
npm ci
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
4. Configure the `VITE_FIREBASE_*` variables listed in `.env.example` under **Project Settings → Environment Variables** (`firebase-applet-config.json` is gitignored so secret scanners do not flag committed keys).
5. **Required for Google Sign-In**: Open Firebase Console → **Authentication → Settings → Authorized domains** and add your deployed Vercel domain (e.g., `your-project.vercel.app`) and any custom domain.
6. **Recommended API key hardening**: In Google Cloud Console → **APIs & Services → Credentials**, restrict your Firebase browser API key to your HTTP referrers (`*.vercel.app`, your custom domain, and `music-midi-projec.firebaseapp.com`) and only the required Firebase Auth APIs.
7. Deploy.

> Note: `vercel.json` sets `Cross-Origin-Opener-Policy: same-origin-allow-popups` so Google Sign-In popups work cleanly in production browsers.

## Secret-Scanning Note

Firebase Web `apiKey` values are client-side project identifiers rather than private server secrets, but GitHub secret scanning flags any committed `AIza...` string. `firebase-applet-config.json` is now gitignored so future commits stay clean. If it was previously pushed in an earlier commit, remove it from tracking with `git rm --cached firebase-applet-config.json`, restrict or rotate the key in Google Cloud Console, and close the alert in GitHub.

## Changelog

See [CHANGELOG.md](./CHANGELOG.md) for a log of every change.


## Brandex standalone release

LexPath is a read-only audit utility, separate from Workflow (document generation), Database (case history) and Ledger (payments). The common case reference is the linking key. Export audit results for review; do not synchronize or overwrite other applications automatically.

Confirmed naming example:
- Case folder: `787-001 Name 656656 C4`
- File: `787-001 Name C4 - TM-1.pdf`

The TM number belongs in the case folder, not the filename. Unknown or conflicting names require review. The browser audit worker needs no server, worker URL or separate environment variables. Only the six existing Firebase web-app settings are needed for direct Google Drive sign-in; CSV/TSV imports work offline without Firebase setup. Configure the existing authorized Firebase project and restricted browser API key, not credentials from another app. Production comes only after a read-only authenticated scan verifies access.

Run `npm test` before release.
