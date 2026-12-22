/**
 * The "unirag" Worker entry point.
 *
 * Only the default export may live in this file: workerd treats every named export
 * of the main module as an entrypoint. Request handling lives in ./api.ts.
 */
import { API_PREFIX, handleApi, type Env } from './api'
import { withSecurityHeaders } from './security'

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === API_PREFIX || url.pathname.startsWith(`${API_PREFIX}/`)) {
      return withSecurityHeaders(await handleApi(request, env, url))
    }
    // Only reached if run_worker_first is widened; assets already carry _headers.
    return withSecurityHeaders(await env.ASSETS.fetch(request))
  },
} satisfies ExportedHandler<Env>
