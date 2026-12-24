# Changelog

All notable changes to **LexPath Audit** are recorded here.

## [1.1.2] — 2026-12-24

- Fix Vite / esbuild dependency resolution; use Node 24 and the npm lockfile for reproducible CI/deployment.
- Run naming analysis in a dedicated browser worker and bound Drive request waits.
- Recognize Brandex case folders and propose filenames using the case reference, mark, class, and document type, omitting the TM number from the filename.
- Preserve uncertain/conflicting filenames for review; never rename or modify Drive records.
- Add regression tests for naming, pagination, conflict review and a 5,000-path synthetic audit.

## [1.1.1] — 2026-12-22

### Security & Changed
- **GitHub secret-scanning remediation** (`.gitignore`, `src/lib/firebaseAuth.ts`, `.env.example`, `README.md`):
  - Added `firebase-applet-config.json` to `.gitignore` so no `AIza...` key is committed in future pushes.
  - Replaced the static `firebase-applet-config.json` import in `src/lib/firebaseAuth.ts` with an optional Vite glob fallback paired with `VITE_FIREBASE_*` environment variables, preventing CI/Vercel build breaks when the local config file is absent and avoiding runtime crashes if unconfigured.
  - Updated `.env.example` and `README.md` with Vercel environment variable setup, Google Cloud Console API key HTTP referrer restriction steps, and `git rm --cached` instructions for closing the existing alert.

## [1.1.0] — 2026-12-22

### Added
- **Vercel deployment config** (`vercel.json`): Vite build/output settings, SPA rewrite rules excluding static assets, asset cache headers, security headers, and `Cross-Origin-Opener-Policy: same-origin-allow-popups` for Google Sign-In popups on production domains.
- **GitHub Actions CI** (`.github/workflows/ci.yml`): Automated `tsc --noEmit` typecheck and `vite build` verification on pushes and pull requests to `main`/`master`.
- **Repository documentation** (`README.md`): Setup instructions, local commands, Vercel deployment checklist (including Firebase Authorized Domains), and GitHub push confirmation notice.

### Changed
- **Optional Vercel Firebase env overrides** (`src/lib/firebaseAuth.ts`, `.env.example`): Supports `VITE_FIREBASE_*` environment variables with automatic fallback to `firebase-applet-config.json`.
- **Repository hygiene** (`.gitignore`, `package.json`): Ignored `.vercel/`, `dist-ssr/`, `*.local`, and `*.tsbuildinfo`; set package name to `lexpath-audit`, version `1.0.0`, and Node `>=20` engine requirement.

## [1.0.0] — 2026-12-22

### Added
- **Read-only Google Drive integration** (`https://www.googleapis.com/auth/drive.readonly`) via Firebase Auth with strictly in-memory OAuth token caching (`src/lib/firebaseAuth.ts`, `src/lib/driveClient.ts`). Zero write, rename, move, or delete requests exist.
- **2-folder audit scope**: Auto-discovery and manual URL/ID selection limited specifically to `1. ALL CLIENTS` and `2. CONSULTANTS` across My Drive and Shared Drives (`src/components/FolderSetupBar.tsx`, `src/lib/driveClient.ts`).
- **CSV / TSV full-path parser**: Local browser-side RFC 4180 parser classifying rows under `ALL CLIENTS`, `CONSULTANTS`, or `OUT_OF_SCOPE` (`src/lib/pathParser.ts`).
- **Naming audit engine** (`src/lib/auditEngine.ts`):
  - Hierarchy inventory (`Root → Client/Consultant → Case → Stage/Subfolder → File`).
  - Evidence-backed extraction for client/consultant code, case number, TM number, trademark name, stage, document type, ISO date, and official-record markers.
  - Copy deduplication so repeated copies count once in pattern frequency calculations.
  - Official document and verified case reference priority over majority patterns.
  - Deterministic 70/30 Discovery vs Holdout sample validation with re-runnable seed.
  - Conflict and missing-field detection marked `Review` (never guesses or merges different cases).
  - Duplicate-name collision detection within target parent folders.
  - Export tools for CSV, TSV, Markdown, and JSON reports.
- **Targeted read-only content inspection**: Inspects Google Docs/Sheets/Slides exports, plain-text files, and PDF header byte ranges strictly when triggered to resolve a specific ambiguity.
- **Core deliverable views**: `InventoryView`, `RulesView`, `PreviewTableView`, and `ExceptionsView` (`src/components/`).
- **Signed-out connect screen**: Official Google Sign-In button, generated logo mark and social preview banner, strict 2-folder scope explanation, and offline CSV/TSV path dropzone (`src/components/SignedOutScreen.tsx`).
- **SEO & social metadata**: Generated app icon (`app_icon_1797989985913.jpg`) and social preview banner (`social_preview_1797989986054.jpg`), favicon, OpenGraph tags, Twitter/X card meta tags, JSON-LD `WebApplication` schema (`index.html`, `metadata.json`).
- **Feature posts & X credit**: Ready-to-copy X posts summarizing read-only audit features plus footer credit to X (`src/components/SocialAndFooter.tsx`).
