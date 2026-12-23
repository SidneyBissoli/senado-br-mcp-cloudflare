import { describe, it, expect } from "vitest";
import {
  stripWrapper,
  firstArrayDeep,
  extractSessoesResultado, sessoesDaAgenda,
  parseSessaoAgenda,
  parseSessaoResultado,
  paginarResultado, ORCAMENTO_RESULTADO,
  parseOrientacaoVotacao,
  parseVeto,
  contarDispositivos,
  desfechoDoVeto,
  enxugarResultadoVeto,
  apurarVetos,
  type VetoApurado,
} from "../../src/tools/plenario.js";

describe("parseSessaoAgenda (BUG-016)", () => {
  // TipoSessao/SituacaoSessao are plain strings; pauta materia carries a sigla.
  it("maps string tipo/situacao and a sigla-bearing pauta materia", () => {
    const s = {
      CodigoSessao: "564661",
      Data: "16/06/2026",
      Hora: "14:00",
      TipoSessao: "SESSÃO DELIBERATIVA ORDINÁRIA ",
      SituacaoSessao: "Encerrada",
      Materias: {
        Materia: [
          {
            SiglaMateria: "PL",
            NumeroMateria: "00096",
            AnoMateria: "2024",
            DescricaoIdentificacaoMateria: "PL 96/2024",
            Ementa: "Altera a LDB.",
            NomeAutor: "Idilvan Alencar",
            Parecer: "Parecer favorável nº 35, de 2026. ",
          },
        ],
      },
    };
    const r = parseSessaoAgenda(s);
    expect(r.codigo).toBe(564661);
    expect(r.tipo).toBe("SESSÃO DELIBERATIVA ORDINÁRIA"); // trimmed
    expect(r.situacao).toBe("Encerrada");
    expect(r.pauta).toHaveLength(1);
    expect(r.pauta![0].materia).toBe("PL 96/2024"); // has sigla, not "00096/2024"
    expect(r.pauta![0].ementa).toBe("Altera a LDB.");
    expect(r.pauta![0].autor).toBe("Idilvan Alencar");
    expect(r.pauta![0].parecer).toBe("Parecer favorável nº 35, de 2026.");
  });

  it("has no pauta for a ceremonial session (Evento, no Materias)", () => {
    const r = parseSessaoAgenda({ CodigoSessao: "1", TipoSessao: "SESSÃO DE PREMIAÇÕES ", SituacaoSessao: "Encerrada" });
    expect(r.pauta).toBeUndefined();
    expect(r.situacao).toBe("Encerrada");
  });
});

describe("stripWrapper", () => {
  it("unwraps single-key wrappers and drops Metadados", () => {
    const result = stripWrapper({
      ResultadoPlenario: {
        noNamespaceSchemaLocation: "https://x.xsd",
        Metadados: { Versao: "1" },
        Sessoes: { Sessao: [{ codigoSessao: "1" }] },
      },
    });
    expect(result.Sessoes.Sessao).toHaveLength(1);
    expect(result.Metadados).toBeUndefined();
  });

  it("returns arrays and primitives unchanged", () => {
    expect(stripWrapper([1, 2])).toEqual([1, 2]);
    expect(stripWrapper(null)).toBeNull();
  });
});

describe("firstArrayDeep", () => {
  it("finds the first nested array", () => {
    expect(firstArrayDeep({ a: { b: { c: [1, 2, 3] } } })).toEqual([1, 2, 3]);
  });

  it("returns empty array when nothing found", () => {
    expect(firstArrayDeep({ a: { b: "x" } })).toEqual([]);
  });
});

describe("extractSessoesResultado + parseSessaoResultado", () => {
  it("parses a ResultadoPlenario response", () => {
    const response = {
      ResultadoPlenario: {
        Metadados: {},
        Sessoes: {
          Sessao: [{
            codigoSessao: "461394",
            numeroSessao: "60",
            dataSessao: "10/06/2025",
            horaSessao: "14:00",
            descricaoTipoSessao: "Sessão Deliberativa Ordinária",
            siglaCasa: "SF",
            Itens: {
              Item: [{
                codigoMateria: "161599",
                identificacao: "PROJETO DE LEI Nº 419, DE 2023\n\n",
                parecer: "Pareceres favoráveis ",
              }],
            },
          }],
        },
      },
    };
    const sessoes = extractSessoesResultado(response).map(parseSessaoResultado);
    expect(sessoes).toHaveLength(1);
    expect(sessoes[0].codigoSessao).toBe(461394);
    expect(sessoes[0].casa).toBe("SF");
    expect(sessoes[0].itens[0].codigoMateria).toBe(161599);
    expect(sessoes[0].itens[0].identificacao).toBe("PROJETO DE LEI Nº 419, DE 2023");
    expect(sessoes[0].itens[0].parecer).toBe("Pareceres favoráveis");
  });
});

