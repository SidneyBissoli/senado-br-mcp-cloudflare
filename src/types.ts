export interface Env {
  registrarResultado?: (classe: string, consultas: number, acertos: number) => void;
  CONTEXT_PATH?: string;
  CATALOGOS?: Record<import("./app-surface.js").SenadoToolProfile, import("./app-surface.js").Catalogo>;
  OBSERVAR_MCP?: {
    iniciar(metodo: unknown): void;
    ler(corpo: ReadableStream<Uint8Array>): void;
  };
  /** Transporte privado opcional do container. */
  ERRO_FERRAMENTA?: { fetch(request: Request): Promise<Response> };
  FILA_SENADO?: { fetch(request: Request): Promise<Response> };
  CACHE_KV: KVNamespace;
  ALLOWED_ORIGIN?: string;
  OPENAI_APPS_CHALLENGE_TOKEN?: string;
  SENADO_BASE_URL?: string;
  SENADO_ADM_BASE_URL?: string;
  API_KEY?: string;
  // Tool-call telemetry (per-tool selection counts). Optional so local dev and
  // tests run without the binding; recordToolCall() degrades to a no-op when absent.
  SENADO_ANALYTICS?: AnalyticsEngineDataset;
  /**
   * Secret for the owner's self-use marker (`wrangler secret put SELF_MARKER`):
   * requests carrying the x-mcp-self header with this value get blob4="self" in
   * the per-tool telemetry. Absent = no request is ever marked.
   */
  SELF_MARKER?: string;
  /**
   * Temporary mcpindex.ai claim token (`wrangler secret put MCPINDEX_CHALLENGE`),
   * served at /.well-known/mcpindex-challenge during the 15-minute ownership
   * verification window. Absent = the route answers 404.
   */
  MCPINDEX_CHALLENGE?: string;
  // e-Cidadania sovereign dataset (P2). Optional so tests/local dev run without it;
  // tools fall back to live scraping when the binding or data is absent.
  ECIDADANIA_DB?: D1Database;
  // Staleness threshold (minutes) before D1-backed reads flag possible desatualização. All e-Cidadania
  // entities are now weekly full corpora, so this is a single large window (much larger than the 2h
  // metric-splice cadence) — possivelDesatualizacao stays meaningful, not always-on. Default 14400 (~10d).
  ECIDADANIA_CORPUS_STALE_MAX_MIN?: string;
  // Catastrophic floor for the off-Worker corpus ingestion job: a *complete* crawl returning fewer
  // than this % of the last 'ok' corpus is rejected (degraded-page guard). String; default 80.
  ECIDADANIA_CORPUS_MIN_PCT?: string;
  // Workers version_metadata binding (deploy id/tag/timestamp). Optional so tests/local dev
  // run without it; GET /status omits the deploy block when absent.
  CF_VERSION_METADATA?: { id: string; tag: string; timestamp: string };
}

export interface CacheCategory {
  l0Ttl: number; // seconds
  l1Ttl: number; // seconds
  /** Se a chave serve leitores com prazos diferentes, reter pelo maior.
   * Os TTLs acima continuam limitando o que este leitor pode receber. */
  retencao?: { l0Ttl: number; l1Ttl: number };
}

export const CACHE_STATIC: CacheCategory = { l0Ttl: 300, l1Ttl: 600 };
export const CACHE_SEMI_STATIC: CacheCategory = { l0Ttl: 120, l1Ttl: 300 };
export const CACHE_DYNAMIC: CacheCategory = { l0Ttl: 30, l1Ttl: 60 };
export const CACHE_ON_DEMAND: CacheCategory = { l0Ttl: 30, l1Ttl: 120 };

export const SENADO_BASE_URL_DEFAULT = "https://legis.senado.leg.br/dadosabertos";
export const SENADO_ADM_BASE_URL_DEFAULT = "https://adm.senado.gov.br/adm-dadosabertos";

export const MAX_BODY_SIZE = 256 * 1024; // 256 KB
export const MAX_RESPONSE_SIZE = 5 * 1024 * 1024; // 5 MB
export const MAX_RESPONSE_SIZE_LARGE = 20 * 1024 * 1024; // 20 MB — CEAPS/empresas datasets
export const UPSTREAM_TIMEOUT_MS = 10_000; // 10s
