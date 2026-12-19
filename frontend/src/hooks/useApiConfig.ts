import { useEffect, useState } from 'react'
import { fetchConfig } from '../api/client'
import type { ApiConfig } from '../api/types'

/** Loads /api/config once. Until it answers (or if it fails), upload is off. */
export function useApiConfig(): { config: ApiConfig; loaded: boolean } {
  const [state, setState] = useState<{ config: ApiConfig; loaded: boolean }>({
    config: { upload: { enabled: false } },
    loaded: false,
  })

  useEffect(() => {
    const controller = new AbortController()
    fetchConfig(controller.signal).then((config) => {
      if (!controller.signal.aborted) setState({ config, loaded: true })
    })
    return () => controller.abort()
  }, [])

  return state
}
