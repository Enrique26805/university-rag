-- BM25 keyword index for the unirag Worker (D1 database "unirag-search").
-- Apply once: cd frontend && npx wrangler d1 execute unirag-search --remote --file ../scripts/d1_schema.sql
-- (Already applied on 23 Dec 2026.)
--
-- porter: English stemming, so "training" matches "train".
-- unicode61 remove_diacritics 2: case- and accent-insensitive tokens.
-- id, source and chunk_id are stored but not searched.
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5(
  id UNINDEXED,
  source UNINDEXED,
  chunk_id UNINDEXED,
  text,
  tokenize = 'porter unicode61 remove_diacritics 2'
);
