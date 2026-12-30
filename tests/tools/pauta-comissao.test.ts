import { describe, expect, it } from "vitest";
import { parseItemPauta } from "../../src/tools/comissoes.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const codigoReuniao = 15150, sigla = "CMA", detalhe = "reuniao_comissao";
// A agenda gravada da CMA inclui as partes completas da reunião de 08/12.
const reuniao = corpo("reuniao_comissao-cma-20261221", 3).AgendaReuniao.reunioes.reuniao
  .find((r: any) => Number(r.codigo) === codigoReuniao);
const agenda = (...reunioes: unknown[]) => ({ AgendaReuniao: { reunioes: { reuniao: reunioes } } });
const cadastro = { ListaColegiados: { Colegiados: { Colegiado: { Sigla: sigla, Codigo: "1" } } } };

describe.each(["full", "openai-app"] as const)("Reunião de comissão em %s", perfil => {
  const { chamar, urls } = fonteLocal(perfil, true);

  it("conta a pauta da CMA com ou sem texto integral, distinguindo aprovação de relatório e de matéria", async () => {
    for (const incluirTextoResultado of [true, false]) {
      const r = await chamar(detalhe, { codigoReuniao, incluirTextoResultado }, () => ({ DetalheReuniao: { reuniao } }));
      expect(urls).toEqual(incluirTextoResultado ? ["/comissao/reuniao/15150.json"] : []);
      expect(r).toMatchObject({
        data: "2026-12-08", totalItensPauta: 12, totalMateriasDistintas: 12, itensSemCodigoMateria: 0,
        itensComResultado: 12, itensApreciados: 8, provenance: { derived: true },
      });
      expect(r).toMatchObject({ itensAdiados: 3, vistasConcedidas: 1 });
      const reqs = r.partes[0].itens.filter((i: any) => i.especie === "REQ");
      expect(reqs.map((i: any) => i.mencoesNaEmenta[0].materia)).toEqual(["PL 3517/2024", "PL 3517/2024", "PL 1361/2025"]);
      expect(r.itensPorEspecie).toEqual({ PL: 8, PLP: 1, REQ: 3 });
      expect(r.itensPorEstado).toEqual({ aprovado: 3, aprovado_com_emendas: 1, relatorio_aprovado: 3,
        apresentacao_aprovada: 1, adiado: 3, vista_concedida: 1 });
      expect(r.partes).toHaveLength(1);
      const [parte] = r.partes;
      expect(parte.totalItens).toBe(12);
      expect(parte.itens.map((i: any) => i.resultado)).toEqual(reuniao.partes.itens.map((i: any) => i.resultado.descricao));
      const porEstado = (e: string) => parte.itens.filter((i: any) => i.estadoResultado === e).map((i: any) => i.identificacao);
      expect(porEstado("adiado")).toEqual(["PL 5771/2025", "PL 2904/2024", "PLP 117/2024"]);
      expect(porEstado("vista_concedida")).toEqual(["PL 3517/2024"]);
      expect(porEstado("aprovado_com_emendas")).toEqual(["PL 2511/2019"]);
      expect(parte.itens[4]).toMatchObject({ apreciado: false, especie: "PL", resultado: "Vista concedida",
        ...(incluirTextoResultado ? { textoResultado: "Lido o relatório, foi concedida vista coletiva." } : { resultadoResumido: true }) });
    }
  });

  const lerPartes = (partes: unknown) => chamar(detalhe, { codigoReuniao },
    () => ({ reuniao: { codigo: codigoReuniao, descricao: "Reunião", partes } }));

  it("conta as repetições entre partes e não infere resultado pela proposta, pedidos ou rótulos contraditórios", async () => {
    const item = { nome: "REQ 4/2026", doma: { codigoMateria: "17", sigla: "REQ" }, relatorio: "Pela aprovação" };
    const r = await lerPartes({ parte: [
      { itens: { item } }, { itens: [
        { ...item, resultado: "Aprovado o relatório" }, { ...item, resultado: "Não foi concedida vista" },
        { ...item, resultado: { descricao: "Adiado", texto: "Vista concedida" } },
      ] },
    ] });
    expect(r).toMatchObject({ totalItensPauta: 4, totalMateriasDistintas: 1, itensPorEspecie: { REQ: 4 },
      itensComResultado: 3, itensApreciados: null, itensPorEstado: { relatorio_aprovado: 1, sem_resultado: 1, incerto: 2 } });
    expect(r.partes.map((p: any) => p.totalItens)).toEqual([1, 3]);
  });

  it("não deduz código de matéria a partir de idProcesso nem espécie pela ementa", async () => {
    const r = await lerPartes({ itens: { doma: { idProcesso: 8, ementa: "PL 3/2025" }, resultado: { texto: "Foi adiado?" } } });
    expect(r).toMatchObject({ totalItensPauta: 1, totalMateriasDistintas: null, itensSemCodigoMateria: 1,
      itensPorEspecie: { naoIdentificada: 1 }, itensPorEstado: { incerto: 1 } });
  });

  it("conserva a audiência sem criar item para uma coleção nula", async () => {
    const r = await lerPartes({ evento: { finalidade: "Audiência", resultadoTexto: "Realizada" }, itens: { item: null } });
    expect(r).toMatchObject({ totalItensPauta: 0, partes: [{ totalItens: 0, itens: [], evento: { resultado: "Realizada" } }] });
    expect(r.avisoResultado).toContain("atividade");
  });

  it("só oferece ampliar a consulta de 27/12 para o intervalo que falta, sem buscá-lo", async () => {
    const r = await chamar(detalhe, { sigla, data: "2026-12-27" }, u => u.pathname.includes("colegiados") ? cadastro : agenda());
    expect(r.encontrada).toBe(false);
    expect(r.ultimaReuniao).toBeUndefined();
    expect(r.periodoAnterior).toEqual({ dataInicio: "20261213", dataFim: "20261226" });
    expect(r.argumentosReunioesAnteriores).toEqual({ sigla, dataInicio: "20261201", dataFim: "20261212" });
    expect(urls.filter(p => p.includes("/agenda/")).sort()).toEqual([
      "/comissao/agenda/20261213/20261220.json", "/comissao/agenda/20261221/20261226.json", "/comissao/agenda/20261227.json",
    ]);
    const lista = await chamar("reunioes_comissao", r.argumentosReunioesAnteriores,
      u => u.pathname.includes("20261201") ? agenda(reuniao) : agenda());
    expect(lista.reunioes[0].codigo).toBe(codigoReuniao);
  });

  it("em 22/12 encontra 08/12 no limite e não sugere voltar mais", async () => {
    const r = await chamar(detalhe, { sigla, data: "20261222" }, u => u.pathname.includes("colegiados") ? cadastro
      : u.pathname.includes("20261208") ? agenda(reuniao) : agenda());
    expect(r).toMatchObject({ ultimaReuniao: { codigo: codigoReuniao }, argumentosReunioesAnteriores: null });
  });

  it("expõe lacunas antes de recuar, mesmo com reunião na primeira fatia", async () => {
    const r = await chamar(detalhe, { sigla, data: "20261222" }, u => u.pathname.includes("colegiados") ? cadastro
      : u.pathname.includes("20261208") ? agenda(reuniao)
      : u.pathname.includes("20261216") ? new Response("", { status: 500 }) : agenda());
    expect(r.ultimaReuniao).toBeUndefined();
    expect(r.diasNaoLidos).toEqual([16, 17, 18, 19, 20, 21].map(d => "2026-12-" + d));
    expect(r.argumentosReunioesAnteriores).toEqual({ sigla, dataInicio: "20261208", dataFim: "20261221" });
  });
});

