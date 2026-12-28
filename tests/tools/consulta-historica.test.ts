import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { materiaDosVotos } from "../../src/tools/ecidadania.js";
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
    votos: async (materia: string | number, uf?: string, pagina?: number) => {
      const r = await cli.callTool({ name: "senado_ecidadania_consultas_votos", arguments: { materia, uf, pagina } });
      expect(r.isError).not.toBe(true);
      return r.structuredContent;
    },
    detalhe: (id: number) => cli.callTool({ name: "senado_ecidadania_obter_consulta", arguments: { id } }),
  };
}

it("normaliza só inteiros seguros positivos e preserva o filtro textual da matéria", () => {
  expect(materiaDosVotos.parse(134775)).toBe("134775");
  expect(materiaDosVotos.parse(Number.MAX_SAFE_INTEGER)).toBe("9007199254740991");
  for (const texto of ["00134775", "PLS 2/2015", "Ementa"]) expect(materiaDosVotos.parse(texto)).toBe(texto);
  for (const valor of [null, true, false, {}, [134775], 0, -1, 1.5, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1]) {
    expect(materiaDosVotos.safeParse(valor).success).toBe(false);
  }
});

it("consulta 134775 por número ou texto na mesma edição, sem varredura ou coerção de outros tipos", async () => {
  const dados = linhasDeExemplo();
  const votos = {
    ...exemplo, id: 134775, votosSim: 12094, votosNao: 67, totalVotos: 12161,
    votosPorUf: { DF: { sim: 625, nao: 5 } }, referencePeriod: "2026-12-27",
  };
  const db = bancoC3(dados, [{ ...corpus[0], id: votos.id, payload: votos }]);
  const d1 = d1De(db);
  const spy = vi.spyOn(d1, "prepare");
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1 } as never));
  try {
    await cli.listTools();
    const chamada = (materia: unknown) => cli.callTool({
      name: "senado_ecidadania_consultas_votos", arguments: { materia, uf: "DF", limite: 1 },
    });
    for (const invalido of [null, false, 0, -1, 134775.5, Number.MAX_SAFE_INTEGER + 1]) {
      expect((await chamada(invalido)).isError).toBe(true);
    }
    expect(spy).not.toHaveBeenCalled();
    for (const materia of [134775, "134775", "00134775"]) {
      const r = await chamada(materia);
      expect(r.isError).not.toBe(true);
      expect(r.structuredContent).toMatchObject({
        total: 1, consultas: [{ ...votos, recorteUf: { uf: "DF", votosSim: 625, votosNao: 5, totalVotos: 630 } }],
      });
    }
    for (const [sql] of spy.mock.calls) {
      if (/FROM c3_acervo_/.test(sql)) expect(sql).toMatch(/WHERE codigo = \?/);
      if (/FROM ecidadania_current/.test(sql)) expect(sql).toMatch(/entity_id = \?/);
    }
  } finally { await cli.close(); db.close(); }
});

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
