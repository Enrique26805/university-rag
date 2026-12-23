"""
Index data/ into the deployed "unirag" Worker's Vectorize index.

It reuses the same loaders and chunker as scripts/reindex.py (PyMuPDF for PDFs,
1000-character chunks with 200 overlap) and sends the chunks, 50 at a time, to
POST /api/admin/index on the Worker, which embeds them with Workers AI and
stores them in Vectorize (vector search) and in D1 (BM25 keyword search). No Cloudflare API token is needed.

Setup (once per indexing run):
    cd frontend
    npx wrangler secret put ADMIN_TOKEN      # paste a long random value, e.g. from:
                                             #   python -c "import secrets; print(secrets.token_urlsafe(32))"

Run from the project root (the token is read from the environment, never from
the command line, so it stays out of your shell history):
    export UNIRAG_URL=https://unirag.<your-subdomain>.workers.dev
    read -s UNIRAG_ADMIN_TOKEN && export UNIRAG_ADMIN_TOKEN
    python -m scripts.index_cloudflare

Afterwards, turn the indexing route off again:
    cd frontend && npx wrangler secret delete ADMIN_TOKEN

Re-running is safe: chunk ids are derived from the file name and chunk number,
so the same chunk overwrites itself instead of being duplicated.
"""

import hashlib
import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from ingestion.chunk_documents import chunk_documents
from ingestion.document_loader import load_documents

BATCH_SIZE = 50
MAX_RETRIES = 5
INDEX_PATH = "/api/admin/index"


def chunk_id(source, number):
    return hashlib.sha256(f"{source}:{number}".encode("utf-8")).hexdigest()[:32]


def post_batch(base_url, token, batch):
    body = json.dumps({"chunks": batch}).encode("utf-8")
    request = urllib.request.Request(
        base_url + INDEX_PATH,
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}",
            "User-Agent": "unirag-indexer/1.0",
        },
    )
    for attempt in range(1, MAX_RETRIES + 1):
        try:
            with urllib.request.urlopen(request, timeout=120) as response:
                return json.loads(response.read().decode("utf-8"))
        except urllib.error.HTTPError as error:
            if error.code in (401, 404):
                sys.exit(
                    f"The Worker answered {error.code}. Check UNIRAG_URL, and that the ADMIN_TOKEN "
                    "secret is set and matches UNIRAG_ADMIN_TOKEN."
                )
            if error.code in (429, 502, 503, 504) and attempt < MAX_RETRIES:
                time.sleep(2 ** attempt)
                continue
            detail = error.read().decode("utf-8", "replace")[:300]
            sys.exit(f"Indexing failed with HTTP {error.code}: {detail}")
        except urllib.error.URLError as error:
            if attempt < MAX_RETRIES:
                time.sleep(2 ** attempt)
                continue
            sys.exit(f"Could not reach the Worker: {error.reason}")


def main():
    base_url = os.environ.get("UNIRAG_URL", "").rstrip("/")
    token = os.environ.get("UNIRAG_ADMIN_TOKEN", "")
    if not base_url.startswith("https://"):
        sys.exit("Set UNIRAG_URL to the Worker's https:// address.")
    if len(token) < 32:
        sys.exit("Set UNIRAG_ADMIN_TOKEN to the ADMIN_TOKEN secret (at least 32 characters).")

    print("Loading documents...")
    documents = load_documents()
    chunks = chunk_documents(documents)
    print(f"{len(documents)} documents, {len(chunks)} chunks.")

    payload = []
    for chunk in chunks:
        name = Path(chunk["source"]).name
        text = chunk["text"].strip()
        if not text:
            continue
        payload.append(
            {
                "id": chunk_id(name, chunk["chunk_id"]),
                "text": text[:3000],
                "source": name,
                "chunk_id": chunk["chunk_id"],
            }
        )

    done = 0
    for start in range(0, len(payload), BATCH_SIZE):
        batch = payload[start : start + BATCH_SIZE]
        result = post_batch(base_url, token, batch)
        done += result.get("upserted", 0)
        keyword = "" if result.get("keyword_index") else " (keyword index missing: check the DB binding)"
        print(f"Indexed {done}/{len(payload)} chunks{keyword}")

    print("Done. Vectorize takes a few seconds to make new chunks searchable.")
    print("Remember: cd frontend && npx wrangler secret delete ADMIN_TOKEN")


if __name__ == "__main__":
    main()