it("vincula a decisão à própria matéria em qualquer ordem da CMA", () => {
  const escolhas = [
    ["PL 5539/2025", "relatorio"], ["PL 2550/2026", "relatorio"], ["PL 5354/2026", "projeto"],
  ];
  for (const ordem of [[0,1,2], [0,2,1], [1,0,2], [1,2,0], [2,0,1], [2,1,0]]) {
    const itens = ordem.map(n => reuniao.partes.itens.find((i: any) => i.nome === escolhas[n][0]));
    expect(itens.map(i => parseItemPauta(i, true))).toMatchObject(ordem.map(n => ({
      identificacao: escolhas[n][0], objetoDecisao: escolhas[n][1], atoDecisao: "aprovacao",
    })));
  }
});

it.each([
  ["PL", "Aprovado com emendas", "projeto", "aprovacao_com_emendas"],
  ["PL", "Vista concedida", "vista", "concessao"],
  ["PL", "Adiado", "apreciacao", "adiamento"],
  ["REQ", "Aprovado", "requerimento", "aprovacao"],
  ["PL", "Aprovado em parte", null, null],
  ["PL", "Apreciado parcialmente", null, null],
  ["PL", "Inconclusivo", null, null],
  ["", "Aprovado", null, null],
])("atribui só decisões explícitas a %s com resultado %s", (sigla, resultado, objetoDecisao, atoDecisao) => {
  expect(parseItemPauta({ doma: { sigla }, resultado })).toMatchObject({ resultado, objetoDecisao, atoDecisao });
});
