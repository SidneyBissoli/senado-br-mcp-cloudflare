import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { describe, expect, it } from "vitest";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";
import { captura, fonteLocal } from "../support/fonte-local.js";

const historico = { codigoMateria: 158930, secao: "tramitacao" };
const gravacao = captura("obter_materia-158930");
const pec = (url: URL) => gravacao.interacoes.find(i => new URL(i.url).pathname === url.pathname)!.json;
const fim = { temMais: false, proximaPagina: null, argumentosProximaPagina: null };
const linhas = Array.from({ length: 3 }, (_, i) => ({
  id: i + 100, codigoMateria: i + 200, dataDeliberacao: "2026-12-0" + (i + 1),
}));

describe.each(["full", "openai-app"] as const)("continuação de matérias em %s", perfil => {
  const { chamar } = fonteLocal(perfil);

  it("reconstitui os 176 informes da PEC 45 sem os 20 repetidos pela troca de limite", async () => {
    const a = await chamar("obter_materia", { ...historico, limite: 120 }, pec);
    expect(a).toMatchObject({ total: 176, count: 120, pagina: 1, limite: 120, temMais: true,
      trecho: { inicio: 57, fim: 176 }, proximaPagina: 2 });
    expect(a.argumentosProximaPagina).toEqual({ ...historico, pagina: 2, limite: 120 });
    expect(a.ordemTramitacao).toMatch(/bloco mais recente.*trecho.inicio crescente/);
    expect(a.aviso).toMatch(/pagina=2.*limite=120/);
    const b = await chamar("obter_materia", a.argumentosProximaPagina, pec);
    expect(b).toMatchObject({ total: 176, count: 56, trecho: { inicio: 1, fim: 56 }, ...fim });
    const serie = [...b.tramitacoes, ...a.tramitacoes];
    expect(serie[0].data).toMatch(/^2023-08-03/);
    expect(serie.at(-1).data).toMatch(/^2024-02-16/);
    expect(serie.every((x, i) => !i || x.data >= serie[i - 1].data)).toBe(true);
    const troca = await chamar("obter_materia", { ...a.argumentosProximaPagina, limite: 100 }, pec);
    expect(troca.trecho).toEqual({ inicio: 1, fim: 76 });
    expect(troca.tramitacoes.slice(-20)).toEqual(a.tramitacoes.slice(0, 20));
    const alem = await chamar("obter_materia", { ...historico, limite: 120, pagina: 3 }, pec);
    expect(alem).toMatchObject({ count: 0, total: 176, trecho: null, ...fim });
  });

  it("estabiliza empates atravessando a página e preserva informes iguais ou sem data", async () => {
    const informes = ["Z", "A", "A"].map(descricao => ({ data: "2026-01-02", descricao }));
    const ler = (args: Record<string, unknown>, ordem: typeof informes) => chamar("obter_materia", args,
      url => url.pathname.endsWith("/8503515.json")
        ? { autuacoes: [{ informesLegislativos: [...ordem, { descricao: "Sem data" }] }] } : pec(url));
    const a = await ler({ ...historico, limite: 2 }, informes);
    const b = await ler(a.argumentosProximaPagina, informes.reverse());
    expect([...b.tramitacoes, ...a.tramitacoes].map(x => x.descricao)).toEqual(["Sem data", "A", "A", "Z"]);
    expect(a.ordemTramitacao).toContain("cronologia é incerta");
    expect(b.ordemTramitacao).toBe(a.ordemTramitacao);
    expect(b).toMatchObject({ total: 4, ...fim });
  });

  it("explicita limites padrão distintos e percorre textos em ordem direta", async () => {
    const a = await chamar("obter_materia", historico, pec);
    expect(a.argumentosProximaPagina).toEqual({ ...historico, limite: 100, pagina: 2 });
    const docs = () => Array.from({ length: 51 }, (_, id) => ({ id, urlDocumento: "item-" + id }));
    const args = { ...historico, secao: "textos" };
    const textos = await chamar("obter_materia", args, docs);
    expect(textos.trecho).toEqual({ inicio: 1, fim: 50 });
    expect(textos.argumentosProximaPagina).toEqual({ ...args, limite: 50, pagina: 2 });
    const ultima = await chamar("obter_materia", textos.argumentosProximaPagina, docs);
    expect(ultima).toMatchObject({ trecho: { inicio: 51, fim: 51 }, textos: [{ url: "item-0" }], ...fim });
  });

  it("preserva datas, booleano, tema e ordenação sem usar chaves internas da API", async () => {
    const args = { palavraChave: "água", dataInicioDeliberacao: "20260101", dataFimDeliberacao: "2026-12-28",
      tramitando: false, ordenarPor: "dataDeliberacao", ordem: "asc", limite: 2 };
    const r = await chamar("buscar_materias", args, () => linhas);
    expect(r.argumentosProximaPagina).toEqual({ ...args, pagina: 2 });
    const b = await chamar("buscar_materias", r.argumentosProximaPagina, () => linhas);
    expect(b).toMatchObject({ trecho: { inicio: 3, fim: 3 }, materias: [{ codigo: 202 }], ...fim });
  });
});

