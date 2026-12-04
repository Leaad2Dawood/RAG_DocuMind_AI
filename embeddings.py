from sentence_transformers import SentenceTransformer

model = SentenceTransformer("BAAI/bge-small-en-v1.5")

embedding = model.encode("Artificial", normalize_embeddings=True)

print(embedding[:5])  # first 5 values only
print("Dimensions:", len(embedding))  # 384