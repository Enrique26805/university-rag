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

# OCR: pages whose text layer has fewer than OCR_MIN_CHARS characters (scanned
# pages, slides that are images) are rendered and read with Tesseract.
# Needs the Tesseract program installed. If it is missing, indexing still works
# and those pages are skipped with a warning in logs/app.log.
OCR_ENABLED = True
OCR_MIN_CHARS = 50
OCR_DPI = 300
OCR_LANGUAGE = "eng"
# Full path to tesseract if it is not on PATH, e.g. on Windows:
#   r"C:\Program Files\Tesseract-OCR\tesseract.exe"
# The TESSERACT_CMD environment variable overrides this.
TESSERACT_CMD = None
