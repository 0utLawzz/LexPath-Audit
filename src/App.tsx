import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type User } from 'firebase/auth';
import { Download, Loader2, LogOut } from 'lucide-react';
import {
  clearAccessToken,
  getAccessToken,
  googleSignIn,
  initAuth,
  logout,
} from './lib/firebaseAuth';
import {
  DriveAuthError,
  extractDriveFolderId,
  findScopedFolders,
  getFolderMetadata,
  inspectDriveFileContent,
  scanScopedDriveFolders,
  type ScanProgress,
} from './lib/driveClient';
import { parsePathsInput } from './lib/pathParser';
import {
  exportAuditAsMarkdown,
  exportPreviewAsCsv,
  exportPreviewAsTsv,
  triggerFileDownload,
} from './lib/auditEngine';
import type {
  AuditReport,
  AuditedFileRecord,
  ContentInspectionResult,
  DriveFolderMatch,
  RawInventoryItem,
  ScopedRootName,
  SourceMode,
} from './types/audit';
import { SignedOutScreen } from './components/SignedOutScreen';
import { FolderSetupBar } from './components/FolderSetupBar';
import { InventoryView } from './components/InventoryView';
import { RulesView } from './components/RulesView';
import { PreviewTableView } from './components/PreviewTableView';
import { ExceptionsView } from './components/ExceptionsView';
import { SocialAndFooter } from './components/SocialAndFooter';

type WorkspaceTab = 'inventory' | 'rules' | 'preview' | 'exceptions';

