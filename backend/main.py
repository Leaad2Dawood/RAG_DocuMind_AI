"""FastAPI server wrapping the RAG pipeline."""

from __future__ import annotations

import json
from contextlib import asynccontextmanager
from typing import Any, Iterator

from fastapi import FastAPI, File, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

try:
    from .rag import DEFAULT_TEMPERATURE, DEFAULT_TOP_K, rag_service
except ImportError:
    from rag import DEFAULT_TEMPERATURE, DEFAULT_TOP_K, rag_service


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize embedding model, Pinecone index, and Groq client once at startup."""
    rag_service.initialize()
    yield


app = FastAPI(
    title="RAG Assistant API",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    question: str = Field(..., min_length=1, description="User question")
    top_k: int = Field(default=DEFAULT_TOP_K, ge=1, le=10)
    temperature: float = Field(default=DEFAULT_TEMPERATURE, ge=0.0, le=1.0)


def _sse_format(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


@app.get("/api/health")
def health() -> dict[str, Any]:
    """Check embedding model, Pinecone, and Groq connectivity without exposing keys."""
    return rag_service.check_health()


@app.get("/api/documents")
def documents() -> dict[str, Any]:
    """List indexed document sources and total vector count from Pinecone."""
    try:
        return rag_service.list_documents()
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Failed to list documents: {exc}") from exc


@app.post("/api/chat")
def chat(body: ChatRequest) -> StreamingResponse:
    """Retrieve top_k chunks from Pinecone and stream the Groq answer via SSE."""
    question = body.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question cannot be empty.")

    def event_stream() -> Iterator[str]:
        for event in rag_service.stream_chat(
            question=question,
            top_k=body.top_k,
            temperature=body.temperature,
        ):
            yield _sse_format(event)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/upload")
async def upload(
    request: Request,
    stream: bool = Query(default=False),
    files: list[UploadFile] | None = File(default=None),
    file: UploadFile | None = File(default=None),
) -> Any:
    """Accept one or more PDFs and run extract -> chunk -> embed -> upsert."""
    incoming: list[UploadFile] = []
    if files:
        incoming.extend(files)
    if file is not None:
        incoming.append(file)

    if not incoming:
        raise HTTPException(status_code=400, detail="No PDF file provided.")

    loaded_files: list[tuple[str, bytes]] = []
    for item in incoming:
        raw_bytes = await item.read()
        loaded_files.append((item.filename or "document.pdf", raw_bytes))

    accept_header = request.headers.get("accept", "")
    wants_sse = stream or "text/event-stream" in accept_header

    if wants_sse:
        def upload_stream() -> Iterator[str]:
            total_files = len(loaded_files)
            completed: list[dict[str, Any]] = []
            had_error = False

            for idx, (fname, raw) in enumerate(loaded_files):
                for event in rag_service.ingest_pdf_stream(fname, raw):
                    overall = int(((idx + (event.get("progress", 0) / 100.0)) / total_files) * 100)
                    enriched = {
                        **event,
                        "file_index": idx + 1,
                        "total_files": total_files,
                        "overall_progress": min(100, overall),
                    }
                    yield _sse_format(enriched)
                    if event.get("stage") == "file_done":
                        completed.append(enriched)
                    elif event.get("stage") == "error":
                        had_error = True

            yield _sse_format(
                {
                    "stage": "done" if not had_error or completed else "error",
                    "overall_progress": 100,
                    "completed": completed,
                    "had_error": had_error,
                }
            )

        return StreamingResponse(
            upload_stream(),
            media_type="text/event-stream",
            headers={
                "Cache-Control": "no-cache",
                "Connection": "keep-alive",
                "X-Accel-Buffering": "no",
            },
        )

    results: list[dict[str, Any]] = []
    errors: list[dict[str, Any]] = []
    for fname, raw in loaded_files:
        for event in rag_service.ingest_pdf_stream(fname, raw):
            if event.get("stage") == "file_done":
                results.append(event)
            elif event.get("stage") == "error":
                errors.append(event)

    if errors and not results:
        return JSONResponse(status_code=400, content={"status": "error", "errors": errors})

    return {
        "status": "partial" if errors else "ok",
        "files": results,
        "errors": errors,
    }