describe("parseOrientacaoVotacao", () => {
  it("parses a flat camelCase orientacao item", () => {
    const result = parseOrientacaoVotacao({
      codigoVotacaoSve: 12150,
      descricaoVotacao: "Solicita calendário especial para a PEC nº 48/2023.",
      siglaTipoMateria: "RQS",
      numeroMateria: 911,
      anoMateria: 2025,
      descricaoMateria: "Requerimento nº 911, de 2025",
      dataInicioVotacao: "2025-12-09T17:18:08",
      dataTerminoVotacao: "2025-12-09T17:25:00",
      qtdVotosSim: 48,
      qtdVotosNao: 21,
      qtdVotosAbstencao: 0,
      qtdObstrucoes: 0,
      quorumInicial: 69,
      quorumFinal: 71,
      orientacoesLideranca: [
        { dataHora: "2025-12-09T17:21:37", partido: "PSD", voto: "NÃO" },
        { partido: "PT", voto: "SIM" },
      ],
    });
    // Nome da FONTE, não `codigoVotacao`: este é o terceiro espaço de
    // numeração e nenhuma tool o aceita como entrada (conserto de 24/09/2026).
    expect(result.codigoVotacaoSve).toBe(12150);
    expect(result).not.toHaveProperty("codigoVotacao");
    expect(result.materia).toBe("Requerimento nº 911, de 2025");
    expect(result.totalSim).toBe(48);
    // OBS-5: enriched fields
    expect(result.dataTermino).toBe("2025-12-09T17:25:00");
    expect(result.quorumInicial).toBe(69);
    expect(result.quorumFinal).toBe(71);
    expect(result.orientacoes).toEqual([
      { partido: "PSD", voto: "NÃO" },
      { partido: "PT", voto: "SIM" },
    ]);
  });

  it("builds materia from sigla/numero/ano when descricao is missing", () => {
    const result = parseOrientacaoVotacao({
      siglaTipoMateria: "PEC", numeroMateria: 48, anoMateria: 2023,
    });
    expect(result.materia).toBe("PEC 48/2023");
  });
});

describe("parseVeto", () => {
  it("parses a legacy veto item", () => {
    const result = parseVeto({
      Codigo: "17011",
      Materia: {
        Codigo: "166968", Sigla: "VET", Numero: "50", Ano: "2024",
        EmTramitacao: "Sim", Ementa: "Veto parcial aposto ao Projeto de Lei nº 3.149 de 2020",
      },
      MateriaVetada: { Codigo: "166093", Sigla: "PL", Numero: "3149", Ano: "2020" },
    });
    expect(result.codigo).toBe(17011);
    expect(result.identificacao).toBe("VET 50/2024");
    expect(result.emTramitacao).toBe(true);
    expect(result.materiaVetada).toEqual({ codigo: 166093, identificacao: "PL 3149/2020" });
  });

  it("handles empty input", () => {
    const result = parseVeto({});
    expect(result.codigo).toBeNull();
    expect(result.identificacao).toBeNull();
    expect(result.materiaVetada).toBeNull();
  });

  // BUG-023: tipo/dataLimiteVotacao came from non-existent fields (always null).
  it("maps tipo from Total and dataLimiteVotacao from DataSobrestacaoPauta", () => {
    const result = parseVeto({
      Codigo: "18449",
      Total: "Não",
      DataSobrestacaoPauta: "2026-08-18",
      Assunto: "Trabalho em Condição Análoga à de Escravo",
      Materia: { Sigla: "VET", Numero: "36", Ano: "2026", EmTramitacao: "Sim" },
      MateriaVetada: { Codigo: "166703", Sigla: "PL", Numero: "5760", Ano: "2023" },
    });
    expect(result.tipo).toBe("parcial"); // Total = "Não"
    expect(result.dataLimiteVotacao).toBe("2026-08-18");
    expect(result.assunto).toBe("Trabalho em Condição Análoga à de Escravo");
  });

  it("maps a total veto (Total = 'Sim')", () => {
    expect(parseVeto({ Codigo: "1", Total: "Sim" }).tipo).toBe("total");
  });
});

