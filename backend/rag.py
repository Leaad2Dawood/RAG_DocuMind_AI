"""Core RAG service wrapping the existing PDF extraction, chunking,
SentenceTransformer embeddings, Pinecone vector index, and Groq LLM pipeline.
"""

from __future__ import annotations

import inspect
import os
import re
import threading
from pathlib import Path
from typing import Any, Iterator

import pymupdf as fitz
import safetensors
import transformers.modeling_utils as _tf_modeling_utils
from dotenv import load_dotenv
from groq import Groq
from pinecone import Pinecone
from sentence_transformers import SentenceTransformer

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ENV_PATH = PROJECT_ROOT / ".env"
FILES_DIR = PROJECT_ROOT / "files"
EXTRACTED_TEXT_DIR = PROJECT_ROOT / "extracted_text"

INDEX_NAME = "rag-vectors"
EMBEDDING_MODEL_NAME = "intfloat/multilingual-e5-large"
EMBEDDING_DIMENSIONS = 1024
LLM_MODEL_NAME = "openai/gpt-oss-20b"

CHUNK_SIZE = 1000
CHUNK_OVERLAP = 200
BATCH_SIZE = 100

DEFAULT_TOP_K = 3
DEFAULT_TEMPERATURE = 0.2

SYSTEM_PROMPT = (
    "Answer the user's question using only the "
    "provided context. If the answer is not in "
    "the context, say you don't know."
)

PAGE_MARKER_RE = re.compile(r"---\s*Page\s+(\d+)\s*---")


def extract_page_numbers(text: str) -> list[int]:
    """Return sorted unique page numbers referenced by '--- Page N ---' markers."""
    seen: set[int] = set()
    ordered: list[int] = []
    for match in PAGE_MARKER_RE.finditer(text):
        page_num = int(match.group(1))
        if page_num not in seen:
            seen.add(page_num)
            ordered.append(page_num)
    return ordered


def chunk_text(text: str) -> list[str]:
    """Split text into overlapping character chunks matching store_to_pinecone.py."""
    chunks: list[str] = []
    start = 0

    while start < len(text):
        end = start + CHUNK_SIZE
        chunk = text[start:end].strip()
        if chunk:
            chunks.append(chunk)
        start += CHUNK_SIZE - CHUNK_OVERLAP

    return chunks


def extract_pdf_to_text(pdf_path: Path, output_dir: Path = EXTRACTED_TEXT_DIR) -> tuple[Path, str]:
    """Extract PDF pages with PyMuPDF and save text with '--- Page N ---' markers."""
    output_dir.mkdir(parents=True, exist_ok=True)

    doc = fitz.open(pdf_path)
    extracted_text = ""
    try:
        for page_number, page in enumerate(doc, start=1):
            text = page.get_text()
            extracted_text += f"\n--- Page {page_number} ---\n"
            extracted_text += text
    finally:
        doc.close()

    output_name = pdf_path.stem + ".txt"
    output_path = output_dir / output_name
    output_path.write_text(extracted_text, encoding="utf-8")
    return output_path, extracted_text


def _is_unknown_answer(answer: str) -> bool:
    """Detect when the LLM indicates the answer is not in the context."""
    lowered = answer.lower()
    phrases = (
        "don't know",
        "do not know",
        "not in the context",
        "not in the provided context",
        "cannot determine from the provided context",
    )
    return any(p in lowered for p in phrases)


