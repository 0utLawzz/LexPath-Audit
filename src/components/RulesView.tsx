import { RefreshCw } from 'lucide-react';
import type { AuditReport } from '../types/audit';

interface RulesViewProps {
  report: AuditReport;
  splitSeed: number;
  onReshuffleHoldout: (newSeed: number) => void;
}

export function RulesView({ report, splitSeed, onReshuffleHoldout }: RulesViewProps) {
  const { holdout, rules } = report;
  const scope = report.records.filter(r => r.status !== 'OUT_OF_SCOPE');
  const officeTypes = ['INVOICE','ESTIMATE','TAG ADDRESS','NTN PROFILE'];
  const officeCounts = officeTypes.map(label => { const matching=scope.filter(r=>r.extracted.documentType?.toUpperCase()===label); return {label, raw:matching.length, unique:matching.filter(r=>!r.isRepeatedCopy).length}; });

  return (
    <div className="space-y-8">
      {/* Exact document-label counts, kept separate from abstract pattern counts. */}
      <section className="bg-white border border-slate-200 rounded-md p-5">
        <h2 className="font-display text-lg font-bold text-slate-900">Office document counts</h2>
        <p className="mt-1 text-sm text-slate-600">These are actual classified file rows, not sample names from a pattern group. Invoices and estimates stay outside trademark renaming; NTN profiles are retained. The audit does not delete any files.</p>
        <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">{officeCounts.map(row=><div key={row.label} className="border border-slate-200 rounded-md p-3"><div className="text-xs font-semibold">{row.label}</div><div className="font-display text-xl tabular-nums">{row.unique}</div><div className="text-xs text-slate-500">{row.raw} raw file rows</div></div>)}</div>
      </section>
      {/* Holdout Sample Validation Panel */}
      <section className="bg-white border border-slate-200 rounded-md p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Holdout sample check
            </h2>
            <p className="mt-1 text-sm text-slate-600 max-w-2xl">
              {holdout.recommendationNote}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onReshuffleHoldout(splitSeed + 17)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Test different sample (seed {splitSeed})</span>
          </button>
        </div>

        <div className="mt-5 grid grid-cols-2 lg:grid-cols-4 gap-5 border-t border-slate-200 pt-5">
          <div>
            <div className="text-xs text-slate-500">Discovery sample (~70%)</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {holdout.discoveryCaseCount} <span className="text-sm font-normal text-slate-500">cases</span>
            </div>
            <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
              {holdout.discoveryFileCount} files · {holdout.discoveryProposedPct}% resolved · {holdout.discoveryReviewPct}% review
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Validation holdout (~30%)</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {holdout.holdoutCaseCount} <span className="text-sm font-normal text-slate-500">cases</span>
            </div>
            <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
              {holdout.holdoutFileCount} files · {holdout.holdoutProposedPct}% resolved · {holdout.holdoutReviewPct}% review
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Unseen patterns in holdout</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {holdout.unseenPatternsInHoldout.length}
            </div>
            <div className="mt-0.5 text-xs text-slate-600">
              {holdout.unseenPatternsInHoldout.length === 0
                ? 'All holdout patterns seen in discovery'
                : 'Review before finalizing rules'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500">Repeated copies collapsed</div>
            <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
              {report.totals.repeatedCopies}
            </div>
            <div className="mt-0.5 text-xs text-slate-600 tabular-nums">
              Counted once across {report.totals.uniqueFiles} unique files
            </div>
          </div>
        </div>

        {holdout.unseenPatternsInHoldout.length > 0 && (
          <div className="mt-5 pt-4 border-t border-slate-100">
            <div className="text-xs font-semibold text-amber-800 mb-2">
              Patterns appearing only in the holdout sample
            </div>
            <div className="space-y-1.5">
              {holdout.unseenPatternsInHoldout.slice(0, 6).map((p) => (
                <div
                  key={p.signature}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs py-1"
                >
                  <span className="font-mono text-slate-900">{p.signature}</span>
                  <span className="text-slate-500 tabular-nums truncate max-w-md">
                    {p.count} file{p.count === 1 ? '' : 's'} · e.g. {p.examplePath}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Deliverable (1): Naming Rules */}
      {rules.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-md p-10 text-center text-sm text-slate-600">
          No in-scope files found under ALL CLIENTS or CONSULTANTS to derive naming rules.
        </div>
      ) : (
        <div className="space-y-6">
          {rules.map((rule) => (
            <article key={rule.ruleId} className="bg-white border border-slate-200 rounded-md p-6">
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 font-mono">
                    {rule.ruleId} · Scope: {rule.scope}
                  </div>
                  <h3 className="mt-1 font-display text-xl font-bold text-slate-900">
                    {rule.name}
                  </h3>
                </div>
                <div className="text-xs text-slate-600 tabular-nums">
                  <span>{rule.discoveryUniqueCount} discovery unique</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span>{rule.holdoutUniqueCount} holdout unique</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span>{rule.totalRawCount} raw total</span>
                  {rule.officialEvidenceCount > 0 && (
                    <>
                      <span className="mx-2 text-slate-300">·</span>
                      <span className="text-teal-800 font-semibold">
                        {rule.officialEvidenceCount} official record{rule.officialEvidenceCount === 1 ? '' : 's'}
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div className="mt-4 bg-slate-50 border border-slate-200 rounded-md px-4 py-3 font-mono text-xs sm:text-sm font-semibold text-slate-900 overflow-x-auto">
                {rule.template}
              </div>

              <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-5 text-sm text-slate-600">
                <div>
                  <div className="text-xs font-semibold text-slate-800">Document scope &amp; rationale</div>
                  <p className="mt-1 leading-relaxed">
                    {rule.documentScope}. {rule.rationale}
                  </p>
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-800">Evidence priority rule</div>
                  <p className="mt-1 leading-relaxed">{rule.priorityNote}</p>
                </div>
              </div>

              {/* Recurring Pattern Variations Table */}
              <div className="mt-6">
                <div className="text-xs font-semibold text-slate-800 mb-2">
                  Recurring filename shapes (not document-type totals)
                </div>
                <p className="text-xs text-slate-600 mb-2">The example is one filename in an abstract shape group. The counts include all filenames sharing that shape, not only files with the example’s document type. Repeated copies count once in the unique column.</p>
                <div className="overflow-x-auto border border-slate-200 rounded-md">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold">Pattern signature</th>
                        <th className="py-2.5 px-3 font-semibold">Example filename only</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Unique in pattern</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Raw in pattern</th>
                        <th className="py-2.5 px-3 font-semibold text-right">Share</th>
                        <th className="py-2.5 px-3 font-semibold">Signal</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {rule.variations.map((v) => (
                        <tr key={v.signature} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-3 font-mono text-slate-900 whitespace-nowrap">
                            {v.signature}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-600 max-w-xs truncate">
                            {v.exampleName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {v.uniqueCount}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-500 tabular-nums">
                            {v.rawCount}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-700 tabular-nums">
                            {v.shareOfUniquePct}%
                          </td>
                          <td className="py-2.5 px-3 text-slate-600 whitespace-nowrap">
                            {v.hasOfficialPriority && (
                              <span className="text-teal-800 font-semibold mr-2">
                                Official priority
                              </span>
                            )}
                            {v.isMajority && (
                              <span className="text-slate-600">Majority clue</span>
                            )}
                            {!v.isMajority && !v.hasOfficialPriority && (
                              <span className="text-slate-400">Variation</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Before -> After Examples */}
              {rule.examples.length > 0 && (
                <div className="mt-6">
                  <div className="text-xs font-semibold text-slate-800 mb-2">
                    Concrete examples
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
                    {rule.examples.map((ex, i) => (
                      <div key={i} className="px-4 py-3 text-xs space-y-1">
                        <div className="font-mono text-slate-500 break-all">{ex.beforePath}</div>
                        <div className="font-mono font-semibold text-slate-900 break-all">
                          → {ex.afterFilename}
                        </div>
                        <div className="text-[11px] text-slate-500">{ex.evidence}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
