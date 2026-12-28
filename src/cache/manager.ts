/**
 * Cache orchestrator: L0 (memory) → L1 (Cache API) → miss → fetch upstream.
 * L2 (KV) is used only for rare, low-write items (see specific tool impls).
 *
 * Entries are persisted wrapped in a CacheEnvelope that carries `fetchedAt` — the ISO
 * timestamp of the upstream extraction — so provenance (Vetor A) can report a faithful
 * `retrieved_at` even when a response is served from cache (the level-1 vs level-2
 * differentiator). `cachedFetchWithMeta` exposes that timestamp + a `fromCache` flag;
 * `cachedFetch` stays data-only for the tools that don't need it. Reads are backward
 * compatible: a non-enveloped (legacy/in-flight) entry is treated as the raw value.
 */

import { l0Get, l0Set } from "./l0-memory.js";
import { l1Get, l1Set } from "./l1-cache-api.js";
import type { CacheCategory } from "../types.js";
import { logger } from "../utils/logger.js";
import { incr } from "../metrics.js";
import { transporteSenado } from "../throttle/transporte.js";
import { recordFetch } from "../observability/call-context.js";

/** Compute a stable hash for cache keying. */
export async function hashParams(params: Record<string, unknown>): Promise<string> {
  const sorted = JSON.stringify(params, Object.keys(params).sort());
  const data = new TextEncoder().encode(sorted);
  const hash = await crypto.subtle.digest("SHA-256", data);
  const arr = new Uint8Array(hash);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Stored shape: wraps the cached value with the upstream-fetch timestamp. */
interface CacheEnvelope<T> {
  _provMeta: { fetchedAt: string };
  v: T;
}

function isEnvelope<T>(x: unknown): x is CacheEnvelope<T> {
  return (
    typeof x === "object" &&
    x !== null &&
    !Array.isArray(x) &&
    "_provMeta" in x &&
    "v" in x &&
    typeof (x as CacheEnvelope<T>)._provMeta?.fetchedAt === "string"
  );
}

/** Result of a cache-through fetch including provenance-relevant metadata. */
export interface CachedMeta<T> {
  value: T;
  /** ISO-8601 of the upstream extraction, preserved through the cache layers. */
  fetchedAt: string;
  /** true if served from L0/L1; false on a miss (live upstream fetch). */
  fromCache: boolean;
}

// Compartilha só dados já lidos e desserializados, nunca o Response da requisição.
// O coletor de rede registra a ida apenas na chamada que iniciou a leitura.
interface Consumidor {
  receber(valor: CachedMeta<unknown>): void;
  falhar(erro: unknown): void;
}
interface Leitura {
  controle: AbortController;
  consumidores: Set<Consumidor>;
}
// A agenda é a única leitura partilhada entre siglas e clientes.
// O mapa contém apenas operações em curso. Não é uma terceira camada de cache.
export const AGENDA_RESUMO = "agenda_comissoes_resumo_v2";
const emCurso = new Map<string, Leitura>();

// Cada pedido aguarda a própria promessa. Ao desistir, solta também suas
// continuações, mesmo que a leitura ainda demore em outro contexto do Worker.
function aguardar<T>(chave: string, leitura: Leitura, signal?: AbortSignal): Promise<CachedMeta<T>> {
  return new Promise((resolve, reject) => {
    const consumidor: Consumidor = {
      receber(valor) {
        signal?.removeEventListener("abort", cancelar);
        resolve(valor as CachedMeta<T>);
      },
      falhar(erro) {
        signal?.removeEventListener("abort", cancelar);
        reject(erro);
      },
    };
    function cancelar() {
      leitura.consumidores.delete(consumidor);
      reject(signal?.reason);
      if (!leitura.consumidores.size) {
        emCurso.delete(chave);
        leitura.controle.abort();
      }
    }
    leitura.consumidores.add(consumidor);
    signal?.addEventListener("abort", cancelar, { once: true });
  });
}

/**
 * Multi-layer cache-through fetch, returning the value plus the upstream-fetch timestamp
 * and a cache-hit flag. On a miss, `fetchedAt` is stamped at the moment the fetcher resolves
 * and persisted alongside the value; on a hit it is read back from the envelope. Legacy
 * (non-enveloped) cache entries fall back to the current time, marked `fromCache: true`.
 *
 * Designed for graceful degradation: if hashing or cache operations fail, falls through
 * to the fetcher so the tool still works.
 */
async function runCachedFetch<T>(
  toolName: string,
  params: Record<string, unknown>,
  category: CacheCategory,
  fetcher: () => Promise<T>,
): Promise<CachedMeta<T>> {
  const transporte = transporteSenado.getStore();
  const signal = transporte?.signal;
  signal?.throwIfAborted();
  let paramsHash: string;
  try {
    paramsHash = await hashParams(params);
  } catch {
    signal?.throwIfAborted();
    // crypto.subtle failure (unlikely but possible in some runtimes) — skip cache
    const value = await fetcher();
    return { value, fetchedAt: new Date().toISOString(), fromCache: false };
  }

  signal?.throwIfAborted();
  const cacheKey = `${toolName}:${paramsHash}`;
  // instrumentTool conta a chamada. Uma única ferramenta pode consultar o cache várias vezes.

  // L0: in-memory
  const l0 = l0Get<unknown>(cacheKey, category.retencao && category.l0Ttl);
  // Depois de uma promoção, o tempo no L0 pode ser menor que a idade da coleta.
  if (l0 !== undefined && (!category.retencao || (isEnvelope(l0) &&
      coletaValida(l0._provMeta.fetchedAt, Date.now(), category.l1Ttl)))) {
    incr("cacheL0Hits");
    logger.info("cache_hit", { tool: toolName, layer: "L0" });
    if (isEnvelope<T>(l0)) return { value: l0.v, fetchedAt: l0._provMeta.fetchedAt, fromCache: true };
    return { value: l0 as T, fetchedAt: new Date().toISOString(), fromCache: true };
  }

  if (toolName !== AGENDA_RESUMO) {
    return lerOuBuscar(toolName, paramsHash, cacheKey, category, fetcher, signal);
  }
  const pendente = emCurso.get(cacheKey);
  if (pendente) {
    incr("cacheShared");
    return aguardar<T>(cacheKey, pendente, signal);
  }

  const leitura: Leitura = { controle: new AbortController(), consumidores: new Set() };
  emCurso.set(cacheKey, leitura);
  const espera = aguardar<T>(cacheKey, leitura, signal);
  const comum = leitura.controle.signal;
  const buscar = () => lerOuBuscar(toolName, paramsHash, cacheKey, category, fetcher, comum);
  const resultado = transporte ? transporteSenado.run({ ...transporte, signal: comum }, buscar) : buscar();
  function concluir(entregar: (c: Consumidor) => void) {
    // O último cancelamento pode ter liberado a chave para uma nova leitura.
    if (emCurso.get(cacheKey) === leitura) emCurso.delete(cacheKey);
    leitura.consumidores.forEach(entregar);
    leitura.consumidores.clear();
  }
  const fim = resultado.then(
    valor => concluir(c => c.receber(valor)),
    erro => concluir(c => c.falhar(erro)),
  );
  // O contexto que iniciou o I/O precisa sobreviver à saída de seu consumidor.
  transporte?.waitUntil?.(fim);
  return espera;
}

function coletaValida(fetchedAt: string, now: number, ttl: number): boolean {
  const t = Date.parse(fetchedAt);
  // O escritor usa toISOString(). Date.parse sozinho aceita até datas inexistentes.
  return t <= now && now < t + ttl * 1000 && new Date(t).toISOString() === fetchedAt;
}

/** O L1 pode devolver um corpo gravado com atraso. Só promover pelo prazo restante desde a coleta. */
function lerEntradaL1<T>(key: string, body: string, category: CacheCategory): CachedMeta<T> | undefined {
  const parsed: unknown = JSON.parse(body);
  const now = Date.now();
  if (!isEnvelope<T>(parsed)) {
    if (category.retencao) return; // A chave partilhada exige idade conhecida.
    // Metadados danificados não são uma resposta legada. Sem envelope, ler sem repor L0.
    if (typeof parsed === "object" && parsed !== null && "_provMeta" in parsed) return;
    return { value: parsed as T, fetchedAt: new Date(now).toISOString(), fromCache: true };
  }

  const { fetchedAt } = parsed._provMeta;
  if (!coletaValida(fetchedAt, now, category.l1Ttl)) return;
  const prazo = category.retencao ?? category;
  l0Set(key, parsed, prazo.l0Ttl, body, Date.parse(fetchedAt) + prazo.l1Ttl * 1000);
  return { value: parsed.v, fetchedAt, fromCache: true };
}

async function lerOuBuscar<T>(
  toolName: string,
  paramsHash: string,
  cacheKey: string,
  category: CacheCategory,
  fetcher: () => Promise<T>,
  signal?: AbortSignal,
): Promise<CachedMeta<T>> {
  // L1: Cache API
  const l1 = await l1Get(toolName, paramsHash);
  signal?.throwIfAborted();
  if (l1 !== undefined) {
    try {
      const hit = lerEntradaL1<T>(cacheKey, l1, category);
      if (hit) {
        incr("cacheL1Hits");
        logger.info("cache_hit", { tool: toolName, layer: "L1" });
        return hit;
      }
    } catch {
      // corrupted cache entry, fall through
    }
  }

  // Miss: fetch upstream and stamp the extraction time.
  incr("cacheMisses");
  logger.info("cache_miss", { tool: toolName });
  const value = await fetcher();
  signal?.throwIfAborted();
  const collected = Date.now();
  const fetchedAt = new Date(collected).toISOString();
  const envelope: CacheEnvelope<T> = { _provMeta: { fetchedAt }, v: value };

  // Populate caches — failures here are non-fatal
  try {
    const serialized = JSON.stringify(envelope);
    const prazo = category.retencao ?? category;
    l0Set(cacheKey, envelope, prazo.l0Ttl, serialized, collected + prazo.l1Ttl * 1000);
    await l1Set(toolName, paramsHash, serialized, prazo.l1Ttl);
  } catch {
    // Serialization or L1 put failure — result is still valid
  }

  return { value, fetchedAt, fromCache: false };
}

/**
 * Public entry point. Records the cache outcome of this call into the per-call
 * observability accumulator (single point, so cache hits/misses are counted exactly
 * once regardless of which return path `runCachedFetch` took — see call-context.ts).
 */
export async function cachedFetchWithMeta<T>(
  toolName: string,
  params: Record<string, unknown>,
  category: CacheCategory,
  fetcher: () => Promise<T>,
): Promise<CachedMeta<T>> {
  const result = await runCachedFetch<T>(toolName, params, category, fetcher);
  recordFetch(result.fromCache);
  return result;
}

/**
 * Data-only cache-through fetch. Thin wrapper over `cachedFetchWithMeta` — keeps the
 * return shape the 19 existing tool call sites rely on. Use `cachedFetchWithMeta` when
 * you need the upstream `fetchedAt` (provenance) or the `fromCache` flag.
 */
export async function cachedFetch<T>(
  toolName: string,
  params: Record<string, unknown>,
  category: CacheCategory,
  fetcher: () => Promise<T>,
): Promise<T> {
  return (await cachedFetchWithMeta<T>(toolName, params, category, fetcher)).value;
}
