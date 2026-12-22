# UniRAG frontend

React + TypeScript + Vite chat UI, served by the Cloudflare Worker `unirag`.

- How to build, run locally and deploy: [docs/FRONTEND.md](../docs/FRONTEND.md)
- What the frontend expects from the API: [docs/API_CONTRACT.md](../docs/API_CONTRACT.md)

```bash
npm install
npm run dev     # http://localhost:5173, proxies /api to http://localhost:8000
npm run check   # typecheck, lint, tests, build
```
