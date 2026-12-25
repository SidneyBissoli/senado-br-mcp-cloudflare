import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as l0 from "../src/cache/l0-memory.js";
import { AGENDA_RESUMO, cachedFetch } from "../src/cache/manager.js";
import { instrumentTool, recordProtocolMethods } from "../src/instrument.js";
import { _resetMetrics, getMetrics } from "../src/metrics.js";
import { fetchEcidadaniaJson } from "../src/scraper/ecidadania.js";
import { globalBucket } from "../src/throttle/token-bucket.js";
import { transporteSenado, upstreamFetch, upstreamIo } from "../src/throttle/upstream.js";
import { CACHE_DYNAMIC } from "../src/types.js";
import * as logger from "../src/utils/logger.js";
import { toolError } from "../src/utils/validation.js";

const pontos: AnalyticsEngineDataPoint[] = [];
const analytics = {
  writeDataPoint(p: AnalyticsEngineDataPoint) { pontos.push(p); },
} as unknown as AnalyticsEngineDataset;
const erroFerramenta = vi.fn();
function executar(fetch: (r: Request) => Promise<Response>, acao = () => upstreamFetch("/processo")) {
  return transporteSenado.run({ fila: { fetch }, signal: new AbortController().signal, erroFerramenta },
    async () => instrumentTool("controle", acao, analytics)({}));
}
function resposta(status: number, marca?: string) {
  return new Response("[]", { status, headers: marca ? { "X-MCP-Repetiu": marca } : {} });
}
beforeEach(() => {
  _resetMetrics();
  pontos.length = 0;
  erroFerramenta.mockReset();
  vi.spyOn(globalBucket, "tryConsume").mockReturnValue(true);
  vi.spyOn(upstreamIo, "sleep").mockResolvedValue(undefined);
  vi.spyOn(upstreamIo, "random").mockReturnValue(0);
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("sem rede")));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  l0._resetStore();
});

describe("uma ida ao transporte e os reenvios informados pela fila", () => {
  it.each([200, 400, 404, 429, 503])("conta a indicação uma vez mesmo com HTTP %i", async status => {
    let agora = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => agora);
    const fila = vi.fn(async () => { agora += 6100; return resposta(status, "1"); });
    const pedido = executar(fila);
    if (status === 200) await expect(pedido).resolves.toEqual([]);
    else await expect(pedido).rejects.toMatchObject({ status });
    const erro = Number(status !== 200);
    expect(fila).toHaveBeenCalledTimes(1);
    expect(pontos[0].doubles).toEqual([erro, 0, 0, 1, 1]);
    expect(erroFerramenta).toHaveBeenCalledTimes(erro);
    expect(getMetrics().upstreamRetries).toBe(1);
    expect(getMetrics()).toMatchObject({
      toolCalls: 1, toolErrors: erro, upstreamTrips: 1, upstreamInvocations: 1,
      upstreamQueueRetries: 1, upstreamCalls: 1 - erro,
    });
  });

  it.each([undefined, "0", "2", "1, 1"])("não deduz reenvio da demora com marca %s", async marca => {
    let agora = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => agora);
    await expect(executar(async () => { agora += 6000; return resposta(503, marca); })).rejects.toMatchObject({ status: 503 });
    expect(getMetrics()).toMatchObject({ upstreamRetries: 0, upstreamInvocations: 1, upstreamQueueRetries: 0 });
  });

  it.each([5999, 6000, 6001])("preserva o corte de /processo em %i ms", async ms => {
    let agora = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => agora);
    const fila = vi.fn().mockImplementationOnce(async () => {
      agora += ms;
      return resposta(503);
    }).mockResolvedValueOnce(resposta(200));
    const pedido = executar(fila);
    if (ms < 6000) await expect(pedido).resolves.toEqual([]);
    else await expect(pedido).rejects.toMatchObject({ status: 503 });
    expect(fila).toHaveBeenCalledTimes(ms < 6000 ? 2 : 1);
    expect(getMetrics().upstreamRetries).toBe(Number(ms < 6000));
    expect(pontos[0].doubles?.slice(3)).toEqual([1, fila.mock.calls.length]);
  });

  it("preserva o reenvio de uma resposta intermediária e separa a repetição do Worker", async () => {
    const log = vi.spyOn(logger, "log");
    const fila = vi.fn().mockResolvedValueOnce(resposta(503, "1")).mockResolvedValueOnce(resposta(200));
    await executar(fila);
    expect(pontos[0].doubles).toEqual([0, 0, 0, 1, 2]);
    expect(log.mock.calls[0][4]).toBe(2);
    expect(pontos[0].blobs?.[10]).toBe("http_5xx:1");
    expect(getMetrics()).toMatchObject({ upstreamRetries: 2, upstreamQueueRetries: 1, upstreamInvocations: 2 });
  });

  it("preserva o 404 tratado e seu log sem contar o reenvio duas vezes", async () => {
    const log = vi.spyOn(logger, "log");
    await expect(executar(async () => resposta(404, "1"),
      () => upstreamFetch("/processo", {}, undefined, { on404: "empty" }))).resolves.toEqual([]);
    expect(log.mock.calls[0][4]).toBe(1);
    expect(getMetrics()).toMatchObject({ upstreamCalls: 1, upstreamRetries: 1, upstreamQueueRetries: 1, toolErrors: 0 });
  });

  it("não atribui à fila um cabeçalho no acesso direto", async () => {
    vi.stubGlobal("fetch", async () => resposta(200, "1"));
    await upstreamFetch("/processo");
    expect(getMetrics()).toMatchObject({ upstreamQueueRetries: 0, upstreamRetries: 0, upstreamInvocations: 1 });
  });

  it("não infere saída com recusa de fila", async () => {
    await expect(executar(async () => new Response(null, { status: 409, headers: { "X-MCP-Fila": "ocupada" } })))
      .rejects.toMatchObject({ status: 503, retryAfterSeconds: 3 });
    expect(getMetrics()).toMatchObject({ upstreamInvocations: 1, upstreamCalls: 0, upstreamQueueRetries: 0, upstreamRetries: 0 });
  });

  it("não infere reenvio após perda de conexão", async () => {
    let agora = Date.now();
    vi.spyOn(Date, "now").mockImplementation(() => agora);
    await expect(executar(async () => { agora += 6100; throw Error("sem resposta"); })).rejects.toMatchObject({ status: 502 });
    expect(getMetrics()).toMatchObject({ upstreamInvocations: 1, upstreamQueueRetries: 0, upstreamRetries: 0 });
  });

  it("mede duas idas paralelas sem misturar fila e coletor", async () => {
    let n = 0;
    await executar(async r => r.url.includes("processo") ? resposta(200, "1") : resposta(++n === 1 ? 503 : 200),
      () => Promise.all([upstreamFetch("/processo"), upstreamFetch("/outra")]));
    expect(pontos[0].doubles).toEqual([0, 0, 0, 2, 3]);
    expect(getMetrics()).toMatchObject({ upstreamTrips: 2, upstreamInvocations: 3, upstreamRetries: 2, upstreamQueueRetries: 1 });
  });

  it("conta a ida do portal sem alterar o contador legado das APIs", async () => {
    vi.stubGlobal("fetch", async () => resposta(200));
    await instrumentTool("portal", () => fetchEcidadaniaJson("/teste"), analytics)({});
    expect(pontos[0].doubles).toEqual([0, 0, 0, 1, 1]);
    expect(getMetrics()).toMatchObject({ upstreamTrips: 1, upstreamInvocations: 1, upstreamCalls: 0 });
  });

  it("recusa anterior ao transporte não gera ida", async () => {
    vi.mocked(globalBucket.tryConsume).mockReturnValue(false);
    await expect(upstreamFetch("/processo")).rejects.toMatchObject({ status: 429 });
    expect(getMetrics()).toMatchObject({ upstreamTrips: 0, upstreamInvocations: 0 });
  });
});

