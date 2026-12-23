import { useMemo, useState } from 'react';
import { Eye, Search, X, ExternalLink, FileSearch } from 'lucide-react';
import type {
  AuditedFileRecord,
  AuditReport,
  AuditStatus,
  RootScopeClassification,
  SampleSplit,
} from '../types/audit';

interface PreviewTableViewProps {
  report: AuditReport;
  selectedRecord: AuditedFileRecord | null;
  onSelectRecord: (record: AuditedFileRecord | null) => void;
  inspectingId: string | null;
  hasDriveToken: boolean;
  onInspectContent: (record: AuditedFileRecord) => void;
  onInspectAmbiguousBatch: () => void;
  isBatchInspecting: boolean;
}

const STATUS_LABEL: Record<AuditStatus, string> = {
  PROPOSED: 'Proposed',
  OFFICIAL_PRIORITY: 'Official priority',
  REVIEW: 'Review',
  COLLISION: 'Collision',
  OUT_OF_SCOPE: 'Out of scope',
};

const STATUS_CLASS: Record<AuditStatus, string> = {
  PROPOSED: 'text-slate-700',
  OFFICIAL_PRIORITY: 'text-teal-800 font-semibold',
  REVIEW: 'text-amber-800 font-semibold',
  COLLISION: 'text-red-700 font-semibold',
  OUT_OF_SCOPE: 'text-slate-500',
};

const PAGE_SIZE = 100;

