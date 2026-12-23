"""BM25 and Reciprocal Rank Fusion. Run: python -m pytest tests/test_bm25.py (or python -m tests.test_bm25)."""

from dataclasses import dataclass

from rag.bm25 import BM25Index, reciprocal_rank_fusion, tokenize

DOCS = [
    (0, {"text": "LeNet was developed by Yann LeCun to read zip codes and digits.", "source": "convolutional-networks.md"}),
    (1, {"text": "The encoder is composed of a stack of N = 6 identical layers.", "source": "1706.03762v7.pdf"}),
    (2, {"text": "Residual learning eases the training of very deep networks.", "source": "1512.03385v1.pdf"}),
    (3, {"text": "Vanishing gradients make vanilla RNNs hard to train on long sequences.", "source": "rnn.md"}),
]


def test_tokenize_drops_stopwords_and_single_letters():
    assert tokenize("What is the kernel size K = 3?") == ["kernel", "size", "3"]


def test_exact_names_rank_first():
    index = BM25Index.from_documents(DOCS)
    hits = index.search("Which network did Yann LeCun build?", limit=3)
    assert hits[0].id == 0
    assert hits[0].payload["source"] == "convolutional-networks.md"


def test_numbers_are_searchable():
    index = BM25Index.from_documents(DOCS)
    assert index.search("how many identical layers, 6?", limit=1)[0].id == 1


def test_no_match_returns_nothing():
    index = BM25Index.from_documents(DOCS)
    assert index.search("photosynthesis chlorophyll", limit=3) == []
    assert index.search("what is it?", limit=3) == []


@dataclass
class Point:
    id: int
    score: float = 0.0


def test_fusion_ranks_shared_hits_first_and_dedupes():
    vector = [Point(1), Point(2), Point(3)]
    keyword = [Point(3), Point(4)]
    fused = reciprocal_rank_fusion([vector, keyword], limit=10)
    assert [p.id for p in fused] == [3, 1, 2, 4]
    assert len({p.id for p in fused}) == 4


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("PASS", name)
