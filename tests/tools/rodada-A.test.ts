import { describe, expect, it } from "vitest";
import { captura, corpo, fonteLocal } from "../support/fonte-local.js";

const periodo = { dataInicio: "20231101", dataFim: "20231110" };
const codigoSenador = 5672;
const sigla = "CCJ";
const vazia = { AgendaReuniao: { reunioes: { reuniao: [] } } };
const despesas = () => corpo("execucao_orcamentaria-despesas-2023-por-grupo");
const receitas = () => ({ receitas: [{ ano: "2023", mes: "01", origem_cod_desc: "Serviços", receita_anual_prevista: 0, receita_arrecadada: 3 }] });
const votos = () => corpo("votacao_comissao-ccj-2023-11");
const busca = { dataFimApresentacao: "20231231" };

describe.each(["full", "openai-app"] as const)("Períodos %s", perfil => {
  const { chamar, recusar, urls } = fonteLocal(perfil);

  it("C06 reunião exige um único caminho", async () => {
    await recusar("reuniao_comissao", { codigoReuniao: 12078, sigla: "CMA", data: "20261221" },
      /codigoReuniao/, () => corpo("reuniao_comissao-12078"));
  });
  it("C06 fim só no CN", async () => {
    await recusar("agenda_plenario", { dataFim: "20261231" }, /dataFim/);
    await chamar("agenda_plenario", { data: "20231101", escopo: "cn", dataFim: "20231110" },
      () => corpo("agenda_plenario-2023-11-08"));
    expect(urls[0]).toContain("/cn/20231101/20231110.json");
  });

  const ferramentas = perfil === "full" ? ["votacoes_senador", "discursos_senador"] : ["votacoes_senador"];
  for (const nome of ferramentas) {
    it.each([{ dataInicio: "20231101" }, { dataFim: "20231110" }, { ano: 2024, ...periodo },
      { ano: 2023, dataInicio: "20231101" }, { dataInicio: "20230229", dataFim: "20230301" }])
    ("P03 " + nome + " %j", async args => {
      await recusar(nome, { codigoSenador, ...args }, /dataInicio|ano|inválida/i,
        () => nome === "votacoes_senador" ? [] : corpo("discursos_senador-5672-2023-11"));
    });
    it("P03 " + nome + " preserva fatias na virada", async () => {
      const s = await chamar(nome, { codigoSenador, dataInicio: "20231231", dataFim: "20240101" },
        () => nome === "votacoes_senador" ? [] : { Pronunciamentos: { Pronunciamento: [] } });
      expect(s.provenance.data_vintage).toBe("2023-12-31/2024-01-01");
      expect(urls).toHaveLength(2);
      expect(urls.map(u => u.replaceAll("-", ""))).toEqual(expect.arrayContaining([
        expect.stringContaining("20231231"), expect.stringContaining("20240101"),
      ]));
    });
  }

  it("C03 fim passado inclui as reuniões gravadas de 7 e 8/11", async () => {
    const reunioes = captura("reunioes_comissao-ccj-2023-11").interacoes.flatMap(
      d => (d.json as any).AgendaReuniao.reunioes.reuniao);
    const s = await chamar("reunioes_comissao", { sigla, dataFim: "20231110" }, u => {
      const [di, df] = u.pathname.match(/\d{8}/g)!;
      const reuniao = reunioes.filter(r => {
        const dia = r.dataInicio.slice(0, 10).replaceAll("-", "");
        return dia >= di && dia <= df;
      });
      return { AgendaReuniao: { reunioes: { reuniao } } };
    });
    expect(s.periodo).toEqual({ dataInicio: "20231028", dataFim: "20231110" });
    expect(s.reunioes.map((r: any) => r.data)).toEqual(expect.arrayContaining(["2023-11-07", "2023-11-08"]));
    expect(urls.sort()).toEqual(["/comissao/agenda/20231028/20231104.json", "/comissao/agenda/20231105/20231110.json"]);
  });
  it.each([
    [{}, "20261218", "20261231", 14],
    [{ dataInicio: "20270101" }, "20270101", "20270114", 14],
    [{ dataFim: "20240301" }, "20240217", "20240301", 14],
    [{ dataInicio: "20240201", dataFim: "20240302" }, "20240201", "20240302", 31],
  ] as const)("C03 intervalo inclusivo %j", async (args, dataInicio, dataFim, n) => {
    const s = await chamar("reunioes_comissao", { sigla, ...args }, u => u.pathname.includes("/lista/colegiados")
      ? { ListaColegiados: { Colegiados: { Colegiado: [{ Sigla: sigla, Codigo: "1" }] } } } : vazia);
    expect(s.periodo).toEqual({ dataInicio, dataFim });
    const inicio = Date.parse(dataInicio.replace(/(....)(..)(..)/, "$1-$2-$3T00:00:00Z"));
    const dias = Array.from({ length: n }, (_, i) =>
      new Date(inicio + i * 86400000).toISOString().slice(0, 10).replaceAll("-", ""));
    const intervalos = urls.filter(u => u.includes("/agenda/")).sort();
    expect(intervalos).toHaveLength(Math.ceil(n / 8));
    expect(intervalos.flatMap(u => {
      const [di, df = di] = u.match(/\d{8}/g)!;
      return dias.filter(d => d >= di && d <= df);
    })).toEqual(dias);
  });
  it.each([["20230229", "20230301"], ["20240201", "20240303"], ["20240102", "20240101"]])
  ("C03 recusa %s até %s", async (dataInicio, dataFim) => {
    await recusar("reunioes_comissao", { sigla, dataInicio, dataFim }, /inválida|anterior|30 dias/, () => vazia);
  });
  it.each(["agenda_plenario", "resultado_plenario"])("C03 %s começa no dia 01", async nome => {
    for (const data of ["20261201", "20261221"]) {
      const s = await chamar(nome, { data, escopo: "mes" }, () => ({
        [nome === "agenda_plenario" ? "AgendaPlenario" : "ResultadoPlenario"]: { Sessoes: { Sessao: [] } },
      }));
      expect(urls[0]).toContain("/mes/20261201.json");
      expect(s.data).toBe("20261201");
      expect(s.provenance.data_vintage).toBe("2026-12");
    }
    await recusar(nome, { data: "20260229" }, /inválida/);
  });
  it("C03 dia do plenário em Brasília", async () => {
    await chamar("agenda_plenario", {}, () => ({ AgendaPlenario: { Sessoes: { Sessao: [] } } }));
    expect(urls[0]).toContain("/dia/20261231.json");
  });

  it("L05 sete datas em Brasília não abrem uma fatia no ano seguinte", async () => {
    await chamar("search_votacoes", { dias: 7 });
    expect(urls).toEqual(["/votacao.json?dataFim=2026-12-31&dataInicio=2026-12-25"]);
  });

  const casos: [string, Record<string, unknown>, RegExp][] = [
    ["search_votacoes", { sigla: "PEC" }, /12 meses/],
    ["buscar_materias", busca, /um ano/],
  ];
  if (perfil === "full") casos.push(
    ["buscar_legislacao", { tipo: "LEI" }, /2026/],
    ["processo_detalhe", { secao: "relatorias", codigoColegiado: 34 }, /abertas/],
    ["processo_detalhe", { secao: "prazos", dataFim: "20231110" }, /vigentes/],
    ["search_processos", busca, /um ano/],
  );
  for (const [nome, args, regra] of casos) {
    it.each([0, 2])("L05 " + nome + " " + (args.secao ?? "") + " total %i", async n => {
      const itens = Array.from({ length: n }, () => ({ dataApresentacao: "2023-05-01" }));
      const s = await chamar(nome, { ...args, limite: 1 }, () => nome === "buscar_legislacao"
        ? { ListaDocumento: { documentos: { documento: itens } } } : itens);
      expect(s.total).toBe(n);
      expect(s.aviso).toMatch(regra);
      expect(s.provenance.data_vintage).toMatch(/2026|um ano|12 meses/);
      if (n) expect(s.aviso).toMatch(/pagina=2/);
      if (nome === "buscar_legislacao") expect(urls[0]).toContain("ano=2026");
      if (args.secao === "relatorias") expect(urls[0]).toContain("dataReferencia=2026-12-31");
    });
    it("L05 " + nome + " " + (args.secao ?? "") + " período expresso", async () => {
      const filtro = nome === "buscar_legislacao" ? { ano: 2023 } : nome === "processo_detalhe"
        ? { dataReferencia: "20231108", secao: args.secao } : nome === "search_votacoes"
        ? periodo : { ...busca, dataInicioApresentacao: "20231201" };
      const s = await chamar(nome, filtro, () => nome === "buscar_legislacao"
        ? { ListaDocumento: { documentos: { documento: [] } } } : []);
      expect(s.aviso).toBeUndefined();
      expect(s.provenance.data_vintage).toContain("2023");
      expect(urls[0]).toContain("2023");
    });
  }
});