export function PreviewTableView({
  report,
  selectedRecord,
  onSelectRecord,
  inspectingId,
  hasDriveToken,
  onInspectContent,
  onInspectAmbiguousBatch,
  isBatchInspecting,
}: PreviewTableViewProps) {
  const [statusFilter, setStatusFilter] = useState<'ALL' | AuditStatus>('ALL');
  const [rootFilter, setRootFilter] = useState<'ALL' | RootScopeClassification>('ALL');
  const [splitFilter, setSplitFilter] = useState<'ALL' | SampleSplit>('ALL');
  const [query, setQuery] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);

  const ambiguousDriveCount = useMemo(
    () =>
      report.records.filter(
        (r) => r.canInspectContent && !r.inspection
      ).length,
    [report.records]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.records.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (rootFilter !== 'ALL' && r.item.rootClassification !== rootFilter) return false;
      if (splitFilter !== 'ALL' && r.sampleSplit !== splitFilter) return false;
      if (!q) return true;
      return (
        r.item.fullPath.toLowerCase().includes(q) ||
        r.proposedFilename.toLowerCase().includes(q) ||
        r.ruleId.toLowerCase().includes(q) ||
        r.evidenceSummary.toLowerCase().includes(q)
      );
    });
  }, [report.records, statusFilter, rootFilter, splitFilter, query]);

  const rowsToShow = filtered.slice(0, visibleLimit);

  return (
    <div className="space-y-4">
      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
            {(
              [
                { id: 'ALL', label: `All (${report.records.length})` },
                { id: 'OFFICIAL_PRIORITY', label: `Official (${report.totals.officialPriorityCount})` },
                { id: 'PROPOSED', label: `Proposed (${report.totals.proposedCount})` },
                { id: 'REVIEW', label: `Review (${report.totals.reviewCount})` },
                { id: 'COLLISION', label: `Collisions (${report.totals.collisionCount})` },
              ] as Array<{ id: 'ALL' | AuditStatus; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setStatusFilter(tab.id);
                  setVisibleLimit(PAGE_SIZE);
                }}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by root folder"
            value={rootFilter}
            onChange={(e) => {
              setRootFilter(e.target.value as 'ALL' | RootScopeClassification);
              setVisibleLimit(PAGE_SIZE);
            }}
            className="text-xs bg-white border border-slate-300 rounded-md px-2.5 py-2 text-slate-700"
          >
            <option value="ALL">Both folders</option>
            <option value="ALL CLIENTS">ALL CLIENTS</option>
            <option value="CONSULTANTS">CONSULTANTS</option>
            {report.outOfScopeCount > 0 && (
              <option value="OUT_OF_SCOPE">Out of scope</option>
            )}
          </select>

          <select
            aria-label="Filter by sample split"
            value={splitFilter}
            onChange={(e) => {
              setSplitFilter(e.target.value as 'ALL' | SampleSplit);
              setVisibleLimit(PAGE_SIZE);
            }}
            className="text-xs bg-white border border-slate-300 rounded-md px-2.5 py-2 text-slate-700"
          >
            <option value="ALL">All samples</option>
            <option value="DISCOVERY">Discovery (~70%)</option>
            <option value="HOLDOUT">Holdout (~30%)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasDriveToken && ambiguousDriveCount > 0 && (
            <button
              type="button"
              onClick={onInspectAmbiguousBatch}
              disabled={isBatchInspecting}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-teal-800 bg-white border border-teal-700/40 rounded-md hover:bg-teal-50 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileSearch className="w-3.5 h-3.5" />
              <span>
                {isBatchInspecting
                  ? 'Reading ambiguous files…'
                  : `Inspect ambiguous (${Math.min(ambiguousDriveCount, 12)} max)`}
              </span>
            </button>
          )}

          <div className="relative w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="Search path, rule, or evidence"
              className="w-full text-xs bg-white border border-slate-300 rounded-md pl-8 pr-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
            />
          </div>
        </div>
      </div>

      {/* Preview Table */}
      <div className="bg-white border border-slate-200 rounded-md overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Current path</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Proposed filename</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Rule used</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Evidence</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Status</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap text-right">Details</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rowsToShow.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-slate-500">
                    No files match these filters.
                  </td>
                </tr>
              ) : (
                rowsToShow.map((r) => {
                  const isSelected = selectedRecord?.item.id === r.item.id;
                  return (
                    <tr
                      key={r.item.id}
                      onClick={() => onSelectRecord(r)}
                      className={`cursor-pointer transition-colors align-top ${
                        isSelected ? 'bg-teal-50/40' : 'hover:bg-slate-50'
                      }`}
                    >
                      <td className="py-3 px-4 font-mono text-slate-700 max-w-xs break-all">
                        <div>{r.item.fullPath}</div>
                        <div className="mt-0.5 text-[10px] text-slate-400 font-sans">
                          {r.item.rootClassification}
                          <span className="mx-1.5">·</span>
                          {r.sampleSplit === 'HOLDOUT' ? 'Holdout' : 'Discovery'}
                          {r.isRepeatedCopy && (
                            <>
                              <span className="mx-1.5">·</span>
                              <span>Repeated copy</span>
                            </>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono font-medium text-slate-900 max-w-xs break-all">
                        {r.proposedFilename}
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-700 whitespace-nowrap">
                        {r.ruleId}
                      </td>
                      <td className="py-3 px-4 text-slate-600 max-w-sm leading-relaxed">
                        {r.evidenceSummary}
                      </td>
                      <td className={`py-3 px-4 whitespace-nowrap ${STATUS_CLASS[r.status]}`}>
                        {STATUS_LABEL[r.status]}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectRecord(r);
                          }}
                          className="inline-flex items-center gap-1 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Open</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {filtered.length > visibleLimit && (
          <div className="px-4 py-3 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-600">
            <span className="tabular-nums">
              Showing {rowsToShow.length} of {filtered.length} rows
            </span>
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
              className="font-semibold text-teal-800 hover:text-teal-900 cursor-pointer"
            >
              Show next {Math.min(PAGE_SIZE, filtered.length - visibleLimit)} rows
            </button>
          </div>
        )}
      </div>

      {/* Selected Row Detail Drawer */}
      {selectedRecord && (
        <aside
          aria-label="Selected file audit details"
          className="bg-white border border-slate-200 rounded-md p-6"
        >
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs text-slate-500 font-mono">
                {selectedRecord.item.rootClassification} · {selectedRecord.ruleId} ·{' '}
                {selectedRecord.sampleSplit === 'HOLDOUT' ? 'Holdout sample' : 'Discovery sample'}
              </div>
              <h3 className="mt-1 font-mono text-sm font-semibold text-slate-900 break-all">
                {selectedRecord.item.fullPath}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onSelectRecord(null)}
              aria-label="Close detail panel"
              className="p-1.5 text-slate-500 hover:text-slate-900 rounded-sm cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="border-t border-slate-100 pt-3">
              <div className="text-slate-500">Proposed filename (preview only)</div>
              <div className="mt-1 font-mono font-semibold text-slate-900 break-all">
                {selectedRecord.proposedFilename}
              </div>
              <div className={`mt-1.5 ${STATUS_CLASS[selectedRecord.status]}`}>
                Status: {STATUS_LABEL[selectedRecord.status]}
              </div>
            </div>

            <div className="border-t border-slate-100 pt-3 space-y-1">
              <div>
                <span className="text-slate-500">Client/Consultant code:</span>{' '}
                <span className="font-mono text-slate-900">
                  {selectedRecord.extracted.clientCode || 'Missing'}
                </span>{' '}
                <span className="text-slate-400">({selectedRecord.extracted.clientCodeSource})</span>
              </div>
              <div>
                <span className="text-slate-500">Case number:</span>{' '}
                <span className="font-mono text-slate-900">
                  {selectedRecord.extracted.caseNumber || 'Missing'}
                </span>{' '}
                <span className="text-slate-400">({selectedRecord.extracted.caseNumberSource})</span>
              </div>
              <div>
                <span className="text-slate-500">TM # / Mark:</span>{' '}
                <span className="font-mono text-slate-900">
                  {selectedRecord.extracted.tmNumber || selectedRecord.extracted.trademarkName || 'Missing'}
                </span>{' '}
                <span className="text-slate-400">
                  ({selectedRecord.extracted.tmNumber ? selectedRecord.extracted.tmNumberSource : selectedRecord.extracted.trademarkNameSource})
                </span>
              </div>
              <div>
                <span className="text-slate-500">Stage / Doc type:</span>{' '}
                <span className="font-mono text-slate-900">
                  {selectedRecord.extracted.stage || '—'} / {selectedRecord.extracted.documentType || 'Unclear'}
                </span>
              </div>
            </div>
          </div>

          {selectedRecord.reviewReasons.length > 0 && (
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs">
              <div className="font-semibold text-amber-800">Why marked Review / Ambiguous</div>
              <ul className="mt-1 list-disc list-inside text-slate-700 space-y-0.5">
                {selectedRecord.reviewReasons.map((reason, i) => (
                  <li key={i}>{reason}</li>
                ))}
              </ul>
            </div>
          )}

          {selectedRecord.inspection && (
            <div className="mt-4 pt-3 border-t border-slate-100 text-xs">
              <div className="font-semibold text-teal-800">
                Targeted read-only content check ({selectedRecord.inspection.method})
              </div>
              <p className="mt-1 text-slate-700">{selectedRecord.inspection.note}</p>
              {selectedRecord.inspection.snippet && (
                <pre className="mt-2 p-3 bg-slate-50 border border-slate-200 rounded-md font-mono text-[11px] text-slate-700 whitespace-pre-wrap break-words max-h-36 overflow-y-auto">
                  {selectedRecord.inspection.snippet}
                </pre>
              )}
              {selectedRecord.inspection.error && (
                <p className="mt-1 text-red-700">{selectedRecord.inspection.error}</p>
              )}
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center gap-3">
            {selectedRecord.canInspectContent && hasDriveToken && (
              <button
                type="button"
                onClick={() => onInspectContent(selectedRecord)}
                disabled={inspectingId === selectedRecord.item.id}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-800 rounded-md hover:bg-teal-900 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <FileSearch className="w-3.5 h-3.5" />
                <span>
                  {inspectingId === selectedRecord.item.id
                    ? 'Reading read-only…'
                    : selectedRecord.inspection
                    ? 'Re-check file content'
                    : 'Read content to resolve ambiguity'}
                </span>
              </button>
            )}

            {selectedRecord.item.webViewLink && (
              <a
                href={selectedRecord.item.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open in Google Drive</span>
              </a>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
