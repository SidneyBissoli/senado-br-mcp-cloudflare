import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

afterEach(() => { vi.unstubAllGlobals(); _resetStore(); });

const dica = (r: { structuredContent?: unknown }) => (r.structuredContent as { hint?: string })?.hint;
const exemplo = { id: 79, totalVotos: 5, votosSim: 3, votosNao: 2, votosPorUf: { DF: { sim: 3, nao: 2 } }, referencePeriod: "2026-10-29" };
const corpus = [77, 79].map(id => ({
  entidade: "consultas_votos", id, scrapedAt: "2026-10-30T01:02:03Z", payload: { ...exemplo, id },
}));

async function cliente(db?: D1Database, toolProfile: "full" | "openai-app" = "full") {
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: db } as never, undefined, { toolProfile }));
  await cli.listTools();
  return {
    fechar: () => cli.close(),
    votos: async (materia: string, uf?: string, pagina?: number) => {
      const r = await cli.callTool({ name: "senado_ecidadania_consultas_votos", arguments: { materia, uf, pagina } });
      expect(r.isError).not.toBe(true);
      return r.structuredContent;
    },
    detalhe: (id: number) => cli.callTool({ name: "senado_ecidadania_obter_consulta", arguments: { id } }),
  };
}

it("busca exata por índice, respeitando a edição de cada UF, a página e o complemento do corpus", async () => {
  const db = bancoC3(linhasDeExemplo(), corpus);
  const d1 = d1De(db);
  const spy = vi.spyOn(d1, "prepare");
  const c = await cliente(d1);
  try {
    expect(await c.votos(" 077 ", "sp")).toMatchObject({
      total: 1, referencePeriod: "2026-11-01", meta: { itensDoCorpus: 0 },
      consultas: [{ id: 77, totalVotos: 20, recorteUf: { totalVotos: 12 }, votosPorUf: { SP: { sim: 10 }, RJ: { nao: 3 } } }],
    });
    expect(await c.votos("78", "SP")).toMatchObject({ total: 0, consultas: [] });
    expect(await c.votos("79", "DF")).toMatchObject({
      total: 1, referencePeriod: exemplo.referencePeriod, meta: { itensDoCorpus: 1 },
      consultas: [{ ...exemplo, origem: "corpus", recorteUf: { totalVotos: 5 } }],
    });
    expect(await c.votos("79", "DF", 2)).toMatchObject({ total: 1, consultas: [] });
    expect(await c.votos("999")).toMatchObject({ total: 0, consultas: [], referencePeriod: null });
    for (const [sql] of spy.mock.calls) {
      if (/FROM c3_acervo_/.test(sql)) expect(sql).toMatch(/WHERE codigo = \?/);
      if (/FROM ecidadania_current/.test(sql)) expect(sql).toMatch(/entity_id = \?/);
    }
  } finally { await c.fechar(); db.close(); }
});

it("sem projeção lê o código do corpus e não anuncia acervo vazio se apenas o código falta", async () => {
  const db = bancoC3(linhasDeExemplo(), corpus);
  db.exec("DELETE FROM c3_projecao; CREATE TABLE ecidadania_scrape_runs (id, entidade, status, run_at)");
  const c = await cliente(d1De(db));
  try {
    expect(await c.votos("79")).toMatchObject({ total: 1, referencePeriod: exemplo.referencePeriod, consultas: [exemplo] });
    expect(await c.votos("999")).toMatchObject({ total: 0, meta: { fonte: "d1-stale" }, consultas: [] });
  } finally { await c.fechar(); db.close(); }
});

for (const perfil of ["full", "openai-app"] as const) {
  it("403 em " + perfil + " preserva o erro e orienta só com evidência no arquivo", async () => {
    const db = bancoC3(linhasDeExemplo(), corpus);
    const fetch = vi.fn(async () => new Response("", { status: 403 }));
    vi.stubGlobal("fetch", fetch);
    const c = await cliente(d1De(db), perfil);
    try {
      const r = await c.detalhe(77);
      expect(r).toMatchObject({ isError: true, structuredContent: {
        error: expect.stringMatching(/403/), retryable: false,
        hint: expect.stringMatching(/cópia diária.*históricos de 2026-11-01.*senado_ecidadania_consultas_votos.*materia="77"/),
      } });
      expect(r.structuredContent).not.toHaveProperty("totalVotos");
      expect(String(dica(r)).includes("catálogo completo")).toBe(perfil === "openai-app");
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(dica(await c.detalhe(999))).not.toContain("senado_ecidadania_consultas_votos");
      expect(dica(await c.detalhe(79))).toContain("2026-10-29");
    } finally { await c.fechar(); db.close(); }
  });
}

it("403 sem banco conserva a recusa sem recomendar a correção dos parâmetros ou prometer o histórico", async () => {
  vi.stubGlobal("fetch", async () => new Response("", { status: 403 }));
  const c = await cliente();
  try {
    const r = await c.detalhe(77);
    expect(r.structuredContent).toMatchObject({ hint: expect.stringMatching(/canal não tem a cópia local/), retryable: false });
    expect(JSON.stringify(r)).not.toMatch(/operacionais|parâmetros|senado_ecidadania_consultas_votos/);
  } finally { await c.fechar(); }
});

it("cópia parcial e desatualizada sinaliza as duas condições sem consultar o portal", async () => {
  const linhas = linhasDeExemplo();
  Object.assign(linhas["consultas/consultas"][0], { origemDetalhe: null, coletadoEmDetalhe: null });
  const db = bancoC3(linhas);
  db.exec("UPDATE c3_projecao SET gerado_em='2000-01-01T00:00:00Z'");
  const fetch = vi.fn(async () => new Response("", { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  const c = await cliente(d1De(db));
  try {
    const id = Number(linhas["consultas/consultas"][0].id);
    expect((await c.detalhe(id)).structuredContent).toMatchObject({ id, avisoDetalhe: expect.stringMatching(/parcial.*desatualizada/) });
    expect(fetch).not.toHaveBeenCalled();
  } finally { await c.fechar(); db.close(); }
});
