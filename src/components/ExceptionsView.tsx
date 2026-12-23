import { useMemo, useState } from 'react';
import type { AuditReport, ExceptionItem } from '../types/audit';

interface ExceptionsViewProps {
  report: AuditReport;
}

type CategoryFilter = 'ALL' | ExceptionItem['category'];

const CATEGORY_LABELS: Record<ExceptionItem['category'], string> = {
  COLLISION: 'Duplicate-name collisions',
  CONFLICT: 'Case / TM conflicts',
  MISSING_FIELD: 'Missing fields (Review)',
  GENERIC_NAME: 'Generic filenames',
  REPEATED_COPY: 'Repeated copies (counted once)',
  MAJORITY_OVERRIDE: 'Official override vs majority',
  OUT_OF_SCOPE: 'Outside scoped folders',
};

const SEVERITY_STYLE: Record<ExceptionItem['severity'], string> = {
  HIGH: 'text-red-700 font-semibold',
  MEDIUM: 'text-amber-800 font-semibold',
  INFO: 'text-slate-600 font-medium',
};

export function ExceptionsView({ report }: ExceptionsViewProps) {
  const [category, setCategory] = useState<CategoryFilter>('ALL');

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const ex of report.exceptions) {
      map[ex.category] = (map[ex.category] || 0) + 1;
    }
    return map;
  }, [report.exceptions]);

  const filtered = useMemo(
    () =>
      category === 'ALL'
        ? report.exceptions
        : report.exceptions.filter((ex) => ex.category === category),
    [report.exceptions, category]
  );

  return (
    <div className="space-y-4">
      {/* Category filter bar */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md w-fit max-w-full overflow-x-auto">
        <button
          type="button"
          onClick={() => setCategory('ALL')}
          className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            category === 'ALL'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          All ({report.exceptions.length})
        </button>
        {(Object.keys(CATEGORY_LABELS) as ExceptionItem['category'][])
          .filter((cat) => (counts[cat] || 0) > 0)
          .map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategory(cat)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === cat
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {CATEGORY_LABELS[cat]} ({counts[cat]})
            </button>
          ))}
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 bg-white border border-slate-200 rounded-md p-5">
        <div>
          <div className="text-xs text-slate-500">Duplicate-name collisions</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {counts.COLLISION || 0}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Identifier conflicts</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {counts.CONFLICT || 0}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Missing / generic Review</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {(counts.MISSING_FIELD || 0) + (counts.GENERIC_NAME || 0)}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500">Repeated copies collapsed</div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 tabular-nums">
            {counts.REPEATED_COPY || 0}
          </div>
        </div>
      </div>

      {/* List */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-md p-10 text-center text-sm text-slate-600">
          No exceptions or duplicate-name collisions in this category.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-md divide-y divide-slate-200">
          {filtered.map((ex) => (
            <article key={ex.id} className="p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{ex.title}</h3>
                <div className="text-xs tabular-nums">
                  <span className={SEVERITY_STYLE[ex.severity]}>{ex.severity}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="text-slate-600">{CATEGORY_LABELS[ex.category]}</span>
                  <span className="mx-2 text-slate-300">·</span>
                  <span className="font-mono text-slate-500">
                    {ex.root === 'OUT_OF_SCOPE' ? 'Outside scope' : ex.root}
                  </span>
                </div>
              </div>
              <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{ex.detail}</p>
              {ex.affectedPaths.length > 0 && (
                <ul className="mt-3 space-y-1">
                  {ex.affectedPaths.slice(0, 6).map((p, i) => (
                    <li
                      key={i}
                      className="font-mono text-xs text-slate-700 break-all"
                    >
                      {p}
                    </li>
                  ))}
                  {ex.affectedPaths.length > 6 && (
                    <li className="text-xs text-slate-500">
                      + {ex.affectedPaths.length - 6} more affected path(s)
                    </li>
                  )}
                </ul>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