describe("apuração dos vetos de um ano (F08)", () => {
  const disp = (...situacoes: string[]) => situacoes.map((Situacao) => ({ Situacao }));

  it("conta os quatro rótulos medidos na fonte, com e sem acento", () => {
    expect(contarDispositivos(disp("Rejeitado", "Mantido", "Mantido", "Prejudicado", "Não Apreciado", "Nao Apreciado")))
      .toEqual({ rejeitados: 1, mantidos: 2, prejudicados: 1, naoApreciados: 2 });
  });

  it("situação ausente e rótulo novo deixam o desfecho indeterminado", () => {
    expect(contarDispositivos([{}, { Situacao: "Retirado" }]))
      .toEqual({ rejeitados: 0, mantidos: 0, prejudicados: 0, naoApreciados: 0, outras: { "(sem situação)": 1, Retirado: 1 } });
  });

  it("classifica o desfecho pelos dispositivos já votados", () => {
    const c = (rejeitados: number, mantidos: number, prejudicados: number, naoApreciados: number) =>
      desfechoDoVeto({ rejeitados, mantidos, prejudicados, naoApreciados });
    expect(c(4, 0, 0, 0)).toBe("derrubado");
    expect(c(7, 3, 0, 4)).toBe("derrubadoEmParte"); // VET 46/2023: parte votada, parte pendente
    expect(c(0, 11, 27, 0)).toBe("mantido");
    expect(c(0, 0, 3, 0)).toBe("prejudicado");
    expect(c(0, 0, 0, 44)).toBe("naoApreciado");
    expect(c(0, 0, 1, 2)).toBe("naoApreciado"); // ainda falta votar: não é prejudicado
    expect(c(50, 0, 4, 340)).toBe("derrubado");
  });

  it("enxuga o resultado bruto: contagem e a última sessão com votação", () => {
    const bruto = {
      ResultadoVetoItemCN: {
        Metadados: {},
        Veto: {
          Codigo: "16150",
          Dispositivos: { Dispositivo: [
            { Situacao: "Rejeitado", DataSessao: "2024-05-09", Conteudo: "texto longo" },
            { Situacao: "Mantido", DataSessao: "2024-03-14" },
            { Situacao: "Não Apreciado" },
          ] },
        },
      },
    };
    expect(enxugarResultadoVeto(bruto)).toEqual({
      dispositivos: { rejeitados: 1, mantidos: 1, prejudicados: 0, naoApreciados: 1 },
      ultimaSessao: "2024-05-09",
    });
  });

  it("veto total vem com um dispositivo só (objeto, não lista)", () => {
    const bruto = { ResultadoVetoItemCN: { Veto: { Dispositivos: { Dispositivo: { Situacao: "Rejeitado" } } } } };
    expect(enxugarResultadoVeto(bruto).dispositivos.rejeitados).toBe(1);
  });

  it("veto ainda não votado (objeto vazio) sai sem dispositivos", () => {
    expect(enxugarResultadoVeto({})).toEqual({
      dispositivos: { rejeitados: 0, mantidos: 0, prejudicados: 0, naoApreciados: 0 },
      ultimaSessao: null,
    });
  });

  it("soma os totais do ano e conta vetos com dispositivos pendentes", () => {
    const v = (desfecho: VetoApurado["desfecho"], d: VetoApurado["dispositivos"]): VetoApurado => ({
      codigo: 1, identificacao: "VET 1/2023", materiaVetada: null, tipo: "parcial", assunto: null,
      emTramitacao: false, desfecho, dispositivos: d, ultimaSessao: null,
    });
    const t = apurarVetos([
      v("derrubado", { rejeitados: 2, mantidos: 0, prejudicados: 0, naoApreciados: 0 }),
      v("derrubadoEmParte", { rejeitados: 1, mantidos: 1, prejudicados: 0, naoApreciados: 3 }),
      v("naoApreciado", { rejeitados: 0, mantidos: 0, prejudicados: 0, naoApreciados: 5, outras: { Retirado: 1 } }),
    ]);
    expect(t.desfechos).toEqual({ derrubado: 1, derrubadoEmParte: 1, mantido: 0, prejudicado: 0, naoApreciado: 1, indeterminado: 0 });
    expect(t.comDispositivosNaoApreciados).toBe(1);
    expect(t.dispositivos).toEqual({ total: 13, rejeitados: 3, mantidos: 1, prejudicados: 0, naoApreciados: 8 });
  });
});

