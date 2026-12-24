import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";
import { obterConsultaInternal, obterEventoInternal, listarConsultasInternal, listarIdeiasInternal, listarEventosInternal, buildConsultaResumo, buildEventoResumoEnriquecido } from "../../src/scraper/ecidadania.js";
import { parseEventoListingPage } from "../../src/scraper/eventos-listagem.js";
import { consultasHighlightCfg } from "../../src/scraper/pipeline.js";
import { _resetStore } from "../../src/cache/l0-memory.js";

afterEach(() => { vi.unstubAllGlobals(); _resetStore(); });
function portal(valor: unknown) {
  vi.stubGlobal("fetch", async () => typeof valor === "string" ? new Response(valor) : Response.json(valor));
}
const ficha = '<input id="materiaId" value="77"><section class="materia-identificacao"><span>PL 1/2026</span></section>';
const grafico = (sim: string, nao: string) =>
  '<figure class="grafico-consulta-publica"><span class="contabilizacao-favor">' + sim + '</span><span class="contabilizacao-contra">' + nao + '</span></figure>';

it.each(["<html>sem campos</html>", ficha.replace("77", "76")])("rejeita detalhe sem identidade ou de outro ID", async html => {
  portal(html);
  await expect(obterConsultaInternal(77)).rejects.toThrow();
});
it("ementa não define estado e comentário HTML não fornece contagem", async () => {
  portal(ficha + "<b>Ementa:</b><span>Atividade encerrada</span><!--" + grafico("100","50") + "-->");
  expect(await obterConsultaInternal(77)).toMatchObject({ status: null, votosSim: null, totalVotos: null, percentualSim: null });
});
it("gráfico parcial preserva o lado conhecido sem fabricar denominador", async () => {
  portal(ficha + grafico("0","10+") + '<div class="tramitacao-encerrada text-right">TRAMITAÇÃO ENCERRADA</div>');
  expect(await obterConsultaInternal(77)).toMatchObject({ status: "encerrada", votosSim: 0, votosNao: null, totalVotos: null, percentualSim: null });
});
it("zero de votos não é percentual calculável", async () => {
  portal(ficha + grafico("0","0") + '<div id="barra-voto"><a data-voto="favor">SIM</a><a data-voto="contra">NÃO</a></div>');
  expect(await obterConsultaInternal(77)).toMatchObject({ status: "aberta", totalVotos: 0, percentualSim: null, percentualNao: null });
});
it("audiência com classe inédita fica sem estado, inclusive na listagem", async () => {
  portal('<div class="audiencia-titulo">T</div><div class="situacao-audiencia-OUTRA"></div>');
  expect((await obterEventoInternal(1)).status).toBeNull();
  expect(parseEventoListingPage('<article class="resumo-audiencia resumo-audiencia-X"><a href="visualizacaoaudiencia?id=7">T</a></article>')[0]).toMatchObject({ status: null, comentarios: null });
});
it("destaques com apenas um voto publicado", async () => {
  portal([{ id: 7, votosContra: "0", identificacaoBasica: "PL 1/2025" }]);
  expect((await listarConsultasInternal({}))[0]).toMatchObject({ votosSim: null, votosNao: 0, totalVotos: null, percentualNao: null, status: null });
});
it("destaques com zero de apoios e sem contagem", async () => {
  portal([{ id: 7, titulo: "T" }, { id: 8, titulo: "B", apoiamentos: "0", habilitadaVotacao: true }]);
  expect((await listarIdeiasInternal({})).map(i => [i.apoios, i.status])).toEqual([[null, null], [0, "aberta"]]);
});
it("REST de evento sem classe ou comentários", async () => {
  portal([{ id: 7, titulo: "T", situacaoAudienciaId: 99 }]);
  expect((await listarEventosInternal({}))[0]).toMatchObject({ status: null, comentarios: null });
});
it("o resumo novo não sobrescreve o estado nem comentários já guardados", () => {
  expect(buildEventoResumoEnriquecido({ id: 1, guardado: { status: "cancelado", comentarios: 4 } })).toMatchObject({ status: "cancelado", comentarios: 4 });
});
it("a atualização de apenas um lado não combina duas coletas", () => {
  const antigo = buildConsultaResumo({ id: 77, votosSim: 30, votosNao: 60, status: "aberta" });
  expect(consultasHighlightCfg.splice(antigo, { id: 77, materia: "", ementa: "", votosSim: 40, votosNao: null, totalVotos: null })).toEqual(antigo);
});

async function comBanco(f: (chamar: (nome: string, argumentos?: Record<string, unknown>) => Promise<any>) => Promise<void>, app = false) {
  const l = linhasDeExemplo();
  const cs = l["consultas/consultas"];
  cs.push({ ...cs[0], id: 5001, status: null }, { ...cs[0], id: 5002, votosSim: null, totalVotos: null, percentualSim: null });
  l["ideias/ideias"][1].apoios = null;
  l["eventos/eventos"][0].comentarios = null;
  const db = bancoC3(l);
  portal("<html></html>");
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never, undefined, { toolProfile: app ? "openai-app" : "full" }));
  try {
    await cli.listTools();
    await f(async (nome, args = {}) => {
      const r = await cli.callTool({ name: "senado_ecidadania_" + nome, arguments: args });
      expect(r.isError).not.toBe(true);
      return r.structuredContent;
    });
  } finally { await cli.close(); db.close(); }
}
for (const app of [false, true]) {
  it("C3 lista e detalhe com status e votos ausentes, app=" + app, () => comBanco(async chamar => {
    const s = await chamar("listar_consultas", { status: "todas" });
    expect(s.consultas[0].totalVotos).toBeNull();
    expect(s.consultas[1].status).toBeNull();
    expect((await chamar("listar_consultas")).total).toBe(2);
    expect((await chamar("obter_consulta", { id: 5002 })).votosSim).toBeNull();
    expect((await chamar("listar_ideias", { status: "aberta" })).ideias[0].apoios).toBeNull();
  }, app));
  it("C3 ranking diferencia desconhecido de zero, app=" + app, () => comBanco(async chamar => {
    const s = await chamar("consultas_analise", { modo: "volume" });
    expect(s.consultas.map((c: any) => c.id)).toEqual([5000]);
    expect(s.aviso).toMatch(/ausente|incomplet/);
    const t = await chamar("consultas_analise", { modo: "volume", status: "todas" });
    expect(t.consultas.at(-1)).toMatchObject({ id: 4000, totalVotos: 0, percentualSim: null });
    expect((await chamar("consultas_analise", { modo: "polarizada", minimoVotos: 0 })).total).toBe(0);
  }, app));
}
it("enquete e comentários preservam lacunas na C3", () => comBanco(async chamar => {
  const s = await chamar("sugerir_tema_enquete", { criterios: { minimoParticipacao: 0, evitarPolarizacao: false, evitarConsenso: false } });
  expect(s.totalQualificados).toBe(1);
  expect(s.aviso).toMatch(/ausente|incomplet/);
  expect((await chamar("listar_eventos", { status: "encerrado" })).eventos.find((e: any) => e.id === 900).comentarios).toBeNull();
}));
