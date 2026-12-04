from pinecone import Pinecone
from dotenv import load_dotenv
import os

# Load environment variables
load_dotenv()

pinecone_key = os.getenv("PINE_CONE_KEY")

# Initialize Pinecone
pc = Pinecone(api_key=pinecone_key)

# Get index information
index_info = pc.describe_index("rag")
print("Index Information:")
print(index_info)

# Connect to index
index = pc.Index("rag")

# Get index statistics
print("\nIndex Statistics:")
print(index.describe_index_stats())