describe("parseSessaoResultado items (BUG-028)", () => {
  // resultado <- textoResultado, ementa <- ementaPapeleta; empty textoResultado -> null.
  it("maps textoResultado/ementaPapeleta and distinguishes non-deliberated items", () => {
    const s = {
      codigoSessao: "564661",
      Itens: {
        Item: [
          {
            codigoMateria: "172498",
            identificacao: "PROJETO DE LEI Nº 96, DE 2024\n\n",
            DescricaoIdentificacaoMateria: "Projeto de Lei nº 96, de 2024",
            ementaPapeleta: "altera a LDB.",
            textoResultado: "Resultado da matéria: Aprovado o projeto.\n\n",
          },
          { codigoMateria: "999", textoResultado: "" }, // not deliberated
        ],
      },
    };
    const r = parseSessaoResultado(s);
    expect(r.itens[0].identificacao).toBe("Projeto de Lei nº 96, de 2024");
    expect(r.itens[0].ementa).toBe("altera a LDB.");
    expect(r.itens[0].resultado).toContain("Aprovado o projeto");
    expect(r.itens[1].resultado).toBeNull(); // empty string -> null, not ""
  });
});

describe("resultado por tamanho", () => {
  const sessao = (codigoSessao: number, n: number, tamanho = 1000) => parseSessaoResultado({
    codigoSessao, itens: Array.from({ length: n }, (_, i) => ({ codigoMateria: i + 1, ementa: "a".repeat(tamanho) })),
  });

  it("omite e conta as vazias só no mês, mantém total e a ordem em todas as páginas", () => {
    const todas = [sessao(1, 0), sessao(2, 25), sessao(3, 24), sessao(4, 1)];
    const primeira = paginarResultado(todas, "mes", 15, 1);
    expect(primeira).toMatchObject({ total: 3, count: 1, sessoesSemItensOmitidas: 1, sessoes: [todas[1]] });
    expect(primeira.aviso).toContain("pagina=2");
    expect(paginarResultado(todas, "mes", 15, 2)).toMatchObject({ total: 3, count: 2, sessoes: todas.slice(2) });
    expect(paginarResultado(todas, "mes", 15, 3)).toMatchObject({ total: 3, count: 0, sessoes: [] });
    expect(paginarResultado(todas, "sf", 1, 1)).toMatchObject({ total: 4, count: 1, sessoes: [todas[0]] });
    expect(paginarResultado([todas[0]], "mes", 10, 1)).toMatchObject({ total: 0, count: 0, sessoesSemItensOmitidas: 1 });
  });

  it("uma sessão continua em outra página sem perder nem repetir itens", () => {
    const s = sessao(3, 100);
    const itens = [];
    for (let pagina = 1; ; pagina++) {
      const p = paginarResultado([s], "cn", 15, pagina);
      expect(p).toMatchObject({ total: 1, count: 1 });
      expect(p.sessoes[0]).toMatchObject({ primeiroItem: itens.length + 1, totalItens: 100, codigoSessao: 3 });
      expect(JSON.stringify({ sessoes: p.sessoes }, null, 2).length).toBeLessThanOrEqual(ORCAMENTO_RESULTADO);
      itens.push(...p.sessoes[0].itens);
      if (!p.aviso) break;
    }
    expect(itens).toEqual(s.itens);
  });

  it("assinala um texto que sozinho estouraria o orçamento sem alterar a sessão original", () => {
    const s = sessao(1, 1, 90000);
    const p = paginarResultado([s], "sf", 10, 1);
    expect(p.sessoes[0].itens[0].ementa).toContain("[texto abreviado]");
    expect(s.itens[0].ementa).toHaveLength(90000);
  });
});

describe("envelopes do plenário sem sessões", () => {
  const Metadados = { Versao: "23/12/2026", VersaoServico: "2", DescricaoDataSet: "Sessões" };
  it.each(["AgendaPlenario", "AgendaPlenarioCN", "ResultadoPlenario", "ResultadoPlenarioCN", "ResultadoPlenarioMes"])(
    "distingue %s vazio de resposta alterada", raiz => {
      const ler = raiz.startsWith("Agenda") ? sessoesDaAgenda : extractSessoesResultado;
      const corpo = { Metadados, ...(raiz.endsWith("CN") && { noNamespaceSchemaLocation: "schema.xsd" }) };
      expect(ler({ [raiz]: corpo })).toEqual([]);
      expect(() => ler({ [raiz]: { Metadados: {} } })).toThrow();
      expect(() => ler({ [raiz]: { ...corpo, SessoesNovas: [] } })).toThrow();
    });
});