describe("continuação de processos", () => {
  const { chamar } = fonteLocal("full");

  it("mantém autor e tipo da tramitação da busca", async () => {
    const args = { sigla: "PEC", ano: 2025, autor: "Comissão", tramitando: "N", limite: 2 };
    const r = await chamar("search_processos", args, () => linhas);
    expect(r.argumentosProximaPagina).toEqual({ ...args, pagina: 2 });
    const b = await chamar("search_processos", r.argumentosProximaPagina, () => linhas);
    expect(b).toMatchObject({ trecho: { inicio: 3, fim: 3 }, processos: [{ id: 102 }], ...fim });
  });

  it.each([
    { secao: "relatorias", codigoParlamentar: 77, dataReferencia: "20261201" },
    { secao: "emendas", codigoParlamentarAutor: 77, dataInicio: "20260101", dataFim: "2026-12-01" },
    { secao: "prazos", idTipoPrazo: 42 },
  ])("repete a seção e filtros de $secao", async filtros => {
    const args = { ...filtros, idProcesso: 8503515, codigoColegiado: 34, limite: 2 };
    const fonte = () => linhas.map(x => ({ ...x, ...args }));
    const r = await chamar("processo_detalhe", args, fonte);
    expect(r.argumentosProximaPagina).toEqual({ ...args, pagina: 2 });
    const b = await chamar("processo_detalhe", r.argumentosProximaPagina, fonte);
    expect(b).toMatchObject({ total: 3, count: 1, trecho: { inicio: 3, fim: 3 }, ...fim });
  });

  it("fixa a data de referência efetiva quando a continuação atravessa a meia-noite", async () => {
    const args = { secao: "prazos", idTipoPrazo: 2, limite: 1 };
    const r = await chamar("processo_detalhe", args, () => linhas.map(x => ({ ...x, idTipoPrazo: 2 })));
    expect(r.argumentosProximaPagina).toEqual({ ...args, pagina: 2, dataReferencia: "2026-12-31" });
  });

  it("distingue a pesquisa por tema e as chaves de matéria e processo no catálogo", async () => {
    const c = await conectarComoCliente(createServer({} as Env, undefined, { toolProfile: "full" }));
    try {
      const { tools } = await c.listTools();
      const buscar = tools.find(t => t.name === "senado_search_processos")!;
      expect(buscar.description).toMatch(/palavraChave a senado_buscar_materias/);
      expect(buscar.inputSchema.properties).not.toHaveProperty("palavraChave");
      const obter = tools.find(t => t.name === "senado_obter_materia")!;
      expect(obter.description).toContain("argumentosProximaPagina");
      expect(obter.inputSchema.properties?.limite).toMatchObject({ maximum: 120 });
      const detalhe = tools.find(t => t.name === "senado_processo_detalhe")!;
      expect(detalhe.inputSchema.properties?.idProcesso).toMatchObject({ description: expect.stringContaining("8503515") });
    } finally { await c.close(); }
  });
});
