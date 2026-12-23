import { useState } from 'react';
import { Check, Copy, ExternalLink } from 'lucide-react';

const FEATURE_POSTS = [
  {
    id: 'post-readonly',
    label: 'Read-only scope',
    text: 'Stop renaming trademark folders blind. LexPath Audit scans just ALL CLIENTS and CONSULTANTS in Google Drive read-only—building your Client → Case → Stage → File inventory without moving, renaming, or deleting a single file.',
  },
  {
    id: 'post-evidence',
    label: 'Evidence over majority',
    text: 'Majority filenames lie when one messy folder gets duplicated 5×. LexPath Audit collapses repeated copies so they count once, prioritizes official filings and verified case refs, and marks conflicts as Review instead of guessing.',
  },
  {
    id: 'post-holdout',
    label: 'Holdout validation & collisions',
    text: 'Before adopting any Drive naming rule, test it on an unseen 30% holdout sample of cases and catch duplicate-name collisions inside the same target folder. Export the preview table as CSV, TSV, or Markdown in one click.',
  },
];

export function SocialAndFooter() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    } catch {
      // Clipboard API may be blocked in restricted iframes.
    }
  };

  return (
    <>
      <section
        id="feature-posts"
        className="mt-16 pt-10 border-t border-slate-200"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-6">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Share feature posts on X
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Ready-to-post drafts summarizing how the read-only Drive naming audit works.
            </p>
          </div>
          <a
            href="https://x.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-slate-900"
          >
            <span>Open X</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {FEATURE_POSTS.map((post) => (
            <article
              key={post.id}
              className="bg-white border border-slate-200 rounded-md p-5 flex flex-col justify-between gap-4"
            >
              <div>
                <div className="text-xs font-medium text-teal-800">{post.label}</div>
                <p className="mt-2 text-sm text-slate-700 leading-relaxed">{post.text}</p>
              </div>
              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <a
                  href={`https://x.com/intent/tweet?text=${encodeURIComponent(post.text)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-slate-900 hover:text-teal-800 transition-colors"
                >
                  Post to X
                </a>
                <button
                  type="button"
                  onClick={() => void handleCopy(post.id, post.text)}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  {copiedId === post.id ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-teal-700" />
                      <span className="text-teal-800">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <footer className="mt-12 pt-6 pb-8 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
        <div>
          <span>LexPath Audit</span>
          <span className="mx-2 text-slate-300" aria-hidden="true">·</span>
          <span>Strictly read-only · Zero files renamed, moved, or deleted</span>
        </div>
        <div className="flex items-center gap-4">
          <a
            href="https://x.com"
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-600 hover:text-slate-900 font-medium transition-colors"
          >
            Credit &amp; updates on X
          </a>
        </div>
      </footer>
    </>
  );
}
