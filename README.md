# University Knowledge Assistant

A Retrieval-Augmented Generation (RAG) assistant that answers questions about AI/ML course material (lecture slides, papers, and notes) and cites the documents it used.

## Stack

- **Backend:** Python, FastAPI, Pydantic
- **Vector database:** Qdrant (local, cosine similarity)
- **Embeddings:** `all-MiniLM-L6-v2` (Sentence Transformers, 384-dim)
- **OCR:** Tesseract via `pytesseract`, for scanned or image-only PDF pages
- **Keyword search:** BM25 (in-memory, no extra dependency)
- **Reranking:** `cross-encoder/ms-marco-MiniLM-L-6-v2`
- **LLM:** Llama 3.1 8B via Ollama (runs locally)
- **Frontend:** React, TypeScript, Vite, Tailwind, served by the Cloudflare Worker `unirag` (see [docs/FRONTEND.md](docs/FRONTEND.md))

## How it works

1. **Ingestion:** PDFs (PyMuPDF) and Markdown files from `data/` are loaded and split into 1000-character chunks with 200-character overlap. PDF pages with little or no text layer (scanned pages, slides saved as images) are rendered at 300 DPI and read with Tesseract OCR. Settings are in `config/settings.py` (`OCR_*`); if Tesseract is not installed, indexing still runs and logs a warning.
2. **Indexing:** chunks are batch-embedded and upserted into Qdrant with their source metadata.
3. **Retrieval (hybrid):** the question is embedded and the top 10 chunks are fetched from Qdrant; at the same time a BM25 keyword index over the same chunks returns its top 10. The two lists are merged with Reciprocal Rank Fusion (k = 60), and a cross-encoder reranks the best 12 down to the top 3. The BM25 index is built in memory from Qdrant's payloads and rebuilds itself when the collection changes; set `HYBRID_SEARCH = False` in `config/settings.py` for vector-only.
4. **Generation:** a grounded prompt instructs the LLM to answer only from the retrieved context (or say it doesn't know).
5. **Response:** the API returns the answer, the source documents with scores, and the number of chunks used.

Requests are logged as structured JSON (retrieval, rerank, and generation timings) to `logs/app.log`.

## Running

```bash
pip install -r requirements.txt
ollama pull llama3.1:8b
# Tesseract for OCR (the program, not a pip package):
#   Windows: install from https://github.com/UB-Mannheim/tesseract/wiki, then set
#            TESSERACT_CMD in config/settings.py if tesseract is not on PATH
#   macOS:   brew install tesseract      Ubuntu: sudo apt install tesseract-ocr

python -m scripts.reindex              # build the Qdrant collection from data/
uvicorn app:app --reload               # API on http://localhost:8000

cd frontend && npm install && npm run dev   # UI on http://localhost:5173 (proxies /api to :8000)
```

The frontend calls the API same-origin under `/api`; the contract it expects is in [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

## Evaluation

`python -m scripts.evaluate_retrieval` runs 15 labelled questions (`eval/test_questions.json`) and reports hit rate@3 for vector-only and hybrid search, each with and without reranking, plus average retrieval, BM25 and rerank latency.

## Deploying to Cloudflare

The `unirag` Worker runs the whole app on Cloudflare, with hybrid search (Vectorize for meaning plus D1 full-text BM25 for keywords, merged with Reciprocal Rank Fusion) and Workers AI for embeddings, reranking and Llama 3.1 8B. See [docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md).

## Roadmap

- Streaming responses
- Agentic / multi-step retrieval
