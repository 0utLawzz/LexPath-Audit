import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Folder, FileText, Search } from 'lucide-react';
import type { AuditedFileRecord, AuditReport, RootScopeClassification } from '../types/audit';

interface InventoryViewProps {
  report: AuditReport;
  onSelectRecord: (record: AuditedFileRecord) => void;
}

type RootFilter = 'ALL' | RootScopeClassification;

export function InventoryView({ report, onSelectRecord }: InventoryViewProps) {
  const [rootFilter, setRootFilter] = useState<RootFilter>('ALL');
  const [query, setQuery] = useState('');
  const [expandedCases, setExpandedCases] = useState<Record<string, boolean>>({});

  const filteredRecords = useMemo(() => {
    const q = query.trim().toLowerCase();
    return report.records.filter((r) => {
      if (rootFilter !== 'ALL' && r.item.rootClassification !== rootFilter) return false;
      if (!q) return true;
      return (
        r.item.fullPath.toLowerCase().includes(q) ||
        (r.extracted.clientCode || '').toLowerCase().includes(q) ||
        (r.extracted.caseNumber || '').toLowerCase().includes(q) ||
        (r.extracted.tmNumber || '').toLowerCase().includes(q) ||
        (r.extracted.trademarkName || '').toLowerCase().includes(q)
      );
    });
  }, [report.records, rootFilter, query]);

  // Group: Root -> Client/Consultant -> Case -> Stage -> Files
  const tree = useMemo(() => {
    const rootMap = new Map<
      RootScopeClassification,
      Map<string, Map<string, AuditedFileRecord[]>>
    >();

    for (const r of filteredRecords) {
      const root = r.item.rootClassification;
      if (!rootMap.has(root)) rootMap.set(root, new Map());
      const clientMap = rootMap.get(root)!;
      const client = r.item.clientOrConsultantFolder;
      if (!clientMap.has(client)) clientMap.set(client, new Map());
      const caseMap = clientMap.get(client)!;
      if (!caseMap.has(r.caseKey)) caseMap.set(r.caseKey, []);
      caseMap.get(r.caseKey)!.push(r);
    }

    return rootMap;
  }, [filteredRecords]);

  const caseSummaryByKey = useMemo(() => {
    const map = new Map(report.cases.map((c) => [c.caseKey, c]));
    return map;
  }, [report.cases]);

  const toggleCase = (caseKey: string) => {
    setExpandedCases((prev) => ({ ...prev, [caseKey]: !prev[caseKey] }));
  };

  const orderedRoots: RootScopeClassification[] = ['ALL CLIENTS', 'CONSULTANTS', 'OUT_OF_SCOPE'];

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
          {(
            [
              { id: 'ALL', label: `All (${report.records.length})` },
              {
                id: 'ALL CLIENTS',
                label: `ALL CLIENTS (${report.records.filter((r) => r.item.rootClassification === 'ALL CLIENTS').length})`,
              },
              {
                id: 'CONSULTANTS',
                label: `CONSULTANTS (${report.records.filter((r) => r.item.rootClassification === 'CONSULTANTS').length})`,
              },
              ...(report.outOfScopeCount > 0
                ? [{ id: 'OUT_OF_SCOPE', label: `Out of scope (${report.outOfScopeCount})` }]
                : []),
            ] as Array<{ id: RootFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setRootFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                rootFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-80">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by client, case #, TM #, or path"
            className="w-full text-xs bg-white border border-slate-300 rounded-md pl-8 pr-3 py-2 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
          />
        </div>
      </div>

      {/* Hierarchy */}
      {filteredRecords.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-md p-10 text-center text-sm text-slate-600">
          No files match the current filter.
        </div>
      ) : (
        <div className="space-y-6">
          {orderedRoots.map((root) => {
            const clientMap = tree.get(root);
            if (!clientMap || clientMap.size === 0) return null;
            const rootCount = Array.from(clientMap.values()).reduce(
              (acc, cm) =>
                acc + Array.from(cm.values()).reduce((s, files) => s + files.length, 0),
              0
            );

            return (
              <div key={root} className="bg-white border border-slate-200 rounded-md overflow-hidden">
                <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Folder className="w-4 h-4 text-teal-800 shrink-0" />
                    <h3 className="font-mono text-sm font-semibold text-slate-900">
                      {root === 'OUT_OF_SCOPE' ? 'Outside Scoped Folders' : root}
                    </h3>
                  </div>
                  <div className="text-xs text-slate-600 tabular-nums">
                    <span>{clientMap.size} {root === 'CONSULTANTS' ? 'consultant' : 'client'} folder{clientMap.size === 1 ? '' : 's'}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span>{rootCount} file{rootCount === 1 ? '' : 's'}</span>
                  </div>
                </div>

                <div className="divide-y divide-slate-200">
                  {Array.from(clientMap.entries())
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([clientName, caseMap]) => (
                      <div key={clientName} className="px-5 py-4">
                        <div className="text-xs font-semibold text-slate-900 font-mono">
                          {clientName}
                        </div>

                        <div className="mt-2.5 space-y-2">
                          {Array.from(caseMap.entries()).map(([caseKey, files]) => {
                            const summary = caseSummaryByKey.get(caseKey);
                            const isOpen = expandedCases[caseKey] ?? files.length <= 4;
                            const stageGroups = new Map<string, AuditedFileRecord[]>();
                            for (const f of files) {
                              const st = f.item.stagePath || '(No stage subfolder)';
                              if (!stageGroups.has(st)) stageGroups.set(st, []);
                              stageGroups.get(st)!.push(f);
                            }

                            return (
                              <div key={caseKey} className="border-b border-slate-100 pb-2 last:border-b-0 last:pb-0">
                                <button
                                  type="button"
                                  onClick={() => toggleCase(caseKey)}
                                  className="w-full text-left flex flex-wrap items-center justify-between gap-2 py-1.5 hover:bg-slate-50 rounded-sm px-1.5 transition-colors cursor-pointer"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    {isOpen ? (
                                      <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                    ) : (
                                      <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                    )}
                                    <span className="font-mono text-xs font-medium text-slate-800 truncate">
                                      {summary?.caseFolder || caseKey}
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                                    {summary?.clientCode && (
                                      <span>Code {summary.clientCode}</span>
                                    )}
                                    {summary?.caseNumber && (
                                      <>
                                        <span className="text-slate-300">·</span>
                                        <span>Case {summary.caseNumber}</span>
                                      </>
                                    )}
                                    {summary?.tmNumber && (
                                      <>
                                        <span className="text-slate-300">·</span>
                                        <span>{summary.tmNumber}</span>
                                      </>
                                    )}
                                    {!summary?.tmNumber && summary?.trademarkName && (
                                      <>
                                        <span className="text-slate-300">·</span>
                                        <span>Mark {summary.trademarkName}</span>
                                      </>
                                    )}
                                    <span className="text-slate-300">·</span>
                                    <span>{files.length} file{files.length === 1 ? '' : 's'}</span>
                                    {summary && summary.repeatedCopies > 0 && (
                                      <>
                                        <span className="text-slate-300">·</span>
                                        <span>{summary.repeatedCopies} cop{summary.repeatedCopies === 1 ? 'y' : 'ies'}</span>
                                      </>
                                    )}
                                    {summary?.hasConflict && (
                                      <>
                                        <span className="text-slate-300">·</span>
                                        <span className="text-red-700 font-semibold">Conflict</span>
                                      </>
                                    )}
                                    <span className="text-slate-300">·</span>
                                    <span className="font-mono">
                                      {summary?.sampleSplit === 'HOLDOUT' ? 'Holdout' : 'Discovery'}
                                    </span>
                                  </div>
                                </button>

                                {isOpen && (
                                  <div className="pl-6 mt-1.5 space-y-2">
                                    {Array.from(stageGroups.entries()).map(([stage, stageFiles]) => (
                                      <div key={stage}>
                                        <div className="text-[11px] font-medium text-slate-500 mb-1">
                                          Stage: <span className="font-mono text-slate-700">{stage}</span>
                                        </div>
                                        <ul className="divide-y divide-slate-100">
                                          {stageFiles.map((fileRec) => (
                                            <li key={fileRec.item.id}>
                                              <button
                                                type="button"
                                                onClick={() => onSelectRecord(fileRec)}
                                                className="w-full text-left flex flex-wrap items-center justify-between gap-2 py-1.5 px-2 hover:bg-slate-50 rounded-sm transition-colors cursor-pointer"
                                              >
                                                <div className="flex items-center gap-2 min-w-0">
                                                  <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                                  <span className="font-mono text-xs text-slate-800 truncate">
                                                    {fileRec.item.fileName}
                                                  </span>
                                                </div>
                                                <div className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                                                  {fileRec.extracted.isOfficialEvidence && (
                                                    <span className="text-teal-800 font-semibold mr-2">Official</span>
                                                  )}
                                                  {fileRec.isRepeatedCopy && (
                                                    <span className="text-slate-500 mr-2">Copy</span>
                                                  )}
                                                  <span
                                                    className={
                                                      fileRec.status === 'COLLISION'
                                                        ? 'text-red-700 font-semibold'
                                                        : fileRec.status === 'REVIEW'
                                                        ? 'text-amber-800 font-semibold'
                                                        : fileRec.status === 'OFFICIAL_PRIORITY'
                                                        ? 'text-teal-800 font-semibold'
                                                        : 'text-slate-600'
                                                    }
                                                  >
                                                    {fileRec.status === 'OFFICIAL_PRIORITY'
                                                      ? 'Official priority'
                                                      : fileRec.status === 'COLLISION'
                                                      ? 'Collision'
                                                      : fileRec.status === 'REVIEW'
                                                      ? 'Review'
                                                      : fileRec.status === 'OUT_OF_SCOPE'
                                                      ? 'Out of scope'
                                                      : 'Proposed'}
                                                  </span>
                                                </div>
                                              </button>
                                            </li>
                                          ))}
                                        </ul>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