describe("erros e cache no limite do callback", () => {
  it("conta só o resultado final, incluindo erro sem envelope e exceção", async () => {
    await executar(vi.fn(), async () => toolError("inválido", "contrato"));
    await executar(vi.fn(), async () => ({ isError: true }));
    await expect(executar(vi.fn(), async () => { throw Error("falhou"); })).rejects.toThrow("falhou");
    await executar(vi.fn(), async () => { toolError("descartado", "contrato"); return {}; });
    expect(erroFerramenta).toHaveBeenCalledTimes(3);
    expect(pontos.map(p => p.doubles?.[0])).toEqual([1, 1, 1, 0]);
    expect(getMetrics()).toMatchObject({ toolCalls: 4, toolErrors: 3, perTool: { controle: { calls: 4, errors: 3 } } });
  });

  it("o retrato anterior conserva a contagem por ferramenta", async () => {
    await executar(vi.fn(), async () => ({}));
    const antes = getMetrics();
    await executar(vi.fn(), async () => ({ isError: true }));
    expect(antes.perTool.controle).toEqual({ calls: 1, errors: 0 });
    expect(getMetrics().perTool.controle).toEqual({ calls: 2, errors: 1 });
  });

  it("construir um erro fora da ferramenta não é uma chamada", () => {
    toolError("inválido", "contrato");
    expect(getMetrics()).toMatchObject({ toolCalls: 0, toolErrors: 0 });
  });

  it("mantém a linha de protocolo fora dos contadores de ferramentas", () => {
    recordProtocolMethods(analytics, undefined, { method: "tools/call", id: 1 }, 400);
    expect(pontos[0].doubles).toEqual([1, 0, 0, 0, 0]);
    expect(getMetrics()).toMatchObject({ toolCalls: 0, toolErrors: 0 });
  });

  it("separa a espera da agenda do acerto e da ida sem alterar as cinco colunas", async () => {
    let liberar!: () => void;
    const trava = new Promise<void>(resolve => { liberar = resolve; });
    const ler = () => cachedFetch(AGENDA_RESUMO, {}, CACHE_DYNAMIC, () => upstreamFetch("/teste"));
    const fila = vi.fn(async () => { await trava; return resposta(200); });
    const observar = vi.spyOn(l0, "l0Get");
    const consultas = [executar(fila, ler), executar(fila, ler)];
    try {
      await vi.waitFor(() => expect(observar).toHaveBeenCalledTimes(2));
    } finally { liberar(); }
    await Promise.all(consultas);
    await executar(fila, ler);
    expect(fila).toHaveBeenCalledTimes(1);
    expect(pontos.map(p => p.blobs?.[2])).toEqual(["live", "live", "cached"]);
    expect(pontos.map(p => p.doubles)).toEqual(expect.arrayContaining([
      [0, 1, 0, 1, 1], [0, 1, 0, 0, 0], [0, 1, 1, 0, 0],
    ]));
    expect(getMetrics()).toMatchObject({
      toolCalls: 3, cacheLookups: 3, cacheShared: 1, cacheL0Hits: 1, cacheMisses: 1, upstreamTrips: 1,
    });
  });
});
