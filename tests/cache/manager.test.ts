import { describe, it, expect, vi, beforeEach } from "vitest";
import { hashParams, AGENDA_RESUMO, cachedFetch, cachedFetchWithMeta } from "../../src/cache/manager.js";
import * as l0 from "../../src/cache/l0-memory.js";
import * as l1 from "../../src/cache/l1-cache-api.js";
import { CACHE_DYNAMIC } from "../../src/types.js";

vi.mock("../../src/cache/l1-cache-api.js", () => ({
  l1Get: vi.fn(),
  l1Set: vi.fn(),
}));

vi.mock("../../src/utils/logger.js", () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("../../src/metrics.js", () => ({
  incr: vi.fn(),
}));

describe("hashParams", () => {
  it("returns a hex string", async () => {
    const hash = await hashParams({ a: 1 });
    expect(hash).toMatch(/^[0-9a-f]+$/);
  });

  it("produces consistent results for same input", async () => {
    const h1 = await hashParams({ x: "hello", y: 42 });
    const h2 = await hashParams({ x: "hello", y: 42 });
    expect(h1).toBe(h2);
  });

  it("is order-independent (sorted keys)", async () => {
    const h1 = await hashParams({ b: 2, a: 1 });
    const h2 = await hashParams({ a: 1, b: 2 });
    expect(h1).toBe(h2);
  });

  it("different params produce different hashes", async () => {
    const h1 = await hashParams({ a: 1 });
    const h2 = await hashParams({ a: 2 });
    expect(h1).not.toBe(h2);
  });
});

describe("cachedFetch", () => {
  beforeEach(() => {
    l0._resetStore();
    vi.clearAllMocks();
    vi.mocked(l1.l1Get).mockResolvedValue(undefined);
    vi.mocked(l1.l1Set).mockResolvedValue(undefined);
  });

  it("calls fetcher on complete miss and populates both caches", async () => {
    const fetcher = vi.fn().mockResolvedValue({ data: "fresh" });
    const result = await cachedFetch("test_tool", { key: "val" }, CACHE_DYNAMIC, fetcher);

    expect(result).toEqual({ data: "fresh" });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(l1.l1Set).toHaveBeenCalledOnce();
  });

  it("returns L0 hit without calling L1 or fetcher", async () => {
    // Pre-populate L0
    const paramsHash = await hashParams({ key: "val" });
    l0.l0Set(`test_l0:${paramsHash}`, { data: "l0-cached" }, 60);

    const fetcher = vi.fn();
    const result = await cachedFetch("test_l0", { key: "val" }, CACHE_DYNAMIC, fetcher);

    expect(result).toEqual({ data: "l0-cached" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(l1.l1Get).not.toHaveBeenCalled();
  });

  it("returns legacy L1 hit without populating L0", async () => {
    vi.mocked(l1.l1Get).mockResolvedValue(JSON.stringify({ data: "l1-cached" }));
    const fetcher = vi.fn();

    const result = await cachedFetch("test_l1", { key: "val" }, CACHE_DYNAMIC, fetcher);

    expect(result).toEqual({ data: "l1-cached" });
    expect(fetcher).not.toHaveBeenCalled();
    expect(l1.l1Get).toHaveBeenCalledOnce();
    expect(l0.l0Get("test_l1:" + await hashParams({ key: "val" }))).toBeUndefined();
  });

  it("falls through corrupted L1 to fetcher", async () => {
    vi.mocked(l1.l1Get).mockResolvedValue("not valid json{{{");
    const fetcher = vi.fn().mockResolvedValue({ data: "fresh" });

    const result = await cachedFetch("test_corrupt", { key: "val" }, CACHE_DYNAMIC, fetcher);

    expect(result).toEqual({ data: "fresh" });
    expect(fetcher).toHaveBeenCalledOnce();
  });
});

const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;

describe("cachedFetchWithMeta", () => {
  beforeEach(() => {
    l0._resetStore();
    vi.clearAllMocks();
    vi.mocked(l1.l1Get).mockResolvedValue(undefined);
    vi.mocked(l1.l1Set).mockResolvedValue(undefined);
  });

  it("on miss stamps fetchedAt (~now), marks fromCache:false, and persists an envelope", async () => {
    const fetcher = vi.fn().mockResolvedValue({ data: "fresh" });
    const meta = await cachedFetchWithMeta("meta_miss", { key: "val" }, CACHE_DYNAMIC, fetcher);

    expect(meta.value).toEqual({ data: "fresh" });
    expect(meta.fromCache).toBe(false);
    expect(meta.fetchedAt).toMatch(ISO_RE);

    // L1 was populated with an enveloped value carrying the timestamp.
    expect(l1.l1Set).toHaveBeenCalledOnce();
    const stored = JSON.parse(vi.mocked(l1.l1Set).mock.calls[0][2]);
    expect(stored._provMeta.fetchedAt).toBe(meta.fetchedAt);
    expect(stored.v).toEqual({ data: "fresh" });
  });

  it("preserves the original fetchedAt on an enveloped L1 hit", async () => {
    const original = new Date(Date.now() - 20_000).toISOString();
    vi.mocked(l1.l1Get).mockResolvedValue(
      JSON.stringify({ _provMeta: { fetchedAt: original }, v: { data: "cached" } }),
    );
    const fetcher = vi.fn();
    const meta = await cachedFetchWithMeta("meta_l1", { key: "val" }, CACHE_DYNAMIC, fetcher);

    expect(meta.value).toEqual({ data: "cached" });
    expect(meta.fetchedAt).toBe(original);
    expect(meta.fromCache).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("preserves the original fetchedAt on an enveloped L0 hit", async () => {
    const original = "2019-06-15T08:30:00.000Z";
    const paramsHash = await hashParams({ key: "val" });
    l0.l0Set(`meta_l0:${paramsHash}`, { _provMeta: { fetchedAt: original }, v: { data: "l0" } }, 60);

    const fetcher = vi.fn();
    const meta = await cachedFetchWithMeta("meta_l0", { key: "val" }, CACHE_DYNAMIC, fetcher);

    expect(meta.value).toEqual({ data: "l0" });
    expect(meta.fetchedAt).toBe(original);
    expect(meta.fromCache).toBe(true);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("treats a legacy (non-enveloped) cache entry as the raw value", async () => {
    vi.mocked(l1.l1Get).mockResolvedValue(JSON.stringify({ data: "legacy" }));
    const meta = await cachedFetchWithMeta("meta_legacy", { key: "val" }, CACHE_DYNAMIC, vi.fn());

    expect(meta.value).toEqual({ data: "legacy" });
    expect(meta.fromCache).toBe(true);
    expect(meta.fetchedAt).toMatch(ISO_RE); // unknown original time → best-effort now
  });
});

it("mantém respostas grandes no L1 sem reter no L0 nem repetir a ida", async () => {
  l0._resetStore();
  const valor = { nome: "á".repeat(140000) };
  vi.mocked(l1.l1Get).mockResolvedValue(undefined);
  vi.mocked(l1.l1Set).mockResolvedValue(undefined);
  const fetcher = vi.fn().mockResolvedValue(valor);
  const buscar = () => cachedFetchWithMeta("grande", {}, CACHE_DYNAMIC, fetcher);
  const original = await buscar();
  const key = "grande:" + await hashParams({});
  expect(l0.l0Get(key)).toBeUndefined();
  const texto = vi.mocked(l1.l1Set).mock.calls.at(-1)![2];
  vi.mocked(l1.l1Get).mockResolvedValue(texto);
  expect(await buscar()).toEqual({ ...original, fromCache: true });
  expect(l0.l0Get(key)).toBeUndefined();
  expect(fetcher).toHaveBeenCalledOnce();
});

describe("leituras simultâneas", () => {
  it("não associa consumidores de outras ferramentas", async () => {
    l0._resetStore();
    const buscar = vi.fn(async () => { await new Promise(r => setTimeout(r, 25)); return "ok"; });
    vi.mocked(l1.l1Get).mockResolvedValue(undefined);
    const ler = () => cachedFetch("outra", {}, CACHE_DYNAMIC, buscar);
    await Promise.all([ler(), ler()]);
    expect(buscar).toHaveBeenCalledTimes(2);
  });
  it("partilha uma falha, libera a chave e não mistura parâmetros", async () => {
    l0._resetStore();
    vi.mocked(l1.l1Get).mockResolvedValue(undefined);
    const falha = new Error("indisponível");
    const buscar = vi.fn(async () => {
      await new Promise(resolve => setTimeout(resolve, 25));
      throw falha;
    });
    const ler = (id: number) => cachedFetch(AGENDA_RESUMO, { id }, CACHE_DYNAMIC, buscar);
    const resultados = await Promise.allSettled([ler(1), ler(1), ler(2)]);
    expect(buscar).toHaveBeenCalledTimes(2);
    for (const r of resultados) expect(r).toEqual({ status: "rejected", reason: falha });
    expect(await cachedFetch(AGENDA_RESUMO, { id: 1 }, CACHE_DYNAMIC, async () => "ok")).toBe("ok");
  });
});