export default function App() {
  // Auth state (gated strictly per workspace-integration skill)
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  // Scoped 2-folder Drive discovery state (1. ALL CLIENTS, 2. CONSULTANTS)
  const [matches, setMatches] = useState<DriveFolderMatch[]>([]);
  const [selectedIds, setSelectedIds] = useState<Record<ScopedRootName, string>>({
    'ALL CLIENTS': '',
    CONSULTANTS: '',
  });
  const [manualInputs, setManualInputs] = useState<Record<ScopedRootName, string>>({
    'ALL CLIENTS': '',
    CONSULTANTS: '',
  });
  const [isDiscovering, setIsDiscovering] = useState(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);

  // Scan state
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [truncatedNotice, setTruncatedNotice] = useState<string | null>(null);
  const scanAbortRef = useRef<AbortController | null>(null);

  // Inventory & Audit state
  const [rawItems, setRawItems] = useState<RawInventoryItem[]>([]);
  const [sourceMode, setSourceMode] = useState<SourceMode>('drive');
  const [sourceLabel, setSourceLabel] = useState('');
  const [inspections, setInspections] = useState<Record<string, ContentInspectionResult>>({});
  const [splitSeed, setSplitSeed] = useState(42);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('rules');
  const [selectedRecordId, setSelectedRecordId] = useState<string | null>(null);
  const [inspectingId, setInspectingId] = useState<string | null>(null);
  const [isBatchInspecting, setIsBatchInspecting] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

  const handleAuthExpired = useCallback((message: string) => {
    clearAccessToken();
    setToken(null);
    setUser(null);
    setNeedsAuth(true);
    setAuthNotice(message);
  }, []);

  const discoverFolders = useCallback(
    async (accessToken: string) => {
      setIsDiscovering(true);
      setDiscoveryError(null);
      try {
        const found = await findScopedFolders(accessToken);
        setMatches(found);

        const nextSelected: Record<ScopedRootName, string> = {
          'ALL CLIENTS': '',
          CONSULTANTS: '',
        };
        for (const root of ['ALL CLIENTS', 'CONSULTANTS'] as ScopedRootName[]) {
          const exact = found.find(
            (m) => m.targetRoot === root && m.name.trim().toUpperCase() === root
          );
          const fallback = found.find((m) => m.targetRoot === root);
          nextSelected[root] = exact?.id || fallback?.id || '';
        }
        setSelectedIds(nextSelected);

        if (found.length === 0) {
          setDiscoveryError(
            'Could not auto-find folders named ALL CLIENTS or CONSULTANTS. Paste their Google Drive folder URLs or IDs below.'
          );
        }
      } catch (err) {
        if (err instanceof DriveAuthError) {
          handleAuthExpired(err.message);
          return;
        }
        setDiscoveryError(
          err instanceof Error
            ? err.message
            : 'Unable to search Drive for ALL CLIENTS and CONSULTANTS.'
        );
      } finally {
        setIsDiscovering(false);
      }
    },
    [handleAuthExpired]
  );

  useEffect(() => {
    const unsubscribe = initAuth(
      (signedInUser, accessToken) => {
        setUser(signedInUser);
        setToken(accessToken);
        setNeedsAuth(false);
        setIsCheckingAuth(false);
        void discoverFolders(accessToken);
      },
      () => {
        setUser(null);
        setToken(null);
        setNeedsAuth(true);
        setIsCheckingAuth(false);
      }
    );
    return unsubscribe;
  }, [discoverFolders]);

  const handleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const result = await googleSignIn();
      setUser(result.user);
      setToken(result.accessToken);
      setNeedsAuth(false);
      await discoverFolders(result.accessToken);
    } catch (err) {
      const message =
        err instanceof Error && err.message.includes('VITE_FIREBASE_')
          ? err.message
          : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.';
      setAuthNotice(message);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    scanAbortRef.current?.abort();
    await logout();
    setUser(null);
    setToken(null);
    setMatches([]);
    setSelectedIds({ 'ALL CLIENTS': '', CONSULTANTS: '' });
    setNeedsAuth(true);
  };

  const handleCsvLoaded = (rawText: string, label: string) => {
    const parsed = parsePathsInput(rawText);
    if (parsed.items.length === 0) {
      setScanError('No valid file paths were found in the CSV/TSV input.');
      return;
    }
    setScanError(null);
    setTruncatedNotice(null);
    setInspections({});
    setSelectedRecordId(null);
    setRawItems(parsed.items);
    setSourceMode('csv');
    setSourceLabel(`${label} (${parsed.detectedFormat})`);
    setActiveTab('rules');
  };

  const handleStartDriveScan = async () => {
    const accessToken = getAccessToken() || token;
    if (!accessToken) {
      handleAuthExpired('Please connect Google Drive before scanning.');
      return;
    }

    setScanError(null);
    setTruncatedNotice(null);

    const controller = new AbortController();
    scanAbortRef.current = controller;
    setIsScanning(true);

    try {
      const targets: Array<{ folder: DriveFolderMatch; targetRoot: ScopedRootName }> = [];

      for (const root of ['ALL CLIENTS', 'CONSULTANTS'] as ScopedRootName[]) {
        const manualId = extractDriveFolderId(manualInputs[root]);
        if (manualId) {
          const meta = await getFolderMetadata(manualId, root, accessToken, controller.signal);
          targets.push({ folder: meta, targetRoot: root });
        } else if (selectedIds[root]) {
          const found = matches.find((m) => m.id === selectedIds[root]);
          if (found) {
            targets.push({ folder: found, targetRoot: root });
          }
        }
      }

      if (targets.length === 0) {
        setScanError(
          'Select or paste at least one folder ID for ALL CLIENTS or CONSULTANTS before starting the audit.'
        );
        return;
      }

      const result = await scanScopedDriveFolders(targets, accessToken, {
        maxFiles: 5000,
        signal: controller.signal,
        onProgress: (p) => setScanProgress(p),
      });

      setRawItems(result.items);
      setInspections({});
      setSelectedRecordId(null);
      setSourceMode('drive');
      setSourceLabel(
        `Google Drive (${targets.map((t) => t.targetRoot).join(' + ')} · ${result.scannedFolderCount} folders)`
      );
      if (result.truncated) {
        setTruncatedNotice(
          'Scan capped at 5,000 files for browser responsiveness. Audit one root folder at a time or export a CSV/TSV path list for larger drives.'
        );
      }
      setActiveTab('rules');
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleAuthExpired(err.message);
        return;
      }
      if (err instanceof DOMException && err.name === 'AbortError') {
        setScanError('Scan cancelled. Partial results were not applied.');
      } else {
        setScanError(err instanceof Error ? err.message : 'Google Drive scan failed.');
      }
    } finally {
      setIsScanning(false);
      setScanProgress(null);
      scanAbortRef.current = null;
    }
  };

  const [report, setReport] = useState<AuditReport | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);
  useEffect(() => {
    setReport(null);
    if (rawItems.length === 0) {
      setIsAuditing(false);
      return;
    }
    setIsAuditing(true);
    const worker = new Worker(new URL('./lib/auditWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<{ report?: AuditReport; error?: string }>) => {
      if (event.data.report) setReport(event.data.report);
      else setScanError(event.data.error || 'Naming audit failed.');
      setIsAuditing(false);
    };
    worker.onerror = () => {
      setScanError('Naming audit worker failed. Please retry with a smaller path list.');
      setIsAuditing(false);
    };
    worker.postMessage({ rawItems, options: { sourceMode, sourceLabel, splitSeed, inspections } });
    return () => worker.terminate();
  }, [rawItems, sourceMode, sourceLabel, splitSeed, inspections]);

  const selectedRecord: AuditedFileRecord | null = useMemo(() => {
    if (!report || !selectedRecordId) return null;
    return report.records.find((r) => r.item.id === selectedRecordId) || null;
  }, [report, selectedRecordId]);

  const handleInspectContent = async (record: AuditedFileRecord) => {
    const accessToken = getAccessToken() || token;
    if (!accessToken) {
      handleAuthExpired('Session expired. Sign in again to read ambiguous file contents.');
      return;
    }
    setInspectingId(record.item.id);
    try {
      const result = await inspectDriveFileContent(record.item, accessToken);
      setInspections((prev) => ({
        ...prev,
        [record.item.id]: result,
      }));
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleAuthExpired(err.message);
        return;
      }
      setScanError(
        err instanceof Error ? err.message : 'Could not inspect file content read-only.'
      );
    } finally {
      setInspectingId(null);
    }
  };

  const handleInspectAmbiguousBatch = async () => {
    if (!report) return;
    const accessToken = getAccessToken() || token;
    if (!accessToken) {
      handleAuthExpired('Session expired. Sign in again to read ambiguous file contents.');
      return;
    }
    const candidates = report.records
      .filter((r) => r.canInspectContent && !r.inspection)
      .slice(0, 12);
    if (candidates.length === 0) return;

    setIsBatchInspecting(true);
    try {
      for (const rec of candidates) {
        const result = await inspectDriveFileContent(rec.item, accessToken);
        setInspections((prev) => ({
          ...prev,
          [rec.item.id]: result,
        }));
      }
    } catch (err) {
      if (err instanceof DriveAuthError) {
        handleAuthExpired(err.message);
      }
    } finally {
      setIsBatchInspecting(false);
    }
  };

  const handleExport = (format: 'csv' | 'tsv' | 'md' | 'json') => {
    if (!report) return;
    const stamp = new Date().toISOString().slice(0, 10);
    setShowExportMenu(false);
    if (format === 'csv') {
      triggerFileDownload(
        `lexpath-naming-audit-${stamp}.csv`,
        exportPreviewAsCsv(report),
        'text/csv;charset=utf-8'
      );
    } else if (format === 'tsv') {
      triggerFileDownload(
        `lexpath-naming-audit-${stamp}.tsv`,
        exportPreviewAsTsv(report),
        'text/tab-separated-values;charset=utf-8'
      );
    } else if (format === 'md') {
      triggerFileDownload(
        `lexpath-naming-audit-${stamp}.md`,
        exportAuditAsMarkdown(report),
        'text/markdown;charset=utf-8'
      );
    } else {
      triggerFileDownload(
        `lexpath-naming-audit-${stamp}.json`,
        JSON.stringify(report, null, 2),
        'application/json;charset=utf-8'
      );
    }
  };

  if (isCheckingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F8FAFC] text-slate-600">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-teal-800" />
          <span>Checking session…</span>
        </div>
      </div>
    );
  }

  // Gate Drive access behind sign-in, while still allowing offline CSV/TSV auditing directly.
  if (needsAuth && rawItems.length === 0) {
    return (
      <SignedOutScreen
        onSignIn={handleSignIn}
        isSigningIn={isSigningIn}
        notice={authNotice}
        onCsvLoaded={handleCsvLoaded}
      />
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC] text-[#0F172A]">
      {/* Authenticated Top Bar */}
      <header className="w-full border-b border-slate-200 bg-white sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#workspace-top"
            className="text-lg font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            LexPath Audit
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            {(
              [
                { id: 'inventory', label: 'Inventory' },
                { id: 'rules', label: 'Naming Rules' },
                { id: 'preview', label: 'Preview Table' },
                { id: 'exceptions', label: 'Exceptions' },
              ] as Array<{ id: WorkspaceTab; label: string }>
            ).map((nav) => (
              <button
                key={nav.id}
                type="button"
                onClick={() => setActiveTab(nav.id)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === nav.id
                    ? 'text-slate-900 font-semibold underline underline-offset-8 decoration-teal-700 decoration-2'
                    : 'hover:text-slate-900'
                }`}
              >
                {nav.label}
              </button>
            ))}
          </nav>

          <div className="relative flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowExportMenu((prev) => !prev)}
              disabled={!report}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export report</span>
            </button>

            {showExportMenu && report && (
              <div
                className="absolute right-0 top-11 w-48 bg-white border border-slate-200 rounded-md shadow-md py-1 z-30"
                onMouseLeave={() => setShowExportMenu(false)}
              >
                <button
                  type="button"
                  onClick={() => handleExport('csv')}
                  className="w-full text-left px-3.5 py-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Preview table (CSV)
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('tsv')}
                  className="w-full text-left px-3.5 py-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Preview table (TSV)
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('md')}
                  className="w-full text-left px-3.5 py-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Full audit report (Markdown)
                </button>
                <button
                  type="button"
                  onClick={() => handleExport('json')}
                  className="w-full text-left px-3.5 py-2 text-xs text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Structured data (JSON)
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      <main id="workspace-top" className="flex-1 w-full max-w-7xl mx-auto px-6 py-8 space-y-6">
        {/* Session / Source Meta Row */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
          <div>
            <span className="font-medium text-slate-900">
              {user ? user.email || 'Signed in with Google' : 'Local CSV/TSV session'}
            </span>
            <span className="mx-2 text-slate-300">·</span>
            <span>Read-only audit mode</span>
            {report && (
              <>
                <span className="mx-2 text-slate-300">·</span>
                <span className="font-mono">{report.sourceLabel}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-4">
            {!user && rawItems.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setRawItems([]);
                  setInspections({});
                  setSelectedRecordId(null);
                }}
                className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
              >
                Clear paths
              </button>
            )}
            {user && (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            )}
          </div>
        </div>

        {/* Scoped 2-folder control bar */}
        <FolderSetupBar
          hasToken={Boolean(token)}
          isDiscovering={isDiscovering}
          isScanning={isScanning}
          discoveryError={discoveryError}
          scanError={scanError}
          matches={matches}
          selectedIds={selectedIds}
          manualInputs={manualInputs}
          scanProgress={scanProgress}
          onRediscover={() => token && void discoverFolders(token)}
          onSelectFolder={(root, folderId) =>
            setSelectedIds((prev) => ({ ...prev, [root]: folderId }))
          }
          onManualChange={(root, value) =>
            setManualInputs((prev) => ({ ...prev, [root]: value }))
          }
          onStartScan={() => void handleStartDriveScan()}
          onCancelScan={() => scanAbortRef.current?.abort()}
          onCsvLoaded={handleCsvLoaded}
          onRequestGoogleSignIn={() => void handleSignIn()}
          isSigningIn={isSigningIn}
        />

        {truncatedNotice && (
          <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-4 py-2.5">
            {truncatedNotice}
          </p>
        )}

        {/* Loading skeleton / empty state / report */}
        {isScanning || isAuditing ? (
          <div className="bg-white border border-slate-200 rounded-md p-8 space-y-4 animate-pulse">
            <div className="h-5 w-48 bg-slate-200 rounded-sm" />
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div className="h-16 bg-slate-100 rounded-sm" />
              <div className="h-16 bg-slate-100 rounded-sm" />
              <div className="h-16 bg-slate-100 rounded-sm" />
              <div className="h-16 bg-slate-100 rounded-sm" />
            </div>
            <div className="h-40 bg-slate-100 rounded-sm" />
          </div>
        ) : !report ? (
          <div className="bg-white border border-slate-200 rounded-md p-12 text-center">
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Ready for your read-only naming audit
            </h2>
            <p className="mt-2 text-sm text-slate-600 max-w-lg mx-auto">
              Select your <span className="font-mono text-slate-900">1. ALL CLIENTS</span> and{' '}
              <span className="font-mono text-slate-900">2. CONSULTANTS</span> folders above and
              click <strong>Run read-only audit</strong>, or load a CSV/TSV file of full paths.
            </p>
          </div>
        ) : (
          <>
            {/* KPI strip */}
            <section className="grid grid-cols-2 md:grid-cols-5 gap-4 bg-white border border-slate-200 rounded-md p-5">
              <div>
                <div className="text-xs text-slate-500">In-scope files</div>
                <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {report.totals.inScopeFiles}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {report.totals.uniqueFiles} unique · {report.totals.repeatedCopies} copies
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Distinct cases</div>
                <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
                  {report.totals.totalCases}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {report.holdout.discoveryCaseCount} discovery · {report.holdout.holdoutCaseCount} holdout
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Official priority</div>
                <div className="mt-1 font-display text-2xl font-bold text-teal-800 tabular-nums">
                  {report.totals.officialPriorityCount}
                </div>
                <div className="text-[11px] text-slate-500">Verified registry/legal refs</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Marked Review</div>
                <div className="mt-1 font-display text-2xl font-bold text-amber-800 tabular-nums">
                  {report.totals.reviewCount}
                </div>
                <div className="text-[11px] text-slate-500">Missing or conflicting IDs</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Collisions</div>
                <div className="mt-1 font-display text-2xl font-bold text-red-700 tabular-nums">
                  {report.totals.collisionCount}
                </div>
                <div className="text-[11px] text-slate-500 tabular-nums">
                  {report.outOfScopeCount} out of scope
                </div>
              </div>
            </section>

            {/* Mobile/inline deliverable tab bar */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md w-fit overflow-x-auto max-w-full">
              {(
                [
                  { id: 'rules', label: '1. Naming rules' },
                  { id: 'preview', label: '2. Preview table' },
                  { id: 'exceptions', label: `3. Exceptions & collisions (${report.exceptions.length})` },
                  { id: 'inventory', label: 'Inventory tree' },
                ] as Array<{ id: WorkspaceTab; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    activeTab === tab.id
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Active deliverable view */}
            {activeTab === 'inventory' && (
              <InventoryView
                report={report}
                onSelectRecord={(rec) => {
                  setSelectedRecordId(rec.item.id);
                  setActiveTab('preview');
                }}
              />
            )}

            {activeTab === 'rules' && (
              <RulesView
                report={report}
                splitSeed={splitSeed}
                onReshuffleHoldout={(seed) => setSplitSeed(seed)}
              />
            )}

            {activeTab === 'preview' && (
              <PreviewTableView
                report={report}
                selectedRecord={selectedRecord}
                onSelectRecord={(rec) => setSelectedRecordId(rec ? rec.item.id : null)}
                inspectingId={inspectingId}
                hasDriveToken={Boolean(token)}
                onInspectContent={(rec) => void handleInspectContent(rec)}
                onInspectAmbiguousBatch={() => void handleInspectAmbiguousBatch()}
                isBatchInspecting={isBatchInspecting}
              />
            )}

            {activeTab === 'exceptions' && <ExceptionsView report={report} />}
          </>
        )}

        <SocialAndFooter />
      </main>
    </div>
  );
}
