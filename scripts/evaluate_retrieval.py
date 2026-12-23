"""
Evaluate retrieval hit rate and latency: vector-only vs. hybrid (vector + BM25),
each with and without cross-encoder reranking.

Run from the project root:
    python -m scripts.evaluate_retrieval
"""

import json
from pathlib import Path

from config.logging_config import configure_logging
from rag.retriever import retrieve_context
from vector_db.qdrant_store import create_client

TEST_QUESTIONS_PATH = Path("eval/test_questions.json")
LOG_PATH = Path("logs/app.log")


def load_questions():
    with open(TEST_QUESTIONS_PATH, encoding="utf-8") as f:
        return json.load(f)


def read_new_log_events(handle):
    """Parse any complete JSON log lines appended since the last read."""
    events = []
    for line in handle:
        line = line.strip()
        if not line:
            continue
        events.append(json.loads(line))
    return events


def find_event(events, name):
    for event in events:
        if event.get("event") == name:
            return event
    return None


def is_hit(chunks, expected_source):
    return any(expected_source in chunk.payload.get("source", "") for chunk in chunks)


def main():
    configure_logging()
    client = create_client()
    questions = load_questions()

    # Only read log lines produced by this run.
    log_file = open(LOG_PATH, "r", encoding="utf-8")
    log_file.seek(0, 2)

    rows = []
    retrieval_times = []
    keyword_times = []
    rerank_times = []

    try:
        for item in questions:
            question = item["question"]
            expected_source = item["expected_source"]

            hybrid_reranked = retrieve_context(question, client, rerank=True, hybrid=True)
            events = read_new_log_events(log_file)
            retrieval_event = find_event(events, "retrieval_completed")
            keyword_event = find_event(events, "keyword_search_completed")
            rerank_event = find_event(events, "rerank_completed")
            if retrieval_event:
                retrieval_times.append(retrieval_event["retrieval_time_ms"])
            if keyword_event:
                keyword_times.append(keyword_event["keyword_time_ms"])
            if rerank_event:
                rerank_times.append(rerank_event["rerank_time_ms"])

            runs = {
                "vector_raw": retrieve_context(question, client, rerank=False, hybrid=False),
                "vector_rerank": retrieve_context(question, client, rerank=True, hybrid=False),
                "hybrid_raw": retrieve_context(question, client, rerank=False, hybrid=True),
            }
            read_new_log_events(log_file)  # drain, not used for averages

            row = {"question": question, "expected_source": expected_source}
            for name, chunks in runs.items():
                row[name] = is_hit(chunks, expected_source)
            row["hybrid_rerank"] = is_hit(hybrid_reranked, expected_source)
            rows.append(row)
    finally:
        log_file.close()
        client.close()

    print_report(rows, retrieval_times, keyword_times, rerank_times)


COLUMNS = [
    ("vector_raw", "Vector"),
    ("vector_rerank", "Vec+RR"),
    ("hybrid_raw", "Hybrid"),
    ("hybrid_rerank", "Hyb+RR"),
]


def average(values):
    return sum(values) / len(values) if values else 0


def print_report(rows, retrieval_times, keyword_times, rerank_times):
    total = len(rows)

    print("=" * 80)
    print("RETRIEVAL EVALUATION SUMMARY (hit rate@3)")
    print("=" * 80)
    print(f"Questions evaluated:          {total}")
    labels = {
        "vector_raw": "Vector only, no rerank:",
        "vector_rerank": "Vector only, reranked:",
        "hybrid_raw": "Hybrid (vector + BM25), no rerank:",
        "hybrid_rerank": "Hybrid (vector + BM25), reranked:",
    }
    for key, label in labels.items():
        hits = sum(1 for r in rows if r[key])
        print(f"{label:<36}{hits}/{total} ({100 * hits / total:.1f}%)")
    print(f"Avg retrieval_time_ms:        {average(retrieval_times):.2f} ms  (embedding + Qdrant)")
    print(f"Avg keyword_time_ms:          {average(keyword_times):.2f} ms  (BM25)")
    print(f"Avg rerank_time_ms:           {average(rerank_times):.2f} ms  (cross-encoder scoring)")
    print()
    print("PER-QUESTION BREAKDOWN")
    print("-" * 80)
    header = f"{'#':<3} " + " ".join(f"{label:<7}" for _, label in COLUMNS) + f" {'Expected Source':<26} Question"
    print(header)
    print("-" * 80)
    for i, row in enumerate(rows, start=1):
        marks = " ".join(f"{('HIT' if row[key] else 'miss'):<7}" for key, _ in COLUMNS)
        question_preview = row["question"]
        if len(question_preview) > 40:
            question_preview = question_preview[:37] + "..."
        print(f"{i:<3} {marks} {row['expected_source']:<26} {question_preview}")
    print("=" * 80)


if __name__ == "__main__":
    main()
