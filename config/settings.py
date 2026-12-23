# Embedding Model
EMBEDDING_MODEL = "all-MiniLM-L6-v2"

# LLM
LLM_MODEL = "llama3.1:8b"

# Qdrant
COLLECTION_NAME = "ai_ml_knowledge_base"

# Retrieval
TOP_K = 3
RERANK_CANDIDATES = 10

# Hybrid search: BM25 keyword search alongside vector search, merged with
# Reciprocal Rank Fusion before reranking. Set to False for vector-only.
HYBRID_SEARCH = True
BM25_CANDIDATES = 10
FUSED_CANDIDATES = 12
RRF_K = 60
