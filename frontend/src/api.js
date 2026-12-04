const API_BASE = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");

async function parseErrorDetail(response) {
  try {
    const data = await response.json();
    if (typeof data?.detail === "string") return data.detail;
    if (typeof data?.error === "string") return data.error;
    if (Array.isArray(data?.errors) && data.errors.length > 0) {
      return data.errors.map((e) => e.error || JSON.stringify(e)).join("; ");
    }
  } catch {
    // Ignore JSON parse error
  }
  return `Request failed with status ${response.status}`;
}

export async function fetchHealth() {
  const res = await fetch(`${API_BASE}/api/health`);
  if (!res.ok) {
    throw new Error(await parseErrorDetail(res));
  }
  return res.json();
}

export async function fetchDocuments() {
  const res = await fetch(`${API_BASE}/api/documents`);
  if (!res.ok) {
    throw new Error(await parseErrorDetail(res));
  }
  return res.json();
}

async function readSseStream(response, onEvent) {
  if (!response.body) {
    throw new Error("Streaming response body is unavailable.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || "";

    for (const block of parts) {
      const lines = block.split(/\r?\n/);
      for (const line of lines) {
        if (!line.startsWith("data:")) continue;
        const raw = line.slice(5).trim();
        if (!raw) continue;
        try {
          onEvent(JSON.parse(raw));
        } catch {
          // Ignore malformed chunk
        }
      }
    }
  }

  if (buffer.trim()) {
    for (const line of buffer.split(/\r?\n/)) {
      if (!line.startsWith("data:")) continue;
      const raw = line.slice(5).trim();
      if (!raw) continue;
      try {
        onEvent(JSON.parse(raw));
      } catch {
        // Ignore trailing partial
      }
    }
  }
}

export async function streamChat({
  question,
  topK,
  temperature,
  onSources,
  onToken,
  onDone,
  onError,
  signal,
}) {
  const res = await fetch(`${API_BASE}/api/chat`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify({
      question,
      top_k: topK,
      temperature,
    }),
    signal,
  });

  if (!res.ok) {
    throw new Error(await parseErrorDetail(res));
  }

  await readSseStream(res, (event) => {
    if (event.type === "sources") {
      onSources?.(event.sources || []);
    } else if (event.type === "token") {
      onToken?.(event.content || "");
    } else if (event.type === "done") {
      onDone?.(event);
    } else if (event.type === "error") {
      onError?.(event.error || "Unknown streaming error");
    }
  });
}

export async function uploadPdfs({ files, onProgress, signal }) {
  const formData = new FormData();
  for (const file of files) {
    formData.append("files", file);
  }

  const res = await fetch(`${API_BASE}/api/upload?stream=true`, {
    method: "POST",
    headers: {
      Accept: "text/event-stream",
    },
    body: formData,
    signal,
  });

  if (!res.ok) {
    throw new Error(await parseErrorDetail(res));
  }

  let finalEvent = null;
  await readSseStream(res, (event) => {
    onProgress?.(event);
    if (event.stage === "done" || event.stage === "error") {
      finalEvent = event;
    }
  });

  return finalEvent;
}