class RAGService:
    """Manages shared embedding model, Pinecone index, and Groq LLM clients."""

    def __init__(self) -> None:
        self.embedding_model: SentenceTransformer | None = None
        self.embedding_error: str | None = None

        self.pc: Pinecone | None = None
        self.index: Any = None
        self.pinecone_key_present: bool = False
        self.pinecone_init_error: str | None = None

        self.groq_client: Groq | None = None
        self.groq_key_present: bool = False
        self.groq_init_error: str | None = None

        self._encode_lock = threading.Lock()
        self._initialized = False

    def initialize(self) -> None:
        """Load environment variables, embedding model, Pinecone index, and Groq client once."""
        if self._initialized:
            return

        load_dotenv(dotenv_path=ENV_PATH, override=False)
        FILES_DIR.mkdir(parents=True, exist_ok=True)
        EXTRACTED_TEXT_DIR.mkdir(parents=True, exist_ok=True)

        pinecone_key = (os.getenv("PINE_CONE_KEY") or "").strip()
        groq_key = (os.getenv("GROQ_API_KEY") or "").strip()

        self.pinecone_key_present = bool(pinecone_key)
        self.groq_key_present = bool(groq_key)

        if pinecone_key:
            try:
                self.pc = Pinecone(api_key=pinecone_key)
                self.index = self.pc.Index(INDEX_NAME)
            except Exception as exc:
                self.pinecone_init_error = str(exc)
        else:
            self.pinecone_init_error = "PINE_CONE_KEY not found in .env"

        if groq_key:
            try:
                self.groq_client = Groq(api_key=groq_key)
            except Exception as exc:
                self.groq_init_error = str(exc)
        else:
            self.groq_init_error = "GROQ_API_KEY not found in .env"

        try:
            # safetensors 0.8.0 + torch 2.15 on Windows can segfault with default mmap backend
            if os.name == "nt" and "backend" in inspect.signature(safetensors.safe_open).parameters:
                orig_safe_open = safetensors.safe_open
                _tf_modeling_utils.safe_open = lambda *args, **kwargs: orig_safe_open(
                    *args, **{**kwargs, "backend": kwargs.get("backend", "pread")}
                )
            self.embedding_model = SentenceTransformer(EMBEDDING_MODEL_NAME)
        except Exception as exc:
            self.embedding_error = str(exc)

        self._initialized = True

    def _require_pinecone(self) -> Any:
        if not self.pinecone_key_present:
            raise RuntimeError("Missing PINE_CONE_KEY in .env file.")
        if self.index is None:
            raise RuntimeError(
                f"Pinecone client is not initialized: {self.pinecone_init_error or 'unknown error'}"
            )
        return self.index

    def _require_groq(self) -> Groq:
        if not self.groq_key_present:
            raise RuntimeError("Missing GROQ_API_KEY in .env file.")
        if self.groq_client is None:
            raise RuntimeError(
                f"Groq client is not initialized: {self.groq_init_error or 'unknown error'}"
            )
        return self.groq_client

    def _require_embedding_model(self) -> SentenceTransformer:
        if self.embedding_model is None:
            raise RuntimeError(
                f"Embedding model failed to load: {self.embedding_error or 'not initialized'}"
            )
        return self.embedding_model

    def check_health(self) -> dict[str, Any]:
        """Verify embedding model, Pinecone connectivity, and Groq connectivity."""
        embedding_status: dict[str, Any] = {
            "status": "ok" if self.embedding_model is not None else "error",
            "model": EMBEDDING_MODEL_NAME,
            "dimensions": EMBEDDING_DIMENSIONS,
        }
        if self.embedding_error:
            embedding_status["error"] = self.embedding_error

        pinecone_status: dict[str, Any] = {
            "status": "error",
            "index": INDEX_NAME,
            "key_configured": self.pinecone_key_present,
        }
        if not self.pinecone_key_present:
            pinecone_status["error"] = "PINE_CONE_KEY is missing from .env"
        elif self.index is None:
            pinecone_status["error"] = self.pinecone_init_error or "Failed to initialize Pinecone"
        else:
            try:
                stats = self.index.describe_index_stats()
                pinecone_status["status"] = "ok"
                pinecone_status["dimension"] = getattr(stats, "dimension", None)
                pinecone_status["total_vector_count"] = getattr(stats, "total_vector_count", 0)
            except Exception as exc:
                pinecone_status["error"] = f"Pinecone unreachable: {exc}"

        groq_status: dict[str, Any] = {
            "status": "error",
            "model": LLM_MODEL_NAME,
            "key_configured": self.groq_key_present,
        }
        if not self.groq_key_present:
            groq_status["error"] = "GROQ_API_KEY is missing from .env"
        elif self.groq_client is None:
            groq_status["error"] = self.groq_init_error or "Failed to initialize Groq"
        else:
            try:
                self.groq_client.models.list()
                groq_status["status"] = "ok"
            except Exception as exc:
                groq_status["error"] = f"Groq unreachable: {exc}"

        all_ok = (
            embedding_status["status"] == "ok"
            and pinecone_status["status"] == "ok"
            and groq_status["status"] == "ok"
        )
        return {
            "status": "ok" if all_ok else "degraded",
            "embedding_model": embedding_status,
            "pinecone": pinecone_status,
            "groq": groq_status,
        }

    def list_documents(self) -> dict[str, Any]:
        """List indexed source documents and vector counts from Pinecone stats and metadata."""
        index = self._require_pinecone()
        try:
            stats = index.describe_index_stats()
        except Exception as exc:
            raise RuntimeError(f"Pinecone unreachable while reading index stats: {exc}") from exc

        total_vector_count = int(getattr(stats, "total_vector_count", 0) or 0)
        dimension = getattr(stats, "dimension", EMBEDDING_DIMENSIONS)

        namespaces_obj = getattr(stats, "namespaces", None) or {}
        namespace_names = list(namespaces_obj.keys()) if hasattr(namespaces_obj, "keys") else [""]
        if not namespace_names:
            namespace_names = [""]

        # Group vector IDs by document stem ("{stem}-chunk-{i}")
        groups: dict[str, dict[str, Any]] = {}
        orphan_ids: list[str] = []

        try:
            for ns in namespace_names:
                for page in index.list(namespace=ns):
                    raw_vectors = getattr(page, "vectors", page) or []
                    for item in raw_vectors:
                        vid = getattr(item, "id", None) or str(item)
                        if "-chunk-" in vid:
                            stem = vid.rsplit("-chunk-", 1)[0]
                            entry = groups.setdefault(
                                stem,
                                {"stem": stem, "chunk_count": 0, "rep_id": vid, "namespace": ns},
                            )
                            entry["chunk_count"] += 1
                            if vid.endswith("-chunk-0"):
                                entry["rep_id"] = vid
                        else:
                            orphan_ids.append(vid)
        except Exception as exc:
            raise RuntimeError(f"Failed to list Pinecone vector IDs: {exc}") from exc

        # Fetch representative vector metadata to retrieve exact `source` names stored in Pinecone
        source_by_stem: dict[str, str] = {}
        rep_by_ns: dict[str, list[tuple[str, str]]] = {}
        for stem, info in groups.items():
            rep_by_ns.setdefault(info["namespace"], []).append((stem, info["rep_id"]))

        for ns, pairs in rep_by_ns.items():
            for i in range(0, len(pairs), BATCH_SIZE):
                batch_pairs = pairs[i : i + BATCH_SIZE]
                ids = [rep_id for _, rep_id in batch_pairs]
                try:
                    fetched = index.fetch(ids=ids, namespace=ns)
                    vectors_map = getattr(fetched, "vectors", {}) or {}
                    for stem, rep_id in batch_pairs:
                        vec = vectors_map.get(rep_id)
                        meta = getattr(vec, "metadata", None) or {}
                        source_name = meta.get("source")
                        if source_name:
                            source_by_stem[stem] = str(source_name)
                except Exception:
                    # Fall back to stem-derived name if metadata fetch fails
                    pass

        documents: list[dict[str, Any]] = []
        for stem in sorted(groups.keys()):
            info = groups[stem]
            source_name = source_by_stem.get(stem, f"{stem}.txt")
            pdf_exists = (FILES_DIR / f"{stem}.pdf").exists()
            documents.append(
                {
                    "source": source_name,
                    "stem": stem,
                    "chunk_count": info["chunk_count"],
                    "has_pdf": pdf_exists,
                }
            )

        if orphan_ids:
            # Handle any non-standard IDs by fetching metadata in batches
            by_source: dict[str, int] = {}
            for i in range(0, len(orphan_ids), BATCH_SIZE):
                fetched = index.fetch(ids=orphan_ids[i : i + BATCH_SIZE])
                vectors_map = getattr(fetched, "vectors", {}) or {}
                for vid, vec in vectors_map.items():
                    meta = getattr(vec, "metadata", None) or {}
                    src = str(meta.get("source") or vid)
                    by_source[src] = by_source.get(src, 0) + 1
            for src, count in sorted(by_source.items()):
                documents.append(
                    {
                        "source": src,
                        "stem": Path(src).stem,
                        "chunk_count": count,
                        "has_pdf": (FILES_DIR / f"{Path(src).stem}.pdf").exists(),
                    }
                )

        return {
            "index_name": INDEX_NAME,
            "dimension": dimension,
            "total_vector_count": total_vector_count,
            "documents": documents,
        }

    def retrieve(self, question: str, top_k: int = DEFAULT_TOP_K) -> list[dict[str, Any]]:
        """Encode query with 'query: ' prefix and return top_k Pinecone matches."""
        index = self._require_pinecone()
        model = self._require_embedding_model()

        with self._encode_lock:
            query_embedding = model.encode(
                "query: " + question,
                normalize_embeddings=True,
            ).tolist()

        try:
            results = index.query(
                vector=query_embedding,
                top_k=top_k,
                include_metadata=True,
            )
        except Exception as exc:
            raise RuntimeError(f"Pinecone query failed: {exc}") from exc

        matches = results.get("matches", []) if isinstance(results, dict) else getattr(results, "matches", [])
        sources: list[dict[str, Any]] = []
        for match in matches or []:
            meta = match.get("metadata", {}) if isinstance(match, dict) else getattr(match, "metadata", {}) or {}
            score = match.get("score", 0.0) if isinstance(match, dict) else getattr(match, "score", 0.0)
            text = str(meta.get("text", ""))
            source = str(meta.get("source", "unknown"))
            raw_chunk_num = meta.get("chunk_number", 0)
            try:
                chunk_number = int(raw_chunk_num)
            except (TypeError, ValueError):
                chunk_number = 0

            sources.append(
                {
                    "text": text,
                    "source": source,
                    "chunk_number": chunk_number,
                    "score": float(score or 0.0),
                    "pages": extract_page_numbers(text),
                }
            )
        return sources

    def stream_chat(
        self,
        question: str,
        top_k: int = DEFAULT_TOP_K,
        temperature: float = DEFAULT_TEMPERATURE,
    ) -> Iterator[dict[str, Any]]:
        """Retrieve relevant chunks and stream the Groq LLM completion token by token."""
        try:
            groq_client = self._require_groq()
            sources = self.retrieve(question=question, top_k=top_k)
        except Exception as exc:
            yield {"type": "error", "error": str(exc)}
            return

        yield {"type": "sources", "sources": sources}

        if not sources:
            fallback = "I don't know. No relevant context was found in the vector index."
            yield {"type": "token", "content": fallback}
            yield {"type": "done", "empty_results": True, "is_unknown": True}
            return

        context = "\n\n".join(item["text"] for item in sources)
        user_content = f"""
            Context:
            {context}

            Question:
            {question}
            """

        full_answer = ""
        try:
            stream = groq_client.chat.completions.create(
                model=LLM_MODEL_NAME,
                messages=[
                    {"role": "system", "content": SYSTEM_PROMPT},
                    {"role": "user", "content": user_content},
                ],
                temperature=temperature,
                stream=True,
            )
            for chunk in stream:
                choices = getattr(chunk, "choices", None) or []
                if not choices:
                    continue
                delta = getattr(choices[0], "delta", None)
                content = getattr(delta, "content", None) if delta is not None else None
                if content:
                    full_answer += content
                    yield {"type": "token", "content": content}
        except Exception as exc:
            yield {"type": "error", "error": f"Groq completion failed: {exc}"}
            return

        yield {
            "type": "done",
            "empty_results": False,
            "is_unknown": _is_unknown_answer(full_answer),
        }

    def ingest_pdf_stream(self, filename: str, content: bytes) -> Iterator[dict[str, Any]]:
        """Run extract -> chunk -> embed -> upsert for a single PDF, yielding progress."""
        safe_name = Path(filename).name
        if not safe_name.lower().endswith(".pdf"):
            yield {
                "stage": "error",
                "filename": safe_name,
                "progress": 0,
                "error": f"Only PDF files are supported (got '{safe_name}').",
            }
            return
        if not content:
            yield {
                "stage": "error",
                "filename": safe_name,
                "progress": 0,
                "error": f"Uploaded file '{safe_name}' is empty.",
            }
            return

        try:
            index = self._require_pinecone()
            model = self._require_embedding_model()
        except Exception as exc:
            yield {
                "stage": "error",
                "filename": safe_name,
                "progress": 0,
                "error": str(exc),
            }
            return

        yield {
            "stage": "saving",
            "filename": safe_name,
            "progress": 10,
            "message": f"Saving {safe_name}...",
        }

        FILES_DIR.mkdir(parents=True, exist_ok=True)
        pdf_path = FILES_DIR / safe_name
        pdf_path.write_bytes(content)

        yield {
            "stage": "extracting",
            "filename": safe_name,
            "progress": 25,
            "message": f"Extracting text from {safe_name} with PyMuPDF...",
        }

        try:
            txt_path, extracted_text = extract_pdf_to_text(pdf_path, EXTRACTED_TEXT_DIR)
        except Exception as exc:
            yield {
                "stage": "error",
                "filename": safe_name,
                "progress": 25,
                "error": f"PDF text extraction failed for '{safe_name}': {exc}",
            }
            return

        if not extracted_text.strip():
            yield {
                "stage": "error",
                "filename": safe_name,
                "progress": 30,
                "error": f"No extractable text found in '{safe_name}'.",
            }
            return

        yield {
            "stage": "chunking",
            "filename": safe_name,
            "progress": 45,
            "message": "Chunking text (1000 chars, 200 overlap)...",
        }

        chunks = chunk_text(extracted_text)
        if not chunks:
            yield {
                "stage": "error",
                "filename": safe_name,
                "progress": 45,
                "error": f"No non-empty chunks generated for '{safe_name}'.",
            }
            return

        yield {
            "stage": "embedding",
            "filename": safe_name,
            "progress": 65,
            "chunks_count": len(chunks),
            "message": f"Generating embeddings for {len(chunks)} chunks...",
        }

        try:
            passages = [f"passage: {chunk}" for chunk in chunks]
            with self._encode_lock:
                embeddings = model.encode(
                    passages,
                    normalize_embeddings=True,
                    show_progress_bar=False,
                )
        except Exception as exc:
            yield {
                "stage": "error",
                "filename": safe_name,
                "progress": 65,
                "error": f"Embedding generation failed: {exc}",
            }
            return

        vectors = [
            {
                "id": f"{txt_path.stem}-chunk-{i}",
                "values": embedding.tolist(),
                "metadata": {
                    "text": chunk,
                    "source": txt_path.name,
                    "chunk_number": i,
                },
            }
            for i, (chunk, embedding) in enumerate(zip(chunks, embeddings))
        ]

        try:
            index_stats = index.describe_index_stats()
            if getattr(index_stats, "dimension", None) != EMBEDDING_DIMENSIONS:
                yield {
                    "stage": "error",
                    "filename": safe_name,
                    "progress": 75,
                    "error": f"Expected {EMBEDDING_DIMENSIONS} dimensions, got {getattr(index_stats, 'dimension', None)}",
                }
                return

            total_batches = max(1, (len(vectors) + BATCH_SIZE - 1) // BATCH_SIZE)
            uploaded = 0
            for batch_idx, start in enumerate(range(0, len(vectors), BATCH_SIZE), start=1):
                batch = vectors[start : start + BATCH_SIZE]
                index.upsert(vectors=batch)
                uploaded += len(batch)
                pct = 75 + int(20 * (batch_idx / total_batches))
                yield {
                    "stage": "upserting",
                    "filename": safe_name,
                    "progress": pct,
                    "chunks_count": len(chunks),
                    "vectors_upserted": uploaded,
                    "message": f"Upserted {uploaded}/{len(vectors)} vectors to Pinecone...",
                }

            updated_stats = index.describe_index_stats()
            total_vector_count = int(getattr(updated_stats, "total_vector_count", 0) or 0)
        except Exception as exc:
            yield {
                "stage": "error",
                "filename": safe_name,
                "progress": 80,
                "error": f"Pinecone upsert failed: {exc}",
            }
            return

        yield {
            "stage": "file_done",
            "filename": safe_name,
            "source": txt_path.name,
            "progress": 100,
            "chunks_count": len(chunks),
            "vectors_upserted": len(vectors),
            "total_vector_count": total_vector_count,
            "message": f"Indexed {safe_name} ({len(vectors)} chunks).",
        }


rag_service = RAGService()
