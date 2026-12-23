# University Knowledge Assistant

A Retrieval-Augmented Generation (RAG) assistant that answers questions about AI/ML course material (lecture slides, papers, and notes) and cites the documents it used.

## Stack

- **Backend:** Python, FastAPI, Pydantic
- **Vector database:** Qdrant (local, cosine similarity)
- **Embeddings:** `all-MiniLM-L6-v2` (Sentence Transformers, 384-dim)
- **Reranking:** `cross-encoder/ms-marco-MiniLM-L-6-v2`
- **LLM:** Llama 3.1 8B via Ollama (runs locally)
- **Frontend:** React, TypeScript, Vite, Tailwind, served by the Cloudflare Worker `unirag` (see [docs/FRONTEND.md](docs/FRONTEND.md))

## How it works

1. **Ingestion:** PDFs (PyMuPDF) and Markdown files from `data/` are loaded and split into 1000-character chunks with 200-character overlap.
2. **Indexing:** chunks are batch-embedded and upserted into Qdrant with their source metadata.
3. **Retrieval:** the question is embedded, the top 10 candidates are fetched from Qdrant, then reranked by a cross-encoder down to the top 3.
4. **Generation:** a grounded prompt instructs the LLM to answer only from the retrieved context (or say it doesn't know).
5. **Response:** the API returns the answer, the source documents with scores, and the number of chunks used.

Requests are logged as structured JSON (retrieval, rerank, and generation timings) to `logs/app.log`.

## Running

```bash
pip install -r requirements.txt
ollama pull llama3.1:8b

python -m scripts.reindex              # build the Qdrant collection from data/
uvicorn app:app --reload               # API on http://localhost:8000

cd frontend && npm install && npm run dev   # UI on http://localhost:5173 (proxies /api to :8000)
```

The frontend calls the API same-origin under `/api`; the contract it expects is in [docs/API_CONTRACT.md](docs/API_CONTRACT.md).

## Evaluation

`python -m scripts.evaluate_retrieval` runs 15 labelled questions (`eval/test_questions.json`) and reports hit rate@3 with and without reranking, plus average retrieval and rerank latency.

## Deploying to Cloudflare

The `unirag` Worker runs the whole app on Cloudflare, with hybrid search (Vectorize for meaning plus D1 full-text BM25 for keywords, merged with Reciprocal Rank Fusion) and Workers AI for embeddings, reranking and Llama 3.1 8B. See [docs/DEPLOY_CLOUDFLARE.md](docs/DEPLOY_CLOUDFLARE.md).

## Roadmap

- Hybrid search (BM25 + dense) in the local Python app (the Cloudflare version already has it)
- Streaming responses
- Agentic / multi-step retrieval
