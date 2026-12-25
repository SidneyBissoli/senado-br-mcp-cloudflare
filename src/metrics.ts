/** In-memory counters accumulated per isolate lifetime. */

const counters = {
  requests: 0,
  errors: 0,
  authFailures: 0,
  /** Lista pedida com cursor de paginação que este servidor nunca emitiu. */
  invalidCursor: 0,
  cacheL0Hits: 0,
  cacheL1Hits: 0,
  cacheMisses: 0,
  /** Adesões à leitura de agenda já iniciada, mesmo se o consumidor desistir. */
  cacheShared: 0,
  /** Idas lógicas e chamadas ao transporte comum, inclusive no portal e em falhas. */
  upstreamTrips: 0,
  upstreamInvocations: 0,
  /** Reenvios confirmados pela fila. Não são novas invocações pelo Worker. */
  upstreamQueueRetries: 0,
  upstreamCalls: 0,
  upstreamErrors: 0,
  upstreamRetries: 0,
  toolCalls: 0,
  toolErrors: 0,
};

type MetricName = keyof typeof counters;

export function incr(name: MetricName, n = 1): void {
  counters[name] += n;
}

/**
 * Per-tool call/error tallies for the current isolate. This is a live smoke test
 * of the instrumentation path (visible at /metrics) — it resets when the isolate
 * recycles, so it is NOT the durable measurement. Decision-grade tool-call data
 * lives in Analytics Engine, queried via SQL.
 */
const perTool: Record<string, { calls: number; errors: number }> = {};

export function incrTool(name: string, isError: boolean): void {
  const entry = (perTool[name] ??= { calls: 0, errors: 0 });
  entry.calls += 1;
  if (isError) {
    entry.errors += 1;
    incr("toolErrors");
  }
}

export function getMetrics() {
  const { cacheL0Hits, cacheL1Hits, cacheMisses, cacheShared } = counters;
  const cacheLookups = cacheL0Hits + cacheL1Hits + cacheMisses + cacheShared;
  return { ...counters, cacheLookups, perTool: structuredClone(perTool), ts: new Date().toISOString() };
}

/** Reset all counters — test-only. */
export function _resetMetrics(): void {
  for (const k of Object.keys(counters) as MetricName[]) counters[k] = 0;
  for (const k of Object.keys(perTool)) delete perTool[k];
}
