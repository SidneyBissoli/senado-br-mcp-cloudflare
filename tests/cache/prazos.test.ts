import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { cachedFetchWithMeta } from "../../src/cache/manager.js";
import { CACHE_DYNAMIC, CACHE_ON_DEMAND, CACHE_SEMI_STATIC, CACHE_STATIC } from "../../src/types.js";

const inicio = Date.parse("2026-01-01T00:00:00Z");
const avancar = (segundos: number) => vi.setSystemTime(inicio + segundos * 1000);
const origem = vi.fn(async () => Date.now());
const curtos = [
  { ...CACHE_DYNAMIC, retencao: CACHE_ON_DEMAND },
  { ...CACHE_SEMI_STATIC, retencao: CACHE_STATIC },
];
const ler = (prazo: typeof CACHE_DYNAMIC) => cachedFetchWithMeta("cadastro", {}, prazo, origem);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  avancar(0);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  origem.mockReset();
  _resetStore();
});

function simularL1() {
  let corpo: string | undefined;
  const match = vi.fn(async () => corpo && new Response(corpo));
  const put = vi.fn(async (_k: Request, r: Response) => { corpo = await r.text(); });
  vi.stubGlobal("caches", { default: { match, put } });
  return { match, put };
}

for (const curto of curtos) {
  const longo = curto.retencao;
  it("a primeira leitura curta conserva a entrada por " + longo.l1Ttl + " s", async () => {
    const { put } = simularL1();
    const a = await ler(curto);
    expect(put.mock.calls[0][1].headers.get("cache-control")).toContain("max-age=" + longo.l1Ttl);
    _resetStore();
    avancar(longo.l1Ttl - 0.001);
    expect(await ler(longo)).toEqual({ ...a, fromCache: true });
    avancar(longo.l1Ttl);
    expect((await ler(longo)).fromCache).toBe(false);
  });

  it("a promoção longa não prolonga a leitura de " + curto.l1Ttl + " s", async () => {
    simularL1();
    const a = await ler(longo);
    _resetStore();
    avancar(curto.l1Ttl - 0.001);
    expect((await ler(longo)).fetchedAt).toBe(a.fetchedAt);
    expect((await ler(curto)).value).toBe(inicio);
    avancar(curto.l1Ttl);
    origem.mockRejectedValueOnce(new Error("indisponível"));
    await expect(ler(curto)).rejects.toThrow("indisponível");
    expect((await ler(longo)).value).toBe(inicio);
    const b = await ler(curto);
    expect(b.fromCache).toBe(false);
    expect((await ler(longo)).value).toBe(b.value);
    expect(b.value).toBe(inicio + curto.l1Ttl * 1000);
  });

  it("rejeita L1 sem data quando há prazos distintos de " + curto.l1Ttl + " e " + longo.l1Ttl, async () => {
    vi.stubGlobal("caches", { default: { match: async () => Response.json(1), put: vi.fn() } });
    expect((await ler(curto)).fromCache).toBe(false);
  });
}

it("aplica o limite local de 120 s sem encurtar os 300 s da outra leitura", async () => {
  const a = await ler(CACHE_STATIC);
  avancar(119.999);
  expect((await ler(curtos[1])).value).toBe(inicio);
  avancar(120);
  origem.mockRejectedValueOnce(new Error("falha"));
  await expect(ler(curtos[1])).rejects.toThrow("falha");
  avancar(299.999);
  expect((await ler(CACHE_STATIC)).fetchedAt).toBe(a.fetchedAt);
  avancar(300);
  expect((await ler(CACHE_STATIC)).fromCache).toBe(false);
});