describe("Modos exclusivos do perfil completo", () => {
  const { chamar, recusar, urls } = fonteLocal("full");
  it("C06 vetos por ano e status", async () => {
    await recusar("vetos", { ano: 2023, status: "tramitando" }, /status/, () => corpo("vetos-2023"));
    await recusar("vetos", { ano: 2019, apuracao: true, status: "encerrados" }, /status/);
    const s = await chamar("vetos", { ano: 2023 }, () => corpo("vetos-2023"));
    expect(s.total).toBe(49);
    expect(s.vetos.filter((v: any) => !v.emTramitacao)).toHaveLength(45);
    await chamar("vetos", { status: "tramitando" }, () => corpo("vetos-2023"));
    expect(urls[0]).toContain("/aposrcn.json");
  });
  it.each([{ por: "comissao", siglaComissao: sigla, codigoSenador },
    { por: "senador", codigoSenador, siglaComissao: sigla },
    { por: "materia", sigla: "PL", numero: 1, ano: 2023, codigoSenador }])
  ("C06 filtros fora do eixo %j", async args => {
    await recusar("votacao_comissao", { ...args, ...periodo }, /por=/, votos);
  });
  it("C06 mantém comissão nos eixos de senador e matéria", async () => {
    for (const filtro of [{ por: "senador", codigoSenador }, { por: "materia", sigla: "PL", numero: 1, ano: 2023 }]) {
      await chamar("votacao_comissao", { ...filtro, comissao: "ccj", ...periodo }, votos);
      expect(urls[0]).toContain("comissao=CCJ&dataFim=20231110&dataInicio=20231101");
    }
  });
  it("C06 dia ou período de orientação", async () => {
    await recusar("orientacao_bancada", { data: "20231108", ...periodo }, /dataInicio/);
    await chamar("orientacao_bancada", periodo, () => ({ votacoes: [] }));
    expect(urls[0]).toContain("/20231101/20231110.json");
  });
  it("C06 código de autoria positivo", async () => {
    await recusar("distribuicao_materias", { siglaComissao: sigla, codigoParlamentar: 0 }, /small|positive|>=1|maior|positivo/i);
    await chamar("distribuicao_materias", { siglaComissao: sigla, codigoParlamentar: 5672 },
      () => ({ ParlamentarcomMaterianaComissao: { Comissoes: { Comissao: [] } } }));
    expect(urls[0]).toContain("codParlamentar=5672");
  });
  it("C03 dia da agenda em Brasília", async () => {
    await chamar("agenda_comissoes", {}, () => vazia);
    expect(urls[0]).toContain("20261231");
  });
  it("P03 ano de discursos e filtro local de apartes", async () => {
    await recusar("discursos_senador", { codigoSenador, ano: 2023 }, /ano/);
    const s = await chamar("discursos_senador", { codigoSenador, tipo: "apartes", ...periodo },
      () => ({ Apartes: { Aparte: [{ DataPronunciamento: "2023-11-05" }, { DataPronunciamento: "2023-11-11" }] } }));
    expect(s.count).toBe(1);
    expect(urls[0]).not.toContain("dataInicio");
    const parcial = await chamar("discursos_senador", { codigoSenador, tipo: "apartes", dataFim: "20231110" },
      () => ({ Apartes: { Aparte: [{ DataPronunciamento: "2023-11-11" }] } }));
    expect(parcial.count).toBe(0);
    expect(parcial.provenance.data_vintage).toBe("até 2023-11-10");
  });
  const orc = "execucao_orcamentaria";
  it.each([["despesas", "por-origem"], ["receitas", "por-acao"], ["receitas", "por-grupo"], ["receitas", "por-fonte"]])
  ("A06 recusa %s %s", async (tipo, modo) => {
    await recusar(orc, { tipo, modo, ano: 2023 }, /modo/, tipo === "despesas" ? despesas : receitas);
  });
  it.each([true, false])("A06 despesas de 2012, estatísticas %s", async estatisticas => {
    await recusar(orc, { ano: 2012, estatisticas }, /2013/, despesas);
  });
  it("A06 preserva chaves reais e advertência estatística", async () => {
    for (const modo of ["por-grupo", "por-fonte", "por-acao", "por-ano"]) {
      const s = await chamar(orc, { ano: 2023, modo }, despesas);
      expect(s.total).toBeGreaterThan(0);
      expect(s.agregado[0].chave === "2023").toBe(modo === "por-ano");
    }
    const s = await chamar(orc, { tipo: "receitas", ano: 2023, modo: "por-origem" }, receitas);
    expect(s.agregado[0].chave).toBe("Serviços");
    const est = await chamar(orc, { estatisticas: true, ano: 2023, agruparPor: "origem" }, despesas);
    expect(est.aviso).toMatch(/não se aplica/);
    expect((await chamar(orc, { tipo: "receitas", ano: 2012 }, receitas)).total).toBe(0);
  });
});
