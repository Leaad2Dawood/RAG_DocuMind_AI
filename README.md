# RAG Document Assistant

Web UI and FastAPI backend wrapping the existing PDF extraction, chunking, SentenceTransformer embedding, Pinecone vector search, and Groq LLM pipeline.

## Existing Pipeline Settings (Unchanged)
- **Extraction**: PyMuPDF reads PDFs from `files/` and writes `extracted_text/*.txt` with `--- Page N ---` markers.
- **Chunking**: 1000 characters, 200 overlap.
- **Embeddings**: `intfloat/multilingual-e5-large` (1024 dimensions, normalized, `"passage: "` prefix for documents, `"query: "` prefix for questions).
- **Vector DB**: Pinecone serverless index `rag-vectors` (cosine, AWS `us-east-1`). Vector ID `{filename_stem}-chunk-{i}` with metadata `text`, `source`, `chunk_number`.
- **LLM**: Groq `openai/gpt-oss-20b` (default temperature `0.2`, adjustable in UI).
- **Environment variables (`.env`)**: `PINE_CONE_KEY`, `GROQ_API_KEY`.

## Project Structure
```text
RAG/
├── backend/
│   ├── main.py              # FastAPI app, SSE streaming, CORS, REST routes
│   ├── rag.py               # Shared RAGService wrapping extract/chunk/embed/upsert/query
│   └── requirements.txt     # Backend Python dependencies
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js       # Proxies /api to http://127.0.0.1:8000
│   └── src/
│       ├── App.jsx
│       ├── api.js
│       ├── index.css
│       └── components/
│           ├── ChatMessage.jsx
│           ├── Sidebar.jsx
│           └── SourceCard.jsx
├── files/                   # Uploaded / source PDFs
├── extracted_text/          # Extracted .txt files with page markers
├── requirements.txt         # Root Python dependencies
└── .env                     # PINE_CONE_KEY and GROQ_API_KEY (server-side only)
```

## Setup

### 1. Environment Variables
Ensure `.env` in the repository root contains:
```env
PINE_CONE_KEY=your_pinecone_api_key
GROQ_API_KEY=your_groq_api_key
```

### 2. Backend Setup
From the project root (`RAG/`):
```powershell
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

### 3. Frontend Setup
```powershell
cd frontend
npm install
```

## Running the App

### Terminal 1 — FastAPI Backend (port 8000)
From the project root (`RAG/`):
```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
```

### Terminal 2 — React + Vite Frontend (port 5173)
From `RAG\frontend\`:
```powershell
npm run dev
```

Open **http://localhost:5173** in your browser.
