from pinecone import Pinecone
from sentence_transformers import SentenceTransformer
from groq import Groq
from dotenv import load_dotenv
import os

load_dotenv()

# 1. Connect to Pinecone
pc = Pinecone(api_key=os.getenv("PINE_CONE_KEY"))
index = pc.Index("rag-vectors")

# 2. Load embedding model
model = SentenceTransformer("intfloat/multilingual-e5-large")

# 3. Connect to Groq LLM
llm = Groq(api_key=os.getenv("GROQ_API_KEY"))

# 4. Ask a question
question = input("Ask your question: ")

# 5. Convert question into embedding
query_embedding = model.encode(
    "query: " + question,
    normalize_embeddings=True
).tolist()

# 6. Retrieve relevant chunks from Pinecone
results = index.query(
    vector=query_embedding,
    top_k=3,
    include_metadata=True
)

# 7. Extract retrieved text
context = "\n\n".join(
    match["metadata"]["text"]
    for match in results["matches"]
)

# 8. Send context and question to LLM
response = llm.chat.completions.create(
    model="openai/gpt-oss-20b",
    messages=[
        {
            "role": "system",
            "content": (
                "Answer the user's question using only the "
                "provided context. If the answer is not in "
                "the context, say you don't know."
            )
        },
        {
            "role": "user",
            "content": f"""
            Context:
            {context}

            Question:
            {question}
            """
        }
    ],
    temperature=0.2
)

# 9. Display answer
print("\nAnswer:")
print(response.choices[0].message.content)