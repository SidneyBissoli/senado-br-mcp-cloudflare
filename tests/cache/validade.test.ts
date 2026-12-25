import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { _resetStore, l0Get, l0Set } from "../../src/cache/l0-memory.js";
import { AGENDA_RESUMO, cachedFetchWithMeta } from "../../src/cache/manager.js";
import { CACHE_DYNAMIC, CACHE_ON_DEMAND, CACHE_SEMI_STATIC, CACHE_STATIC } from "../../src/types.js";
import { _resetMetrics, getMetrics } from "../../src/metrics.js";

const inicio = Date.parse("2026-03-01T00:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();
const origem = vi.fn(async () => "novo");
const ler = (baseUrl = "a") => cachedFetchWithMeta(AGENDA_RESUMO, { baseUrl }, CACHE_DYNAMIC, origem);

function simular(valor: unknown) {
  const match = vi.fn(async () => Response.json(valor));
  vi.stubGlobal("caches", { default: { match, put: vi.fn() } });
  return match;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(inicio);
  _resetMetrics();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  _resetStore();
});

it.each([CACHE_DYNAMIC, CACHE_ON_DEMAND, CACHE_SEMI_STATIC, CACHE_STATIC])(
  "a promoção conserva a coleta e expira no limite de $l1Ttl s, mesmo com L1 atrasado",
  async categoria => {
    const fim = inicio + categoria.l1Ttl * 1000;
    const match = simular({ _provMeta: { fetchedAt: iso(inicio) }, v: "anterior" });
    const buscar = () => cachedFetchWithMeta("cadastro", {}, categoria, origem);
    for (const t of [fim - 733, fim - 1]) {
      vi.setSystemTime(t);
      expect(await buscar()).toEqual({ value: "anterior", fetchedAt: iso(inicio), fromCache: true });
    }
    expect(match).toHaveBeenCalledOnce();
    vi.setSystemTime(fim);
    expect(await buscar()).toEqual({ value: "novo", fetchedAt: iso(fim), fromCache: false });
    expect(match).toHaveBeenCalledTimes(2);
    expect(getMetrics()).toMatchObject({ cacheL0Hits: 1, cacheL1Hits: 1, cacheMisses: 1 });
  },
);

it.each([
  {}, { fetchedAt: null }, { fetchedAt: inicio }, { fetchedAt: "" }, { fetchedAt: "inválida" },
  { fetchedAt: "2026-02-29T00:00:00.000Z" }, { fetchedAt: iso(inicio + 1) },
  { fetchedAt: iso(inicio - 60_000) }, { fetchedAt: iso(inicio - 60_001) },
])("ignora envelope com metadados ausentes, inválidos, futuros ou vencidos (%j)", async meta => {
  simular({ _provMeta: meta, v: "anterior" });
  expect(await ler()).toEqual({ value: "novo", fetchedAt: iso(inicio), fromCache: false });
  expect(getMetrics()).toMatchObject({ cacheL1Hits: 0, cacheMisses: 1 });
});

it("mantém a leitura legada sem inventar um novo prazo local", async () => {
  const match = simular("legado");
  expect(await ler()).toEqual({ value: "legado", fetchedAt: iso(inicio), fromCache: true });
  match.mockResolvedValueOnce(Response.json({ _provMeta: { fetchedAt: iso(inicio) }, v: "atual" }));
  expect((await ler()).value).toBe("atual");
  expect(origem).not.toHaveBeenCalled();
});

it("o prazo curto de L0 continua valendo quando sobra tempo em L1", async () => {
  const match = simular({ _provMeta: { fetchedAt: iso(inicio) }, v: "original" });
  await ler();
  vi.setSystemTime(inicio + 30_000);
  expect((await ler()).fetchedAt).toBe(iso(inicio));
  expect(match).toHaveBeenCalledTimes(2);
});

it("descarta a entrada local se o relógio retroceder para antes da coleta", async () => {
  simular({ _provMeta: { fetchedAt: iso(inicio) }, v: "anterior" });
  await ler();
  vi.setSystemTime(inicio - 1);
  expect((await ler()).value).toBe("novo");
});

it("sem Cache API, volta à origem no limite local e preserva as chaves por base", async () => {
  vi.stubGlobal("caches", undefined);
  await ler();
  await ler("b");
  vi.setSystemTime(inicio + 29_999);
  expect((await ler()).fromCache).toBe(true);
  vi.setSystemTime(inicio + 30_000);
  expect((await ler()).fromCache).toBe(false);
  expect(origem).toHaveBeenCalledTimes(3);
});

it("não mantém entrada de duração zero", () => {
  l0Set("sem-prazo", "valor", 0);
  expect(l0Get("sem-prazo")).toBeUndefined();
});

it("reavalia a idade ao terminar a leitura do corpo de L1", async () => {
  const corpo = { _provMeta: { fetchedAt: iso(inicio) }, v: "anterior" };
  vi.setSystemTime(inicio + 59_999);
  vi.stubGlobal("caches", { default: { match: async () => ({
    text: async () => { vi.setSystemTime(inicio + 60_000); return JSON.stringify(corpo); },
  }) } });
  expect((await ler()).value).toBe("novo");
});

it("uma gravação tardia em L1 não estende a validade da coleta", async () => {
  let corpo: string | undefined;
  vi.stubGlobal("caches", { default: {
    match: async () => corpo && new Response(corpo),
    put: async (_: Request, r: Response) => {
      corpo = await r.text();
      vi.setSystemTime(Date.now() + 59_999);
    },
  } });
  const primeira = await ler();
  expect(await ler()).toEqual({ ...primeira, fromCache: true });
  vi.setSystemTime(inicio + 60_000);
  expect((await ler()).fetchedAt).toBe(iso(inicio + 60_000));
  expect(origem).toHaveBeenCalledTimes(2);
});
