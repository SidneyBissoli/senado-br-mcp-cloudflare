/**
 * Contrato 2.0, tempo 1: a medição de obtenção (idas, tentativas, anomalias)
 * passa a ir à TELEMETRIA em posições fixas — blob11, double4, double5 — e o fio
 * NÃO muda: o `retrieval` continua no `structuredContent` da resposta.
 *
 * A ponte que este arquivo prende: `instrumentTool` grava a linha no `finally`,
 * FORA do escopo do coletor de rede; a medição tem de ser lida ainda dentro dele.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { instrumentTool } from "../src/instrument.js";
import { upstreamFetch, upstreamIo } from "../src/throttle/upstream.js";
import { provenanceFor, resultWithProvenance } from "../src/utils/provenance.js";
import * as tokenBucket from "../src/throttle/token-bucket.js";

const mockFetch = vi.fn();

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function fakeAnalytics() {
  const points: AnalyticsEngineDataPoint[] = [];
  return {
    points,
    dataset: {
      writeDataPoint(p: AnalyticsEngineDataPoint) {
        points.push(p);
      },
    } as unknown as AnalyticsEngineDataset,
  };
}

/** Uma tool de verdade no formato do repositório: busca na origem e devolve com proveniência. */
function toolQueBusca(path: string) {
  return async () => {
    const dados = (await upstreamFetch(path)) as Record<string, unknown>;
    return resultWithProvenance(dados, provenanceFor("SENADO_LEGIS", "https://legis.senado.leg.br/dadosabertos", path));
  };
}

describe("telemetria de obtenção (blob11, double4, double5)", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    vi.stubGlobal("fetch", mockFetch);
    vi.spyOn(tokenBucket.globalBucket, "tryConsume").mockReturnValue(true);
    vi.spyOn(upstreamIo, "sleep").mockResolvedValue(undefined);
    vi.spyOn(upstreamIo, "random").mockReturnValue(0);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("chamada que foi à origem grava a medição real: 503 superado = 1 ida, 2 tentativas", async () => {
    mockFetch
      .mockResolvedValueOnce(jsonResponse({}, 503))
      .mockResolvedValueOnce(jsonResponse({ valor: 42 }));
    const ae = fakeAnalytics();
    const wrapped = instrumentTool("senado_obter_materia", toolQueBusca("/telemetria/obtencao/a"), ae.dataset);

    const result = (await wrapped({})) as { structuredContent: { provenance: Record<string, unknown> } };

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(ae.points).toHaveLength(1);
    const p = ae.points[0]!;
    expect(p.blobs).toHaveLength(11);
    expect(p.blobs![10]).toBe("http_5xx:1");
    expect(p.doubles).toHaveLength(5);
    expect(p.doubles![0]).toBe(0);
    expect(p.doubles!.slice(3)).toEqual([1, 2]);

    // Tempo 1: o fio não mudou — o `retrieval` medido continua na resposta.
    expect(result.structuredContent.provenance.retrieval).toMatchObject({
      requests: 1,
      attempts: 2,
      unstable: true,
    });
  });

  it("ida limpa: anomalias vazias, 1 ida, 1 tentativa", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({ valor: 1 }));
    const ae = fakeAnalytics();
    await instrumentTool("senado_obter_materia", toolQueBusca("/telemetria/obtencao/b"), ae.dataset)({});
    expect(ae.points[0]!.blobs![10]).toBe("");
    expect(ae.points[0]!.doubles!.slice(3)).toEqual([1, 1]);
  });

  it("chamada sem ida à origem grava \"\", 0, 0", async () => {
    const ae = fakeAnalytics();
    await instrumentTool("senado_tabelas_referencia", async () => ({ ok: true }), ae.dataset)({});
    expect(mockFetch).not.toHaveBeenCalled();
    expect(ae.points[0]!.blobs![10]).toBe("");
    expect(ae.points[0]!.doubles).toEqual([0, 0, 0, 0, 0]);
  });

  it("a tool que lança depois de ir à origem também leva a medição", async () => {
    mockFetch.mockResolvedValueOnce(jsonResponse({}, 503)).mockResolvedValueOnce(jsonResponse({ v: 1 }));
    const ae = fakeAnalytics();
    const wrapped = instrumentTool(
      "senado_obter_materia",
      async () => {
        await upstreamFetch("/telemetria/obtencao/c");
        throw new Error("falha depois da ida");
      },
      ae.dataset,
    );
    await expect(wrapped({})).rejects.toThrow("falha depois da ida");
    expect(ae.points[0]!.doubles![0]).toBe(1);
    expect(ae.points[0]!.blobs![10]).toBe("http_5xx:1");
    expect(ae.points[0]!.doubles!.slice(3)).toEqual([1, 2]);
  });
});
