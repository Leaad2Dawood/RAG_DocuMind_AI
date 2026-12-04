import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Menu,
  MessageSquarePlus,
  Send,
  Sparkles,
  Square,
} from "lucide-react";
import { fetchDocuments, fetchHealth, streamChat, uploadPdfs } from "./api";
import ChatMessage from "./components/ChatMessage";
import Sidebar from "./components/Sidebar";

const SESSION_MESSAGES_KEY = "rag_chat_history_v1";
const THEME_STORAGE_KEY = "rag_theme_v1";

const EXAMPLE_QUESTIONS = [
  "What are the standard working hours and core collaboration hours?",
  "How many days of annual leave do employees receive?",
  "What is the remote work and home office allowance policy?",
  "What are the password and information security requirements?",
];

function loadInitialMessages() {
  try {
    const raw = sessionStorage.getItem(SESSION_MESSAGES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((m) => ({ ...m, isStreaming: false }))
      : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [messages, setMessages] = useState(loadInitialMessages);
  const [input, setInput] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);

  const [topK, setTopK] = useState(3);
  const [temperature, setTemperature] = useState(0.2);
  const [darkMode, setDarkMode] = useState(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved) return saved === "dark";
    } catch {
      // Ignore storage errors
    }
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [health, setHealth] = useState(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState(null);

  const [documentsData, setDocumentsData] = useState(null);
  const [docsLoading, setDocsLoading] = useState(true);
  const [docsError, setDocsError] = useState(null);

  const [uploadState, setUploadState] = useState({
    uploading: false,
    progress: 0,
    message: "",
    error: null,
    success: null,
  });

  const abortRef = useRef(null);
  const bottomRef = useRef(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, darkMode ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      const serializable = messages.map((m) => ({ ...m, isStreaming: false }));
      sessionStorage.setItem(SESSION_MESSAGES_KEY, JSON.stringify(serializable));
    } catch {
      // Ignore storage errors
    }
  }, [messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const loadHealthAndDocs = useCallback(async () => {
    setHealthLoading(true);
    setDocsLoading(true);
    setHealthError(null);
    setDocsError(null);

    try {
      const h = await fetchHealth();
      setHealth(h);
    } catch (err) {
      setHealthError(
        err.message || "Backend server is unreachable. Start FastAPI on port 8000."
      );
    } finally {
      setHealthLoading(false);
    }

    try {
      const d = await fetchDocuments();
      setDocumentsData(d);
    } catch (err) {
      setDocsError(err.message || "Unable to fetch indexed documents.");
    } finally {
      setDocsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHealthAndDocs();
  }, [loadHealthAndDocs]);

  async function handleSend(questionOverride) {
    const question = (questionOverride ?? input).trim();
    if (!question || isStreaming) return;

    setInput("");

    const userMsg = {
      id: `user-${Date.now()}`,
      role: "user",
      content: question,
    };

    const assistantId = `assistant-${Date.now() + 1}`;
    const assistantMsg = {
      id: assistantId,
      role: "assistant",
      content: "",
      sources: [],
      isStreaming: true,
      emptyResults: false,
      isUnknown: false,
      error: null,
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChat({
        question,
        topK,
        temperature,
        signal: controller.signal,
        onSources: (sources) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, sources } : m))
          );
        },
        onToken: (token) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId ? { ...m, content: m.content + token } : m
            )
          );
        },
        onDone: (meta) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    isStreaming: false,
                    emptyResults: Boolean(meta?.empty_results),
                    isUnknown: Boolean(meta?.is_unknown),
                  }
                : m
            )
          );
        },
        onError: (errMsg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, isStreaming: false, error: errMsg }
                : m
            )
          );
        },
      });
    } catch (err) {
      if (err.name === "AbortError") {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, isStreaming: false } : m
          )
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  isStreaming: false,
                  error: err.message || "Unexpected network error.",
                }
              : m
          )
        );
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  }

  function handleStop() {
    abortRef.current?.abort();
  }

  function handleNewChat() {
    abortRef.current?.abort();
    setIsStreaming(false);
    setMessages([]);
    try {
      sessionStorage.removeItem(SESSION_MESSAGES_KEY);
    } catch {
      // Ignore storage errors
    }
  }

  async function handleUploadFiles(files) {
    setUploadState({
      uploading: true,
      progress: 5,
      message: `Uploading ${files.length} PDF(s)...`,
      error: null,
      success: null,
    });

    try {
      let lastError = null;
      let completedCount = 0;

      await uploadPdfs({
        files,
        onProgress: (ev) => {
          if (ev.stage === "error") {
            lastError = ev.error || "Upload failed.";
          } else if (ev.stage === "file_done") {
            completedCount += 1;
          }
          setUploadState((prev) => ({
            ...prev,
            progress: ev.overall_progress ?? ev.progress ?? prev.progress,
            message: ev.message || prev.message,
          }));
        },
      });

      if (lastError && completedCount === 0) {
        setUploadState({
          uploading: false,
          progress: 0,
          message: "",
          error: lastError,
          success: null,
        });
      } else {
        setUploadState({
          uploading: false,
          progress: 100,
          message: "",
          error: lastError,
          success: `Successfully indexed ${completedCount} PDF(s).`,
        });
        await loadHealthAndDocs();
      }
    } catch (err) {
      setUploadState({
        uploading: false,
        progress: 0,
        message: "",
        error: err.message || "PDF upload failed.",
        success: null,
      });
    }
  }

  const systemErrors = [];
  if (healthError) systemErrors.push(healthError);
  if (health?.pinecone?.status === "error" && health.pinecone.error) {
    systemErrors.push(`Pinecone: ${health.pinecone.error}`);
  }
  if (health?.groq?.status === "error" && health.groq.error) {
    systemErrors.push(`Groq: ${health.groq.error}`);
  }
  if (health?.embedding_model?.status === "error" && health.embedding_model.error) {
    systemErrors.push(`Embeddings: ${health.embedding_model.error}`);
  }

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <Sidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        documentsData={documentsData}
        docsLoading={docsLoading}
        docsError={docsError}
        onRefreshDocs={loadHealthAndDocs}
        health={health}
        healthLoading={healthLoading}
        onUploadFiles={handleUploadFiles}
        uploadState={uploadState}
        topK={topK}
        onChangeTopK={setTopK}
        temperature={temperature}
        onChangeTemperature={setTemperature}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((prev) => !prev)}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="rounded-lg p-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
              aria-label="Open sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                RAG Document Assistant
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                intfloat/multilingual-e5-large · openai/gpt-oss-20b · top_k={topK}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleNewChat}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-2xs hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            <span>New chat</span>
          </button>
        </header>

        {/* System / API Key / Connectivity Alert Banner */}
        {systemErrors.length > 0 && (
          <div className="border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800 dark:border-rose-900/80 dark:bg-rose-950/60 dark:text-rose-200">
            <div className="mx-auto flex max-w-4xl items-start justify-between gap-3">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <div className="space-y-0.5">
                  {systemErrors.map((err, i) => (
                    <p key={i}>{err}</p>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={loadHealthAndDocs}
                className="shrink-0 rounded-md bg-rose-100 px-2 py-1 font-medium text-rose-800 hover:bg-rose-200 dark:bg-rose-900/70 dark:text-rose-100 dark:hover:bg-rose-900"
              >
                Retry
              </button>
            </div>
          </div>
        )}

        {/* Messages Area */}
        <main className="flex-1 overflow-y-auto px-4 py-6">
          <div className="mx-auto max-w-4xl space-y-6">
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600 dark:bg-indigo-950 dark:text-indigo-400">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h3 className="mt-4 text-lg font-semibold text-slate-900 dark:text-white">
                  Ask anything about your documents
                </h3>
                <p className="mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
                  Answers are grounded strictly in retrieved Pinecone chunks from your indexed PDFs, with source citations and page highlights.
                </p>

                <div className="mt-6 grid w-full max-w-2xl grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {EXAMPLE_QUESTIONS.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => handleSend(q)}
                      className="rounded-xl border border-slate-200 bg-white p-3 text-left text-xs font-medium text-slate-700 shadow-2xs hover:border-indigo-300 hover:bg-indigo-50/40 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-indigo-700 dark:hover:bg-indigo-950/30 transition-colors"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg) => <ChatMessage key={msg.id} message={msg} />)
            )}
            <div ref={bottomRef} />
          </div>
        </main>

        {/* Input Composer */}
        <footer className="border-t border-slate-200 bg-white/90 px-4 py-3 backdrop-blur-xs dark:border-slate-800 dark:bg-slate-900/90">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            className="mx-auto flex max-w-4xl items-end gap-2"
          >
            <textarea
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Ask a question about your indexed documents..."
              className="max-h-36 flex-1 resize-none rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-indigo-500 dark:focus:bg-slate-900"
            />

            {isStreaming ? (
              <button
                type="button"
                onClick={handleStop}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-semibold text-white hover:bg-rose-700 transition-colors"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>Stop</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send</span>
              </button>
            )}
          </form>
        </footer>
      </div>
    </div>
  );
}
