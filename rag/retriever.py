import logging
import time

from sentence_transformers import CrossEncoder

from embeddings.embedder import embed_text
from config.settings import (
    BM25_CANDIDATES,
    FUSED_CANDIDATES,
    HYBRID_SEARCH,
    RERANK_CANDIDATES,
    RRF_K,
    TOP_K,
)
from rag.bm25 import get_index, reciprocal_rank_fusion
from vector_db.qdrant_store import COLLECTION_NAME

logger = logging.getLogger(__name__)

_reranker = None


def get_reranker():
    """Lazily create and cache the cross-encoder reranker on first use."""
    global _reranker
    if _reranker is None:
        _reranker = CrossEncoder("cross-encoder/ms-marco-MiniLM-L-6-v2")
    return _reranker


def keyword_search(question, client, limit=BM25_CANDIDATES):
    """BM25 search over the same chunks. Never raises: a failure means no keyword hits."""
    start = time.perf_counter()
    try:
        hits = get_index(client, COLLECTION_NAME).search(question, limit)
    except Exception as e:
        logger.warning(
            "keyword_search_failed",
            extra={"event": "keyword_search_failed", "error_type": type(e).__name__},
        )
        return []
    logger.info(
        "keyword_search_completed",
        extra={
            "event": "keyword_search_completed",
            "keyword_time_ms": round((time.perf_counter() - start) * 1000, 2),
            "chunks_retrieved": len(hits),
            "top_score": hits[0].score if hits else None,
        },
    )
    return hits


def retrieve_context(question, client, top_k=TOP_K, rerank=True, hybrid=HYBRID_SEARCH):

    start = time.perf_counter()

    query_embedding = embed_text(question)

    results = client.query_points(
        collection_name=COLLECTION_NAME,
        query=query_embedding.tolist(),
        limit=RERANK_CANDIDATES if (rerank or hybrid) else top_k
    )

    retrieval_time_ms = round((time.perf_counter() - start) * 1000, 2)
    chunks_retrieved = len(results.points)
    top_score = results.points[0].score if chunks_retrieved else None

    logger.info(
        "retrieval_completed",
        extra={
            "event": "retrieval_completed",
            "retrieval_time_ms": retrieval_time_ms,
            "chunks_retrieved": chunks_retrieved,
            "top_score": top_score,
        },
    )

    candidates = results.points
    if hybrid:
        keyword_hits = keyword_search(question, client)
        candidates = reciprocal_rank_fusion(
            [results.points, keyword_hits], limit=FUSED_CANDIDATES, k=RRF_K
        )

    if not rerank or not candidates:
        return candidates[:top_k]

    rerank_start = time.perf_counter()

    pairs = [(question, point.payload["text"]) for point in candidates]
    scores = get_reranker().predict(pairs)

    reranked = sorted(zip(candidates, scores), key=lambda pair: pair[1], reverse=True)
    top_reranked = reranked[:top_k]

    for point, score in top_reranked:
        point.score = float(score)

    rerank_time_ms = round((time.perf_counter() - rerank_start) * 1000, 2)
    candidates_reranked = len(candidates)
    top_rerank_score = top_reranked[0][1] if top_reranked else None

    logger.info(
        "rerank_completed",
        extra={
            "event": "rerank_completed",
            "rerank_time_ms": rerank_time_ms,
            "candidates_reranked": candidates_reranked,
            "top_rerank_score": float(top_rerank_score) if top_rerank_score is not None else None,
        },
    )

    return [point for point, _ in top_reranked]
