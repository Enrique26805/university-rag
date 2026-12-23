"""
BM25 keyword search over the chunks already stored in Qdrant.

The index is built in memory from the Qdrant payloads (no extra files, no extra
dependencies, no re-indexing needed) and rebuilt automatically when the number
of points in the collection changes, for example after `python -m scripts.reindex`.

Tokenizing matches the Cloudflare Worker (frontend/worker/rag.ts): lowercase,
Unicode letters and digits, the same short stopword list, single letters
dropped unless they are digits. The Worker also stems words (SQLite FTS5
porter); this version does not, so "training" and "train" are different terms.
"""

import logging
import math
import re
import time
import unicodedata
from collections import Counter
from dataclasses import dataclass, field

logger = logging.getLogger(__name__)

STOPWORDS = frozenset(
    (
        "a an and are as at be but by can could did do does for from had has have how i if in into is it its "
        "me my not of on or our she so than that the their them then there these they this to was we were "
        "what when where which who whom why will with would you your about does did explain describe tell"
    ).split()
)

_WORD = re.compile(r"[^\W_]+", re.UNICODE)
_SCROLL_BATCH = 256


def tokenize(text):
    words = _WORD.findall(unicodedata.normalize("NFKC", text.lower()))
    return [w for w in words if w not in STOPWORDS and (len(w) > 1 or w.isdigit())]


@dataclass
class KeywordHit:
    """Looks like a Qdrant ScoredPoint for the rest of the pipeline (id, payload, score)."""

    id: object
    payload: dict
    score: float


@dataclass
class BM25Index:
    """Okapi BM25 (k1=1.5, b=0.75) over a fixed list of documents."""

    k1: float = 1.5
    b: float = 0.75
    ids: list = field(default_factory=list)
    payloads: list = field(default_factory=list)
    term_freqs: list = field(default_factory=list)
    doc_lengths: list = field(default_factory=list)
    doc_freq: Counter = field(default_factory=Counter)
    avg_length: float = 0.0

    @classmethod
    def from_documents(cls, documents, **kwargs):
        """documents: iterable of (id, payload) where payload has a "text" key."""
        index = cls(**kwargs)
        for point_id, payload in documents:
            tokens = tokenize(payload.get("text", ""))
            counts = Counter(tokens)
            index.ids.append(point_id)
            index.payloads.append(payload)
            index.term_freqs.append(counts)
            index.doc_lengths.append(len(tokens))
            index.doc_freq.update(counts.keys())
        if index.doc_lengths:
            index.avg_length = sum(index.doc_lengths) / len(index.doc_lengths)
        return index

    def __len__(self):
        return len(self.ids)

    def idf(self, term):
        n = len(self.ids)
        df = self.doc_freq.get(term, 0)
        # The "+1" form never goes negative for very common terms.
        return math.log(1 + (n - df + 0.5) / (df + 0.5))

    def search(self, query, limit):
        terms = list(dict.fromkeys(tokenize(query)))
        if not terms or not self.ids:
            return []
        idfs = {t: self.idf(t) for t in terms if t in self.doc_freq}
        if not idfs:
            return []
        scores = []
        for i, counts in enumerate(self.term_freqs):
            score = 0.0
            norm = self.k1 * (1 - self.b + self.b * self.doc_lengths[i] / (self.avg_length or 1))
            for term, idf in idfs.items():
                tf = counts.get(term)
                if tf:
                    score += idf * tf * (self.k1 + 1) / (tf + norm)
            if score > 0:
                scores.append((score, i))
        scores.sort(reverse=True)
        return [KeywordHit(self.ids[i], self.payloads[i], score) for score, i in scores[:limit]]


def load_points(client, collection_name):
    """Read every point's payload from Qdrant, without vectors."""
    offset = None
    while True:
        points, offset = client.scroll(
            collection_name=collection_name,
            limit=_SCROLL_BATCH,
            offset=offset,
            with_payload=True,
            with_vectors=False,
        )
        for point in points:
            yield point.id, point.payload or {}
        if offset is None:
            break


_cache = {}


def get_index(client, collection_name):
    """Return a BM25 index for the collection, rebuilding it when the point count changes."""
    count = client.count(collection_name=collection_name, exact=True).count
    key = (id(client), collection_name)
    cached = _cache.get(key)
    if cached and cached[0] == count:
        return cached[1]

    start = time.perf_counter()
    index = BM25Index.from_documents(load_points(client, collection_name))
    _cache[key] = (count, index)
    logger.info(
        "bm25_index_built",
        extra={
            "event": "bm25_index_built",
            "documents": len(index),
            "build_time_ms": round((time.perf_counter() - start) * 1000, 2),
        },
    )
    return index


def reciprocal_rank_fusion(result_lists, limit, k=60):
    """
    Merge ranked lists by Reciprocal Rank Fusion: each list adds 1 / (k + rank)
    per point, so a chunk found by both retrievers ranks first without comparing
    raw cosine and BM25 scores. Returns points with .score set to the fused score.
    """
    fused = {}
    for results in result_lists:
        for rank, point in enumerate(results, start=1):
            entry = fused.get(point.id)
            if entry is None:
                fused[point.id] = [point, 1 / (k + rank)]
            else:
                entry[1] += 1 / (k + rank)
    ranked = sorted(fused.values(), key=lambda pair: pair[1], reverse=True)[:limit]
    for point, score in ranked:
        point.score = score
    return [point for point, _ in ranked]
