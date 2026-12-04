import { useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Database,
  FileText,
  Moon,
  RefreshCw,
  SlidersHorizontal,
  Sun,
  UploadCloud,
  X,
} from "lucide-react";

function SidebarSkeleton() {
  return (
    <div className="space-y-2 animate-pulse">
      <div className="h-10 rounded-lg bg-slate-200 dark:bg-slate-800" />
      <div className="h-10 rounded-lg bg-slate-200 dark:bg-slate-800" />
      <div className="h-10 rounded-lg bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}

export default function Sidebar({
  isOpen,
  onClose,
  documentsData,
  docsLoading,
  docsError,
  onRefreshDocs,
  health,
  healthLoading,
  onUploadFiles,
  uploadState,
  topK,
  onChangeTopK,
  temperature,
  onChangeTemperature,
  darkMode,
  onToggleDarkMode,
}) {
  const fileInputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []).filter((f) =>
      f.name.toLowerCase().endsWith(".pdf")
    );
    if (files.length === 0) return;
    onUploadFiles(files);
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragging(false);
    handleFilesSelected(e.dataTransfer?.files);
  }

  const docs = documentsData?.documents || [];
  const totalVectors = documentsData?.total_vector_count ?? 0;

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-xs lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-80 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 transition-transform duration-200 lg:static lg:translate-x-0 ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-xs">
              <Database className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-sm font-semibold text-slate-900 dark:text-white">
                Knowledge Base
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Pinecone · rag-vectors
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
            aria-label="Close sidebar"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {/* PDF Upload */}
          <section className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Upload PDFs
            </h2>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDrop}
              onClick={() => !uploadState.uploading && fileInputRef.current?.click()}
              className={`cursor-pointer rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
                dragging
                  ? "border-indigo-500 bg-indigo-50/70 dark:bg-indigo-950/30"
                  : "border-slate-300 hover:border-indigo-400 hover:bg-slate-50 dark:border-slate-700 dark:hover:border-indigo-500 dark:hover:bg-slate-800/40"
              } ${uploadState.uploading ? "pointer-events-none opacity-75" : ""}`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleFilesSelected(e.target.files);
                  e.target.value = "";
                }}
              />
              <UploadCloud className="mx-auto h-6 w-6 text-indigo-500" />
              <p className="mt-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                Drop PDF files here or click to browse
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                Extracts, chunks (1000/200), embeds &amp; upserts
              </p>
            </div>

            {uploadState.uploading && (
              <div className="rounded-lg border border-indigo-200 bg-indigo-50/70 p-2.5 dark:border-indigo-900 dark:bg-indigo-950/40">
                <div className="flex items-center justify-between text-xs font-medium text-indigo-900 dark:text-indigo-200">
                  <span className="truncate">{uploadState.message || "Uploading..."}</span>
                  <span className="ml-2 shrink-0">{uploadState.progress}%</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-indigo-200 dark:bg-indigo-900">
                  <div
                    className="h-full rounded-full bg-indigo-600 transition-all duration-200 dark:bg-indigo-400"
                    style={{ width: `${uploadState.progress}%` }}
                  />
                </div>
              </div>
            )}

            {!uploadState.uploading && uploadState.error && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{uploadState.error}</span>
              </div>
            )}

            {!uploadState.uploading && uploadState.success && (
              <div className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-xs text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{uploadState.success}</span>
              </div>
            )}
          </section>

          {/* Indexed Documents & Vector Stats */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Indexed Documents
              </h2>
              <button
                type="button"
                onClick={onRefreshDocs}
                disabled={docsLoading}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                title="Refresh documents"
              >
                <RefreshCw className={`h-3 w-3 ${docsLoading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>

            {docsLoading && !documentsData ? (
              <SidebarSkeleton />
            ) : docsError ? (
              <div className="rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                {docsError}
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/50">
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    Total Vectors
                  </span>
                  <span className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
                    {totalVectors.toLocaleString()}
                  </span>
                </div>

                {docs.length === 0 ? (
                  <p className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                    No documents indexed yet. Upload a PDF above to get started.
                  </p>
                ) : (
                  <ul className="space-y-1.5 max-h-52 overflow-y-auto pr-0.5">
                    {docs.map((doc) => (
                      <li
                        key={doc.source}
                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 bg-white px-2.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-950/60"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <FileText className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
                          <span
                            className="truncate font-medium text-slate-700 dark:text-slate-200"
                            title={doc.source}
                          >
                            {doc.source}
                          </span>
                        </div>
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          {doc.chunk_count} chunks
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>

          {/* Settings */}
          <section className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
            <div className="flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Settings
              </h2>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="top-k-slider" className="font-medium text-slate-700 dark:text-slate-300">
                  Retrieval (top_k)
                </label>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                  {topK}
                </span>
              </div>
              <input
                id="top-k-slider"
                type="range"
                min={1}
                max={10}
                step={1}
                value={topK}
                onChange={(e) => onChangeTopK(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="temp-slider" className="font-medium text-slate-700 dark:text-slate-300">
                  Temperature
                </label>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                  {temperature.toFixed(1)}
                </span>
              </div>
              <input
                id="temp-slider"
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={temperature}
                onChange={(e) => onChangeTemperature(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Theme
              </span>
              <button
                type="button"
                onClick={onToggleDarkMode}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                {darkMode ? (
                  <>
                    <Sun className="h-3.5 w-3.5 text-amber-400" />
                    <span>Light</span>
                  </>
                ) : (
                  <>
                    <Moon className="h-3.5 w-3.5 text-indigo-600" />
                    <span>Dark</span>
                  </>
                )}
              </button>
            </div>
          </section>
        </div>

        {/* Connectivity Status Footer */}
        <div className="border-t border-slate-200 bg-slate-50/70 px-4 py-2.5 text-[11px] dark:border-slate-800 dark:bg-slate-950/60">
          {healthLoading && !health ? (
            <div className="h-4 w-3/4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      health?.pinecone?.status === "ok"
                        ? "bg-emerald-500"
                        : "bg-rose-500"
                    }`}
                  />
                  <span className="text-slate-600 dark:text-slate-300">Pinecone</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      health?.groq?.status === "ok"
                        ? "bg-emerald-500"
                        : "bg-rose-500"
                    }`}
                  />
                  <span className="text-slate-600 dark:text-slate-300">Groq</span>
                </span>
              </div>
              <span className="text-slate-400 dark:text-slate-500 font-mono">
                1024d
              </span>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}
