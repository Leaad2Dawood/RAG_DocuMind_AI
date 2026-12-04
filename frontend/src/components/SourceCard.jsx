import { useState } from "react";
import { ChevronDown, ChevronRight, FileText, Hash } from "lucide-react";

const PAGE_SPLIT_RE = /(---\s*Page\s+\d+\s*---)/g;
const PAGE_MATCH_RE = /^---\s*Page\s+(\d+)\s*---$/;

function extractPagesFromText(text) {
  const pages = [];
  const matches = text.matchAll(/---\s*Page\s+(\d+)\s*---/g);
  for (const m of matches) {
    const num = Number(m[1]);
    if (!pages.includes(num)) pages.push(num);
  }
  return pages;
}

function HighlightedChunkText({ text }) {
  const parts = text.split(PAGE_SPLIT_RE);

  return (
    <div className="whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-700 dark:text-slate-300 font-mono">
      {parts.map((part, idx) => {
        const match = PAGE_MATCH_RE.exec(part);
        if (match) {
          return (
            <span
              key={idx}
              className="my-1 inline-flex items-center gap-1 rounded-md bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-300/70 dark:bg-amber-900/50 dark:text-amber-200 dark:ring-amber-700/70"
            >
              Page {match[1]}
            </span>
          );
        }
        return <span key={idx}>{part}</span>;
      })}
    </div>
  );
}

export default function SourceCard({ source, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const pages =
    Array.isArray(source.pages) && source.pages.length > 0
      ? source.pages
      : extractPagesFromText(source.text || "");

  const scorePct =
    typeof source.score === "number"
      ? `${(source.score * 100).toFixed(1)}%`
      : "N/A";

  return (
    <div className="rounded-lg border border-slate-200 bg-white/80 dark:border-slate-800 dark:bg-slate-900/70 overflow-hidden transition-colors">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-slate-100/70 dark:hover:bg-slate-800/60 transition-colors"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-500" />
          )}

          <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-500 dark:text-indigo-400" />
          <span className="truncate text-xs font-medium text-slate-800 dark:text-slate-200">
            {source.source}
          </span>

          <span className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            <Hash className="h-2.5 w-2.5" />
            Chunk {source.chunk_number}
          </span>

          {pages.map((page) => (
            <span
              key={page}
              className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
            >
              Page {page}
            </span>
          ))}
        </div>

        <span
          title={`Cosine similarity: ${source.score}`}
          className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800"
        >
          {scorePct}
        </span>
      </button>

      {open && (
        <div className="border-t border-slate-200 bg-slate-50/70 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-950/60 max-h-64 overflow-y-auto">
          <HighlightedChunkText text={source.text || ""} />
        </div>
      )}
    </div>
  );
}
