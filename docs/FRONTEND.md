# UniRAG frontend

A React + TypeScript chat UI for the University RAG assistant, served by a Cloudflare Worker named **`unirag`**. The API it talks to is specified in [API_CONTRACT.md](./API_CONTRACT.md).

## What it does

- Chat with the assistant; answers render as safe Markdown with the source documents and their relevance scores under each answer.
- Example questions on the empty screen, Enter to send, Shift+Enter for a new line, Stop for a slow answer, Try again on errors, Copy on answers, New chat.
- Loading, timeout, rate-limit, offline and "backend unavailable" states, each with a plain message.
- A Documents panel (list and single-file upload with drag and drop) that appears only when `GET /api/config` says upload is enabled.
- Responsive (phone to desktop), light and dark mode from the system setting, keyboard friendly, screen-reader labels and live regions.

## Layout

```
frontend/
  index.html
  public/
    _headers            security + cache headers for static assets
    favicon.svg
  src/
    api/client.ts       fetch wrapper: same-origin /api, timeouts, error mapping, response validation
    api/types.ts        request/response types (mirror of API_CONTRACT.md)
    components/         ChatWindow, Composer, MessageBubble, SourceList, Markdown, DocumentsPanel
    hooks/useApiConfig.ts
    lib/limits.ts       question length, upload size/types, timeouts
    lib/upload.ts       client-side file checks
    lib/sanitize.ts     link filter for model output
  worker/
    index.ts            Worker entry (default export only)
    api.ts              /api/* routing, guards, proxy to API_ORIGIN
    security.ts         security headers for Worker responses
  wrangler.jsonc        Worker "unirag", static assets from ./dist
  vite.config.ts        dev proxy /api -> backend
```

## Requirements

- Node.js 20 or newer (tested with Node 22), npm.
- For the backend: see the root README (Python, Qdrant, Ollama).

## Run locally

Two ways, both same-origin like production.

**Vite dev server (fast reload):**

```bash
# terminal 1, repo root
uvicorn app:app --reload              # FastAPI on http://localhost:8000

# terminal 2
cd frontend
npm install
cp .env.example .env.local            # optional; default target is http://localhost:8000
npm run dev                           # http://localhost:5173
```

Vite forwards `/api/*` to `VITE_DEV_API_TARGET` and strips `/api`, exactly like the Worker.

**Real Worker runtime (wrangler dev):**

```bash
cd frontend
cat > .dev.vars <<'VARS'
API_ORIGIN=http://127.0.0.1:8000
API_SHARED_SECRET=dev-only-secret
VARS
npm run cf:dev                        # builds, then serves on http://localhost:8787
```

`.dev.vars` is git-ignored. Use it only for local values.

## Checks

```bash
npm run typecheck   # tsc -b over app, worker and config
npm run lint        # oxlint (react, a11y, no dangerouslySetInnerHTML, no eval)
npm run test        # vitest: API client, upload checks, link filter, Markdown XSS, Worker guards
npm run build       # typecheck + production build into dist/
npm run check       # all of the above
```

## Deploy with wrangler

The deployment channel does this; the PR that adds this frontend does not deploy.

```bash
cd frontend
npx wrangler login                    # once
npm run cf:dry-run                    # build + bundle without uploading
npx wrangler secret put API_SHARED_SECRET
npm run cf:deploy                     # build + wrangler deploy -> Worker "unirag"
```

Configuration the deployment must provide:

| Name | Kind | Required | Purpose |
| ---- | ---- | -------- | ------- |
| `ASSETS` | assets binding | yes (already in `wrangler.jsonc`) | Serves `./dist`. |
| `API_ORIGIN` | var | yes, unless the API is implemented inside the Worker | Backend origin, e.g. a Cloudflare Tunnel hostname for the FastAPI app. `https`, no trailing slash. Without it every `/api/*` call returns 503. |
| `API_SHARED_SECRET` | secret | recommended | Sent as `X-UniRAG-Proxy-Secret`; the backend should reject requests without it. |
| `RATE_LIMITER` | rate limiting binding | recommended | Limits POSTs per client IP. Example in the comments of `wrangler.jsonc`. |
| Route / custom domain | `routes` in `wrangler.jsonc` | optional | Defaults to `unirag.<account>.workers.dev`. |
| Cloudflare Access | dashboard | optional | Put the whole hostname behind Access to keep the app private. |

Nothing secret belongs in `VITE_*` variables or in `src/`: everything under `src/` ships to the browser.

## How the Worker and the frontend fit together

```
browser ──► unirag Worker
             ├─ /assets/*, /, other paths ─► static assets (dist/) + public/_headers
             └─ /api/*  ─► worker/api.ts: allow-list, same-origin, size, rate limit
                              └─► forwardToBackend ─► ${API_ORIGIN}/<path without /api>
                                  (or replace with in-Worker handlers)
```

The UI never knows where the backend is. Swapping the proxy for an in-Worker implementation (Workers AI, Vectorize, R2, D1) only changes `forwardToBackend`; the frontend and the contract stay the same.

## Can the backend run on Cloudflare?

Not as it is. `app.py` needs Python with PyTorch (`sentence-transformers` for embeddings and the cross-encoder reranker), a local on-disk Qdrant folder, and Ollama running Llama 3.1 8B. None of these run in a Worker. The two realistic options:

1. **Keep the FastAPI backend where it runs** (a laptop, a VM) and expose it with a Cloudflare Tunnel; set `API_ORIGIN` to the tunnel hostname and check `X-UniRAG-Proxy-Secret` in the backend.
2. **Port the RAG pipeline into the Worker**: Workers AI for embeddings (e.g. a 384-dimension BGE model; the index must be rebuilt, since MiniLM vectors are not compatible), reranking and the Llama 3.1 8B instruct model; Vectorize for the index; R2 for uploaded files. Return the shapes in API_CONTRACT.md.

## Security notes

- **No secrets in the client.** No API keys, tokens or backend URLs in the bundle; API calls are relative (`/api/...`).
- **Headers** (static assets via `public/_headers`, API responses via `worker/security.ts`, kept identical):
  - `Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'; upgrade-insecure-requests`
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains`
  - `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`
  - `Permissions-Policy` turning off camera, microphone, geolocation, payment, USB, sensors and FLoC
  - `Cross-Origin-Opener-Policy: same-origin`, `Cross-Origin-Resource-Policy: same-origin`
  The build emits no inline scripts or styles (`assetsInlineLimit: 0`), so the CSP needs no `unsafe-inline`.
- **Model output** is rendered with `react-markdown` with raw HTML skipped, images and embeds removed, and links limited to `http`, `https` and `mailto`, opening with `rel="noopener noreferrer nofollow"`. There is no `dangerouslySetInnerHTML`; lint fails if one is added.
- **Uploads** are checked in the browser (type, MIME, magic bytes, size, name) and again by the Worker (content type, size). The backend must still validate everything itself.
- **CSRF**: the API never sends CORS headers and the Worker rejects cross-site requests by `Origin` / `Sec-Fetch-Site`.
- **Error hygiene**: backend 5xx bodies are replaced by the Worker and never shown in the UI.
