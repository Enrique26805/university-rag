# UniRAG API contract

This is what the frontend in `frontend/` expects from the API. Whoever serves `/api/*` (the FastAPI backend behind the `unirag` Worker, or an implementation inside the Worker) must follow it.

Types live in `frontend/src/api/types.ts`. If this file and the code disagree, fix one of them in the same PR.

## 1. Where the API lives

- **Same origin, under `/api`.** The browser only ever calls `https://<site>/api/...`. There is no configurable API URL in the client, so no CORS is needed and the CSP stays at `connect-src 'self'`.
- **The `unirag` Worker owns `/api/*`** (`run_worker_first: ["/api/*"]` in `frontend/wrangler.jsonc`). Everything else is a static asset.
- **Default wiring: proxy to the FastAPI backend.** The Worker strips the `/api` prefix and forwards to `API_ORIGIN`:

  | Browser calls            | Worker forwards to              |
  | ------------------------ | ------------------------------- |
  | `POST /api/ask`          | `POST ${API_ORIGIN}/ask`        |
  | `GET /api/config`        | `GET ${API_ORIGIN}/config`      |
  | `GET /api/documents`     | `GET ${API_ORIGIN}/documents`   |
  | `POST /api/documents`    | `POST ${API_ORIGIN}/documents`  |

  So the existing `app.py` works unchanged for `/ask`. Any other `/api/*` path gets a 404 from the Worker and never reaches the backend.
- **Alternative wiring: inside the Worker.** Replace `forwardToBackend` in `frontend/worker/api.ts` with handlers that return the same shapes. The Worker's guards (section 6) still run first.

## 2. `POST /api/ask` (required)

Ask a question and get a grounded answer with sources. This is the backend's existing `POST /ask`.

Request:

```http
POST /api/ask
Content-Type: application/json
Accept: application/json

{ "question": "How many identical layers are stacked in the Transformer encoder?" }
```

| Field      | Type   | Rules                                                                 |
| ---------- | ------ | --------------------------------------------------------------------- |
| `question` | string | Trimmed by the client. 1 to 2000 characters. The client never sends an empty or longer one. |

Response `200 OK`, `Content-Type: application/json`:

```json
{
  "question": "How many identical layers are stacked in the Transformer encoder?",
  "answer": "The encoder is a stack of **N = 6** identical layers.",
  "sources": [
    { "document": "1706.03762v7.pdf", "score": 7.1243 },
    { "document": "lecture_5.pdf", "score": -2.3011 }
  ],
  "retrieved_chunks": 3
}
```

| Field              | Type     | Notes |
| ------------------ | -------- | ----- |
| `question`         | string   | Echo of the question. Optional for the UI. |
| `answer`           | string   | **Required.** Markdown (GFM). Rendered safely: raw HTML is dropped, images are not shown, links keep only `http`, `https` and `mailto`. The model's refusal text ("I don't know based on the provided documents.") is shown as is. |
| `sources`          | array    | Unique documents used, most relevant first. Entries that are not `{document: string, score: finite number}` are ignored. May be empty. |
| `sources[].document` | string | File name shown to the user, e.g. `rnn.md`. Plain text, not a URL. |
| `sources[].score`  | number   | Cross-encoder rerank score. Any real number (can be negative); higher is better. Shown with 2 decimals. |
| `retrieved_chunks` | integer  | Number of passages the answer used. `0` or missing hides the count. |

A `200` body without a string `answer` is treated as an error ("unexpected response").

Timing: the client waits up to **120 s**, and the user can press Stop. There is no streaming yet; a streaming variant would be a new endpoint, not a change to this one.

## 3. `GET /api/config` (optional)

Tells the UI which optional features exist. **If this returns anything other than a valid `200`, including 404, upload is hidden** and the app is a pure chat. The current backend has no `/config`, so today upload is off.

```json
{
  "upload": {
    "enabled": true,
    "max_bytes": 10485760,
    "accepted_types": [".pdf", ".md", ".txt"]
  }
}
```

| Field                   | Type     | Notes |
| ----------------------- | -------- | ----- |
| `upload.enabled`        | boolean  | Must be exactly `true` to show the Documents panel. |
| `upload.max_bytes`      | integer  | Optional. The client uses the smaller of this and its own 10 MiB ceiling. |
| `upload.accepted_types` | string[] | Optional. Extensions, case-insensitive. The client uses the intersection with its own list: `.pdf`, `.md`, `.txt`. |

The client waits 10 s.

## 4. `GET /api/documents` (required when upload is enabled)

Lists the documents in the knowledge base.

```json
{ "documents": [ { "name": "1706.03762v7.pdf", "chunks": 52 }, { "name": "rnn.md" } ] }
```

`name` is required (plain text). `chunks` is optional. Entries without a string `name` are ignored. The client waits 15 s. An error shows a short message in the panel; chat keeps working.

## 5. `POST /api/documents` (required when upload is enabled)

Uploads one file and indexes it, so it can be asked about right away.

