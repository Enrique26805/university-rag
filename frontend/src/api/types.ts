// Shapes the frontend expects from the API. Keep in sync with docs/API_CONTRACT.md.

export interface Source {
  /** File name of the source document, e.g. "1706.03762v7.pdf". */
  document: string
  /** Relevance score from the reranker. Higher is more relevant; may be negative. */
  score: number
}

export interface AskRequest {
  question: string
}

export interface AskResponse {
  question: string
  answer: string
  sources: Source[]
  retrieved_chunks: number
}

export interface UploadConfig {
  enabled: boolean
  max_bytes?: number
  accepted_types?: string[]
}

export interface ApiConfig {
  upload: UploadConfig
}

export interface DocumentInfo {
  name: string
  chunks?: number
}

export interface DocumentsResponse {
  documents: DocumentInfo[]
}

export interface UploadResponse {
  document: string
  chunks: number
}
