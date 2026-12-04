import os
from pathlib import Path

from pinecone import Pinecone
from sentence_transformers import SentenceTransformer
from dotenv import load_dotenv

load_dotenv()

# ==============================
# Configuration
# ==============================

PINECONE_API_KEY = os.getenv("PINE_CONE_KEY")

INDEX_NAME = "rag-vectors"
TEXT_FOLDER = "extracted_text"

CHUNK_SIZE = 1000
CHUNK_OVERLAP = 200
BATCH_SIZE = 100

if not PINECONE_API_KEY:
    raise ValueError("PINE_CONE_KEY not found in .env file")


# ==============================
# Initialize Pinecone
# ==============================

pc = Pinecone(api_key=PINECONE_API_KEY)

index = pc.Index(INDEX_NAME)

# Check index dimension
index_stats = index.describe_index_stats()

if index_stats.dimension != 1024:
    raise ValueError(
        f"Expected 1024 dimensions, got {index_stats.dimension}"
    )


# ==============================
# Initialize Embedding Model
# ==============================

model = SentenceTransformer("intfloat/multilingual-e5-large")

print("Embedding model loaded!")
print("Embedding dimensions:",
      model.get_sentence_embedding_dimension())


# ==============================
# Text Chunking
# ==============================

def chunk_text(text):

    chunks = []

    start = 0

    while start < len(text):

        end = start + CHUNK_SIZE

        chunk = text[start:end].strip()

        if chunk:
            chunks.append(chunk)

        start += CHUNK_SIZE - CHUNK_OVERLAP

    return chunks


# ==============================
# Read Text Files
# ==============================

txt_files = sorted(Path(TEXT_FOLDER).glob("*.txt"))

if not txt_files:
    raise FileNotFoundError(
        f"No TXT files found in {TEXT_FOLDER}"
    )


for txt_file in txt_files:

    print("\n" + "=" * 60)
    print(f"Processing: {txt_file.name}")
    print("=" * 60)

    with open(txt_file, "r", encoding="utf-8") as file:
        text = file.read()

    if not text.strip():
        print("Skipping empty file.")
        continue

    # Create chunks
    chunks = chunk_text(text)

    print(f"Total chunks: {len(chunks)}")

    # ==============================
    # Generate Embeddings
    # ==============================

    passages = [
        f"passage: {chunk}" for chunk in chunks
    ]

    embeddings = model.encode(
        passages,
        normalize_embeddings=True,
        show_progress_bar=True
    )

    # ==============================
    # Prepare Pinecone Vectors
    # ==============================

    vectors = []

    for i, (chunk, embedding) in enumerate(
        zip(chunks, embeddings)
    ):

        vectors.append({
            "id": f"{txt_file.stem}-chunk-{i}",
            "values": embedding.tolist(),
            "metadata": {
                "text": chunk,
                "source": txt_file.name,
                "chunk_number": i
            }
        })

    # ==============================
    # Upload in Batches
    # ==============================

    for i in range(0, len(vectors), BATCH_SIZE):

        batch = vectors[i:i + BATCH_SIZE]

        index.upsert(vectors=batch)

        print(
            f"Uploaded {len(batch)} vectors "
            f"({i + len(batch)}/{len(vectors)})"
        )

    print(f"Successfully stored: {txt_file.name}")


# ==============================
# Verify Pinecone Storage
# ==============================

print("\n" + "=" * 60)
print("ALL DOCUMENTS PROCESSED")
print("=" * 60)

stats = index.describe_index_stats()

print("Pinecone Index:", INDEX_NAME)
print("Dimensions:", stats.dimension)
print("Total Vectors:", stats.total_vector_count)
print("Namespaces:", stats.namespaces)