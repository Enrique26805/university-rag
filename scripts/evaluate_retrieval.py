"""
Evaluate retrieval hit rate and latency with vs. without cross-encoder reranking.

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
    rerank_times = []

    try:
        for item in questions:
            question = item["question"]
            expected_source = item["expected_source"]

            reranked_chunks = retrieve_context(question, client, rerank=True)
            reranked_events = read_new_log_events(log_file)
            retrieval_event = find_event(reranked_events, "retrieval_completed")
            rerank_event = find_event(reranked_events, "rerank_completed")
            if retrieval_event:
                retrieval_times.append(retrieval_event["retrieval_time_ms"])
            if rerank_event:
                rerank_times.append(rerank_event["rerank_time_ms"])

            raw_chunks = retrieve_context(question, client, rerank=False)
            read_new_log_events(log_file)  # drain, not used for averages

            rows.append(
                {
                    "question": question,
                    "expected_source": expected_source,
                    "raw_hit": is_hit(raw_chunks, expected_source),
                    "reranked_hit": is_hit(reranked_chunks, expected_source),
                }
            )
    finally:
        log_file.close()
        client.close()

    print_report(rows, retrieval_times, rerank_times)


def print_report(rows, retrieval_times, rerank_times):
    total = len(rows)
    raw_hits = sum(1 for r in rows if r["raw_hit"])
    reranked_hits = sum(1 for r in rows if r["reranked_hit"])

    avg_retrieval_ms = sum(retrieval_times) / len(retrieval_times) if retrieval_times else 0
    avg_rerank_ms = sum(rerank_times) / len(rerank_times) if rerank_times else 0

    print("=" * 80)
    print("RETRIEVAL EVALUATION SUMMARY")
    print("=" * 80)
    print(f"Questions evaluated:        {total}")
    print(f"Raw (no rerank) hit rate:   {raw_hits}/{total} ({100 * raw_hits / total:.1f}%)")
    print(f"Reranked hit rate:          {reranked_hits}/{total} ({100 * reranked_hits / total:.1f}%)")
    print(f"Avg retrieval_time_ms:      {avg_retrieval_ms:.2f} ms  (Qdrant fetch, reranked-path run)")
    print(f"Avg rerank_time_ms:         {avg_rerank_ms:.2f} ms  (cross-encoder scoring)")
    print()
    print("PER-QUESTION BREAKDOWN")
    print("-" * 80)
    header = f"{'#':<3} {'Raw':<5} {'Rerank':<7} {'Expected Source':<28} Question"
    print(header)
    print("-" * 80)
    for i, row in enumerate(rows, start=1):
        raw_mark = "HIT" if row["raw_hit"] else "miss"
        reranked_mark = "HIT" if row["reranked_hit"] else "miss"
        question_preview = row["question"]
        if len(question_preview) > 60:
            question_preview = question_preview[:57] + "..."
        print(
            f"{i:<3} {raw_mark:<5} {reranked_mark:<7} {row['expected_source']:<28} {question_preview}"
        )
    print("=" * 80)


if __name__ == "__main__":
    main()
