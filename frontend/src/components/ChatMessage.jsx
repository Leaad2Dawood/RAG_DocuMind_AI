import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  HelpCircle,
  SearchX,
  User,
} from "lucide-react";
import SourceCard from "./SourceCard";

function TypingIndicator() {
  return (
    <div className="inline-flex items-center gap-1 py-1" aria-label="Generating response">
      <span className="h-2 w-2 rounded-full bg-indigo-500 animate-bounce [animation-delay:-0.3s]" />
      <span className="h-2 w-2 rounded-full bg-indigo-500 animate-bounce [animation-delay:-0.15s]" />
      <span className="h-2 w-2 rounded-full bg-indigo-500 animate-bounce" />
    </div>
  );
}

export default function ChatMessage({ message }) {
  const [copied, setCopied] = useState(false);
  const [sourcesExpanded, setSourcesExpanded] = useState(true);

  const isUser = message.role === "user";
  const sources = message.sources || [];

  async function handleCopy() {
    if (!message.content) return;
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  }

  if (isUser) {
    return (
      <div className="flex justify-end">
        <div className="flex max-w-[85%] items-start gap-2.5 sm:max-w-[75%]">
          <div className="rounded-2xl rounded-tr-sm bg-indigo-600 px-4 py-2.5 text-sm text-white shadow-sm">
            <p className="whitespace-pre-wrap break-words leading-relaxed">
              {message.content}
            </p>
          </div>
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
            <User className="h-4 w-4" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex justify-start">
      <div className="flex w-full max-w-[95%] items-start gap-2.5 sm:max-w-[88%]">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
          <Bot className="h-4 w-4" />
        </div>

        <div className="min-w-0 flex-1 space-y-2.5">
          <div className="group relative rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100">
            {message.error ? (
              <div className="flex items-start gap-2 rounded-lg bg-rose-50 p-2.5 text-xs text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">Failed to generate answer</p>
                  <p className="mt-0.5">{message.error}</p>
                </div>
              </div>
            ) : (
              <>
                {message.isStreaming && !message.content ? (
                  <TypingIndicator />
                ) : (
                  <div className="markdown-body leading-relaxed">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {message.content}
                    </ReactMarkdown>
                    {message.isStreaming && (
                      <span className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-indigo-500 align-middle" />
                    )}
                  </div>
                )}

                {!message.isStreaming && message.emptyResults && (
                  <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                    <SearchX className="h-4 w-4 shrink-0" />
                    <span>
                      No matching chunks were retrieved from the Pinecone index. Try rephrasing or uploading relevant PDFs.
                    </span>
                  </div>
                )}

                {!message.isStreaming && !message.emptyResults && message.isUnknown && (
                  <div className="mt-3 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300">
                    <HelpCircle className="h-4 w-4 shrink-0 text-slate-500" />
                    <span>
                      The retrieved document excerpts did not contain enough information to answer this question.
                    </span>
                  </div>
                )}
              </>
            )}

            {!message.isStreaming && message.content && !message.error && (
              <div className="mt-2.5 flex items-center justify-end border-t border-slate-100 pt-2 dark:border-slate-800/80">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                      <span className="text-emerald-600 dark:text-emerald-400">Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </div>

          {sources.length > 0 && (
            <div className="rounded-xl border border-slate-200/80 bg-slate-100/60 p-2.5 dark:border-slate-800 dark:bg-slate-900/40">
              <button
                type="button"
                onClick={() => setSourcesExpanded((prev) => !prev)}
                className="flex w-full items-center justify-between px-1 py-0.5 text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
              >
                <span>Retrieved Sources ({sources.length})</span>
                {sourcesExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
              </button>

              {sourcesExpanded && (
                <div className="mt-2 space-y-2">
                  {sources.map((src, idx) => (
                    <SourceCard
                      key={`${src.source}-${src.chunk_number}-${idx}`}
                      source={src}
                      defaultOpen={idx === 0}
                    />
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