```http
POST /api/documents
Content-Type: multipart/form-data; boundary=...

--...
Content-Disposition: form-data; name="file"; filename="lecture_6.pdf"
Content-Type: application/pdf

<bytes>
```

- Exactly one part, named **`file`**. The filename is the user's original file name.
- Before sending, the client checks: one file at a time; name 1–200 characters, no `/`, `\`, control characters or leading dot; extension in the allowed list; browser MIME type matches the extension (`application/pdf` for `.pdf`; `text/markdown`, `text/x-markdown`, `text/plain` or empty for `.md`; `text/plain` or empty for `.txt`); size between 1 byte and the limit; PDFs start with `%PDF-`; text files contain no NUL byte in the first 4 KiB.
- **The server must repeat these checks.** Client checks are for the user's convenience, not security. In particular: sanitize the filename before using it in any path, check the real content type, and enforce the size limit while reading.

Response `200` or `201`:

```json
{ "document": "lecture_6.pdf", "chunks": 17 }
```

`document` is the stored name (defaults to the uploaded name if missing), `chunks` the number of passages indexed (optional). The client waits up to 300 s, then refreshes the document list.

## 6. Errors

Every error is JSON with a `detail` field, like FastAPI:

```json
{ "detail": "Only PDF and Markdown files are accepted." }
```

`detail` may also be FastAPI's validation list `[{ "loc": [...], "msg": "...", "type": "..." }]`; the client shows the first `msg`.

| Status | Meaning for the UI | Shows `detail`? | Retry offered |
| ------ | ------------------ | --------------- | ------------- |
| 400, 422 | Invalid request | yes (max 300 chars) | no |
| 401, 403 | Not allowed (e.g. cross-site request, or an expired Cloudflare Access session if Access is ever added) | no | no |
| 404 | Feature not available | no | no |
| 405, 411 | Bad method / missing length (client bug) | no | yes |
| 413 | Too large | yes | no |
| 415 | Unsupported type | yes | no |
| 429 | Rate limited. `Retry-After` (seconds or HTTP date) is read and shown. | no | yes |
| 500 | Server error | **never** | yes |
| 502, 503, 504 | Backend unavailable / timed out | **never** | yes |

5xx details are never shown because the current backend puts exception text in them (`"LLM backend unavailable: ..."`). The Worker also replaces every upstream 5xx body with a generic one.

Network failures and client timeouts show their own messages and offer a retry.

## 7. Auth and identity

- The client sends **no** `Authorization` header, API key or token. Requests go with `credentials: 'same-origin'`, so same-origin cookies are sent to the Worker.
- The default setup is public and free. Cloudflare Access could make it private and is transparent to the app (an expired session surfaces as 401/403 and the user is asked to reload), but its Zero Trust sign-up asks for payment details, so it is optional and off by default (see "Cost" in FRONTEND.md).
- The Worker does **not** forward cookies or client auth headers to the backend. It adds:
  - `X-UniRAG-Proxy-Secret: <API_SHARED_SECRET>` when that secret is set. The backend should reject requests without the right value (constant-time compare), so only the Worker can reach it.
  - `X-Forwarded-For: <client IP>` (from `CF-Connecting-IP`) and `X-Forwarded-Proto: https`.

## 8. Limits enforced by the Worker (before the backend)

| Check | Rule | Response |
| ----- | ---- | -------- |
| Route allow-list | only the 4 routes in section 1 | 404 |
| Method | per route | 405 with `Allow` |
| Same-origin | `Sec-Fetch-Site` must be `same-origin`/`none` if present; `Origin` must equal the site's origin if present | 403 |
| Content type | `/api/ask`: `application/json`; `POST /api/documents`: `multipart/form-data` | 415 |
| Body size | `Content-Length` required on POST; ask ≤ 16 KiB; upload ≤ 10 MiB + 64 KiB | 411 / 413 |
| Rate limit | only if the optional `RATE_LIMITER` binding is configured (off by default): POSTs keyed by client IP | 429, `Retry-After: 60` |
| Free plan daily cap | 100,000 Worker requests/day; returned by Cloudflare before the Worker runs | 429 (`Retry-After` may be missing; the UI then says to try again later) |
| Backend not configured | `API_ORIGIN` unset | 503 |
| Backend unreachable / slow | network error; timeout 120 s (300 s for uploads) | 502 / 504 |
| Backend redirect | any 3xx | 502 |

Worker responses to `/api/*` carry `Cache-Control: no-store` and the security headers listed in `docs/FRONTEND.md`. No CORS headers are ever sent.

## 9. What the current backend supports

| Endpoint | In `app.py` today | Notes |
| -------- | ----------------- | ----- |
| `POST /ask` | yes | Matches section 2. `question` has `min_length=1` but no max; add `max_length=2000` to match. |
| `GET /config` | no | Missing means upload stays hidden. |
| `GET/POST /documents` | no | Needed only to turn on upload. |
| `X-UniRAG-Proxy-Secret` check | no | Recommended before exposing the backend. |
| CORS | `localhost:5173/3000` only | Not needed once traffic is same-origin through the Worker. |
