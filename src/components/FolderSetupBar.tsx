import { useRef, useState, type ChangeEvent } from 'react';
import { FolderSearch, RefreshCw, StopCircle, Upload } from 'lucide-react';
import type { DriveFolderMatch, ScopedRootName } from '../types/audit';
import type { ScanProgress } from '../lib/driveClient';

interface FolderSetupBarProps {
  hasToken: boolean;
  isDiscovering: boolean;
  isScanning: boolean;
  discoveryError: string | null;
  scanError: string | null;
  matches: DriveFolderMatch[];
  selectedIds: Record<ScopedRootName, string>;
  manualInputs: Record<ScopedRootName, string>;
  scanProgress: ScanProgress | null;
  onRediscover: () => void;
  onSelectFolder: (root: ScopedRootName, folderId: string) => void;
  onManualChange: (root: ScopedRootName, value: string) => void;
  onStartScan: () => void;
  onCancelScan: () => void;
  onCsvLoaded: (rawText: string, label: string) => void;
  onRequestGoogleSignIn: () => void;
  isSigningIn: boolean;
}

const ROOTS: Array<{ key: ScopedRootName; indexLabel: string; hint: string }> = [
  {
    key: 'ALL CLIENTS',
    indexLabel: '1. ALL CLIENTS',
    hint: 'Client folder → Case folder → Stage/subfolder → File',
  },
  {
    key: 'CONSULTANTS',
    indexLabel: '2. CONSULTANTS',
    hint: 'Consultant folder → Matter/Case folder → Stage/subfolder → File',
  },
];

export function FolderSetupBar({
  hasToken,
  isDiscovering,
  isScanning,
  discoveryError,
  scanError,
  matches,
  selectedIds,
  manualInputs,
  scanProgress,
  onRediscover,
  onSelectFolder,
  onManualChange,
  onStartScan,
  onCancelScan,
  onCsvLoaded,
  onRequestGoogleSignIn,
  isSigningIn,
}: FolderSetupBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showManual, setShowManual] = useState(false);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    if (text.trim()) {
      onCsvLoaded(text, file.name);
    }
    e.target.value = '';
  };

  return (
    <section className="bg-white border border-slate-200 rounded-md p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Scoped folders (read-only)
          </h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Inventory is limited strictly to 2 Google Drive folders: ALL CLIENTS and CONSULTANTS.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt"
            onChange={handleFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Load CSV / TSV</span>
          </button>

          {hasToken ? (
            <>
              <button
                type="button"
                onClick={() => setShowManual((prev) => !prev)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {showManual ? 'Hide folder IDs' : 'Paste folder URL / ID'}
              </button>
              <button
                type="button"
                onClick={onRediscover}
                disabled={isDiscovering || isScanning}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isDiscovering ? 'animate-spin' : ''}`} />
                <span>Find folders</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onRequestGoogleSignIn}
              disabled={isSigningIn}
              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isSigningIn ? 'Connecting…' : 'Connect Google Drive'}
            </button>
          )}
        </div>
      </div>

      {hasToken && (
        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
          {ROOTS.map(({ key, indexLabel, hint }) => {
            const rootMatches = matches.filter((m) => m.targetRoot === key);
            return (
              <div key={key} className="border border-slate-200 rounded-md p-3.5 bg-slate-50/50">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-slate-900">
                    {indexLabel}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {isDiscovering
                      ? 'Searching…'
                      : rootMatches.length > 0
                      ? `${rootMatches.length} match${rootMatches.length === 1 ? '' : 'es'}`
                      : 'No auto-match'}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">{hint}</p>

                {rootMatches.length > 0 && (
                  <select
                    aria-label={`Select Drive folder for ${key}`}
                    value={selectedIds[key]}
                    onChange={(e) => onSelectFolder(key, e.target.value)}
                    disabled={isScanning}
                    className="mt-2.5 w-full text-xs bg-white border border-slate-300 rounded-md px-2.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  >
                    <option value="">Skip this folder</option>
                    {rootMatches.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.sharedDriveName || 'My Drive'})
                      </option>
                    ))}
                  </select>
                )}

                {(showManual || rootMatches.length === 0) && (
                  <input
                    type="text"
                    value={manualInputs[key]}
                    onChange={(e) => onManualChange(key, e.target.value)}
                    disabled={isScanning}
                    placeholder={`Paste Drive folder URL or ID for ${key}`}
                    className="mt-2 w-full font-mono text-xs bg-white border border-slate-300 rounded-md px-2.5 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                )}
              </div>
            );
          })}
        </div>
      )}

      {hasToken && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600 font-mono truncate max-w-2xl">
            {isScanning && scanProgress ? (
              <span>
                Scanning {scanProgress.rootName} · {scanProgress.foldersScanned} folders ·{' '}
                {scanProgress.filesFound} files · {scanProgress.currentPath}
              </span>
            ) : (
              <span>Read-only GET listing only. Zero rename, move, or delete calls.</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isScanning ? (
              <button
                type="button"
                onClick={onCancelScan}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 transition-colors cursor-pointer"
              >
                <StopCircle className="w-3.5 h-3.5" />
                <span>Cancel scan</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onStartScan}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-800 rounded-md hover:bg-teal-900 transition-colors cursor-pointer"
              >
                <FolderSearch className="w-3.5 h-3.5" />
                <span>Run read-only audit</span>
              </button>
            )}
          </div>
        </div>
      )}

      {discoveryError && (
        <p className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
          {discoveryError}
        </p>
      )}
      {scanError && (
        <p className="mt-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-md px-3 py-2">
          {scanError}
        </p>
      )}
    </section>
  );
}
