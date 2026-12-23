import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { FileSpreadsheet, FolderSearch, ShieldCheck, Upload } from 'lucide-react';
import { SocialAndFooter } from './SocialAndFooter';

interface SignedOutScreenProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
  onCsvLoaded: (rawText: string, label: string) => void;
}

const APP_ICON_URL = '/src/assets/images/app_icon_1797989985913.jpg';
const SOCIAL_PREVIEW_URL = '/src/assets/images/social_preview_1797989986054.jpg';

export function SignedOutScreen({
  onSignIn,
  isSigningIn,
  notice,
  onCsvLoaded,
}: SignedOutScreenProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pasteValue, setPasteValue] = useState('');
  const [csvError, setCsvError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFile = async (file: File) => {
    setCsvError(null);
    if (file.size > 12 * 1024 * 1024) {
      setCsvError('File exceeds 12 MB limit. Split large exports or scan Google Drive directly.');
      return;
    }
    try {
      const text = await file.text();
      if (!text.trim()) {
        setCsvError('Selected file is empty.');
        return;
      }
      onCsvLoaded(text, file.name);
    } catch {
      setCsvError('Could not read the selected file. Please verify it is UTF-8 CSV or TSV.');
    }
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFile(file);
  };

  const handlePasteSubmit = () => {
    setCsvError(null);
    if (!pasteValue.trim()) {
      setCsvError('Paste one or more CSV/TSV lines containing full folder paths.');
      return;
    }
    onCsvLoaded(pasteValue, 'Pasted path list');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Top Bar Contract: 3 zones */}
      <header className="w-full border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            LexPath Audit
          </a>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#connect" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Scope
            </a>
            <a href="#deliverables" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Deliverables
            </a>
            <a href="#csv-input" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              CSV / TSV
            </a>
            <a href="#feature-posts" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Feature Posts
            </a>
          </nav>
          <button
            type="button"
            onClick={onSignIn}
            disabled={isSigningIn}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isSigningIn ? 'Connecting…' : 'Connect Drive'}
          </button>
        </div>
      </header>

      <main id="top" className="flex-1 w-full max-w-7xl mx-auto px-6 py-12 lg:py-16">
        {/* Hero Split */}
        <section id="connect" className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between">
            <div>
              <div className="flex items-center gap-3 mb-6">
                <img
                  src={APP_ICON_URL}
                  alt="LexPath Audit geometric emblem"
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-md object-cover border border-slate-200 shrink-0"
                />
                <div className="text-xs text-slate-600">
                  <span>Read-only Google Drive access</span>
                  <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
                  <span>2 scoped folders only</span>
                </div>
              </div>

              <h1 className="font-display text-4xl lg:text-[46px] font-bold leading-[1.1] tracking-tight text-slate-900 max-w-xl [text-wrap:balance]">
                Read-only naming audit for ALL CLIENTS and CONSULTANTS
              </h1>

              <p className="mt-5 text-[15px] leading-relaxed text-slate-600 max-w-[60ch]">
                Connect Google Drive with strictly read-only permission to inventory{' '}
                <strong className="font-semibold text-slate-900">1. ALL CLIENTS</strong> and{' '}
                <strong className="font-semibold text-slate-900">2. CONSULTANTS</strong>, extract
                case and trademark references, group recurring filename patterns without
                double-counting copies, and catch collisions before any file is ever touched.
              </p>

              {/* Scoped 2-folder list */}
              <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
                <div className="border border-slate-200 bg-white rounded-md p-4">
                  <div className="text-xs font-medium text-teal-800">Folder 1</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
                    ALL CLIENTS
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Client → Case → Stage → File trademark and official filing hierarchy
                  </p>
                </div>
                <div className="border border-slate-200 bg-white rounded-md p-4">
                  <div className="text-xs font-medium text-teal-800">Folder 2</div>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900">
                    CONSULTANTS
                  </div>
                  <p className="mt-1 text-xs text-slate-600">
                    Consultant → Matter → Stage → File deliverables, agreements, and reports
                  </p>
                </div>
              </div>

              {/* Official Sign in with Google button */}
              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={onSignIn}
                  disabled={isSigningIn}
                  className="gsi-material-button"
                >
                  <div className="gsi-material-button-state" />
                  <div className="gsi-material-button-content-wrapper">
                    <div className="gsi-material-button-icon">
                      <svg
                        version="1.1"
                        xmlns="http://www.w3.org/2000/svg"
                        viewBox="0 0 48 48"
                        className="block w-[18px] h-[18px]"
                        aria-hidden="true"
                      >
                        <path
                          fill="#EA4335"
                          d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                        />
                        <path
                          fill="#4285F4"
                          d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                        />
                        <path
                          fill="#34A853"
                          d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                        />
                        <path fill="none" d="M0 0h48v48H0z" />
                      </svg>
                    </div>
                    <span className="gsi-material-button-contents">
                      {isSigningIn ? 'Signing in…' : 'Sign in with Google'}
                    </span>
                  </div>
                </button>

                <span className="text-xs text-slate-500">
                  Access is read-only. Nothing is renamed, moved, or deleted.
                </span>
              </div>

              {notice && (
                <p className="mt-4 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-4 py-2.5 max-w-xl">
                  {notice}
                </p>
              )}
            </div>
          </div>

          {/* Right visual panel */}
          <div className="lg:col-span-6 flex">
            <div className="relative w-full overflow-hidden rounded-md border border-slate-200 bg-white min-h-[280px] flex flex-col">
              <div className="relative flex-1 bg-slate-100 overflow-hidden">
                <img
                  src={SOCIAL_PREVIEW_URL}
                  alt="Structured folder hierarchy across ALL CLIENTS and CONSULTANTS"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="border-t border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-3 bg-white">
                <div className="flex items-center gap-2 text-xs text-slate-700 font-medium">
                  <ShieldCheck className="w-4 h-4 text-teal-700 shrink-0" />
                  <span>Read-only inventory &amp; evidence-first rules</span>
                </div>
                <div className="text-xs text-slate-500 font-mono">
                  drive.readonly
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Deliverables overview strip */}
        <section
          id="deliverables"
          className="mt-14 pt-10 border-t border-slate-200 grid grid-cols-1 md:grid-cols-4 gap-6"
        >
          <div>
            <div className="text-xs font-medium text-slate-500">01. Inventory</div>
            <h2 className="mt-1 font-display text-base font-semibold text-slate-900">
              Client → Case → Stage → File
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Scans names and paths first. File contents are read only on demand to resolve a
              specific ambiguity.
            </p>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">02. Naming rules</div>
            <h2 className="mt-1 font-display text-base font-semibold text-slate-900">
              Deduplicated patterns &amp; examples
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Repeated copies count once. Official filings and verified case refs take priority
              over majority patterns.
            </p>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">03. Preview table</div>
            <h2 className="mt-1 font-display text-base font-semibold text-slate-900">
              Evidence-backed proposals
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Current path, proposed filename, rule ID, and supporting evidence. Missing or
              conflicting values are marked Review.
            </p>
          </div>
          <div>
            <div className="text-xs font-medium text-slate-500">04. Validation &amp; collisions</div>
            <h2 className="mt-1 font-display text-base font-semibold text-slate-900">
              Holdout check &amp; duplicates
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
              Tests derived rules against an unseen 30% holdout sample of cases and flags any
              duplicate-name collisions.
            </p>
          </div>
        </section>

        {/* Real CSV / TSV Upload Option (no fake seeded data) */}
        <section
          id="csv-input"
          className="mt-14 pt-10 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start"
        >
          <div className="lg:col-span-4">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
              <FileSpreadsheet className="w-4 h-4 text-slate-700" />
              <span>Offline option</span>
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900">
              Audit a CSV or TSV of full paths
            </h2>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Already exported a path inventory? Upload a CSV/TSV file or paste full paths below.
              Rows under <span className="font-mono text-slate-900">ALL CLIENTS</span> and{' '}
              <span className="font-mono text-slate-900">CONSULTANTS</span> are audited; paths
              outside those 2 folders are listed separately as out-of-scope.
            </p>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-md p-6">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`border border-dashed rounded-md p-6 text-center transition-colors ${
                isDragging ? 'border-teal-700 bg-teal-50/40' : 'border-slate-300 bg-slate-50/60'
              }`}
            >
              <Upload className="w-5 h-5 mx-auto text-slate-600" />
              <p className="mt-2 text-sm font-medium text-slate-900">
                Drop a CSV or TSV file of full paths here
              </p>
              <p className="mt-1 text-xs text-slate-500">
                Supports single-column path lists or headers like full_path, filename, md5, size
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,.txt"
                onChange={handleInputChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 px-4 py-2 text-xs font-semibold text-slate-900 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Choose CSV / TSV file
              </button>
            </div>

            <div className="mt-5">
              <label
                htmlFor="paste-paths"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Or paste full paths (one per line, or tab/comma-separated)
              </label>
              <textarea
                id="paste-paths"
                rows={4}
                value={pasteValue}
                onChange={(e) => setPasteValue(e.target.value)}
                placeholder={'ALL CLIENTS/...\nCONSULTANTS/...'}
                className="w-full font-mono text-xs bg-white border border-slate-300 rounded-md px-3 py-2.5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
              />
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <FolderSearch className="w-3.5 h-3.5" />
                  <span>Processed locally in your browser. Nothing is uploaded.</span>
                </div>
                <button
                  type="button"
                  onClick={handlePasteSubmit}
                  className="px-4 py-2 text-xs font-semibold text-white bg-teal-800 rounded-md hover:bg-teal-900 transition-colors cursor-pointer"
                >
                  Run Path Audit
                </button>
              </div>
              {csvError && (
                <p className="mt-2.5 text-xs text-red-700 font-medium">{csvError}</p>
              )}
            </div>
          </div>
        </section>

        <SocialAndFooter />
      </main>
    </div>
  );
}
