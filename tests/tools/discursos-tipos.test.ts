import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerDiscursosTools, discursosDoPlenario, parseDiscursoResumo } from "../../src/tools/discursos.js";
import { lerGravacao } from "../support/gravacao.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { globalBucket } from "../../src/throttle/token-bucket.js";

const callbacks = new Map<string, (p: Record<string, unknown>) => Promise<any>>();
registerDiscursosTools({ tool: (n: string, _d: string, _s: unknown, cb: any) => callbacks.set(n, cb) } as never,
  "https://legis.senado.leg.br/dadosabertos");
const fontes = ["discursos_plenario-2023-11-08", "discursos_senador-5672-2023-11"]
  .map(nome => lerGravacao("tests/fixtures/tools/" + nome)!.interacoes[0]);
beforeEach(() => {
  _resetStore();
  vi.spyOn(globalBucket, "tryConsume").mockReturnValue(true);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(fontes.find(f => f.url === String(url))!.json)));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); _resetStore(); });

async function plenaria(pagina = 1, limite = 20) {
  const r = await callbacks.get("senado_discursos_plenario")!({ dataInicio: "20231108", dataFim: "20231108", pagina, limite });
  expect(r.isError).not.toBe(true);
  expect(r.content[0].text.length).toBeLessThan(80000);
  return r.structuredContent;
}

it.each([1, 2, 6, 7])("a página %i informa o universo e os tipos antes do recorte", async pagina => {
  const s = await plenaria(pagina);
  expect(s.total).toBe(118);
  expect(s.count).toBe(pagina === 7 ? 0 : pagina === 6 ? 18 : 20);
  expect(s.unidade).toBe("pronunciamentos");
  expect(s).toMatchObject({ oradoresDistintos: 47, pronunciamentosComCodigoParlamentar: 118,
    pronunciamentosSemCodigoParlamentar: 0, contagemOradoresCompleta: true });
  expect(s.criterioOradores).toMatch(/codigoParlamentar.*períodos lidos.*antes da paginação/);
  expect(s.porTipoUsoPalavra).toContainEqual({ tipoUsoPalavra: "Discurso", total: 10 });
  expect(s.porTipoUsoPalavra).toContainEqual({ tipoUsoPalavra: "Orientação à bancada", total: 58 });
  expect(s.porTipoUsoPalavra.reduce((n: number, g: any) => n + g.total, 0)).toBe(118);
  expect(s.provenance.derived).toBe(true);
});

it("as quatro páginas no limite levam à sessão original, sem perder a íntegra", async () => {
  const todos = [];
  for (let pagina = 1; pagina <= 4; pagina++) {
    const s = await plenaria(pagina, 35);
    expect(s.comoConsultarNotas).toContain("senado_notas_taquigraficas");
    expect(s.oradoresDistintos).toBe(47);
    todos.push(...s.discursos);
  }
  expect(todos).toHaveLength(118);
  expect(new Set(todos.map(d => d.codigoParlamentar)).size).toBe(47);
  expect(todos.every(d => d.codigoSessao === 368878)).toBe(true);
  const originais = (fontes[0].json as any).DiscursosSessao.Sessoes.Sessao[0].Pronunciamentos.Pronunciamento;
  expect(todos.map(d => [d.codigo, d.url])).toEqual(originais.map((p: any) => [p.CodigoPronunciamento, p.TextoIntegral ?? null]));
});

it("o caminho por senador traz a sessão, o partido e a UF da data", async () => {
  const r = await callbacks.get("senado_discursos_senador")!({ codigoSenador: 5672, dataInicio: "20231101", dataFim: "20231130" });
  const s = r.structuredContent;
  expect(s.discursos[0]).toMatchObject({ codigoSessao: 368149, partido: "UNIÃO", uf: "AC" });
  expect(s.porTipoUsoPalavra).toEqual([{ tipoUsoPalavra: "Pela ordem", total: 1 }]);
  expect(s).not.toHaveProperty("oradoresDistintos");
  expect(s.comoConsultarNotas).toContain("codigoSessao");
  expect(s.provenance.derived).toBe(true);
});

it("mantém o código de cada sessão sem confundi-lo com o número ou a legislativa", () => {
  const Sessao = ["21", "22", "23x", null].map(CodigoSessao => ({
    CodigoSessao, NumeroSessao: "1", CodigoSessaoLegislativa: "2",
    Pronunciamentos: { Pronunciamento: { CodigoPronunciamento: "9" } },
  }));
  const itens = discursosDoPlenario({ DiscursosSessao: { Sessoes: { Sessao } } });
  expect(itens.map((i: any) => i.codigoSessao)).toEqual([21, 22, null, null]);
  expect(parseDiscursoResumo({ SessaoPlenaria: { NumeroSessao: "37" } })).toMatchObject({ codigoSessao: null, partido: null });
});

it("separa tipo ausente, tipo Discurso e apartes", async () => {
  const Aparte = [{ CodigoPronunciamento: "1" }, { TipoUsoPalavra: { Descricao: "Discurso" } }, { TipoUsoPalavra: { Descricao: " " } }];
  vi.stubGlobal("fetch", async () => Response.json({ ApartesParlamentar: { Parlamentar: { Apartes: { Aparte } } } }));
  const r = await callbacks.get("senado_discursos_senador")!({ tipo: "apartes", codigoSenador: 5672 });
  expect(r.structuredContent.unidade).toBe("apartes");
  expect(r.structuredContent.porTipoUsoPalavra).toContainEqual({ tipoUsoPalavra: null, total: 2 });
  expect(r.structuredContent.porTipoUsoPalavra).toContainEqual({ tipoUsoPalavra: "Discurso", total: 1 });
});
