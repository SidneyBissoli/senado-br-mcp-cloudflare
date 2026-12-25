import { describe, expect, it } from "vitest";
import { corpo, fonteLocal } from "../support/fonte-local.js";
import { parseVotacaoComissao } from "../../src/tools/votacao-comissao.js";

const nome = "votacao_comissao";
const janela = { dataInicio: "20231101", dataFim: "20231110" };
const comissao = { por: "comissao", siglaComissao: "CCJ" };
const materia = { por: "materia", sigla: "PEC", numero: 45, ano: 2019, comissao: "CCJ" };
const senador = { por: "senador", codigoSenador: 4994, comissao: "CCJ" };
const ccj = () => corpo("votacao_comissao-ccj-2023-11");
const emenda = () => ccj().VotacoesComissao.Votacoes.Votacao.find((v: any) => v.CodigoVotacao === "35443");
const envelope = (...itens: any[]) => ({ VotacoesComissao: { Votacoes: { Votacao: itens } } });

describe("C07 — identidade, período da reunião e origem do placar", () => {
  const { chamar, urls } = fonteLocal("full", true);

  // A gravação é da comissão. Nos outros eixos simula-se uma resposta da rota indicada.
  it.each([
    [comissao, "comissao/CCJ"], [materia, "materia/PEC/45/2019"], [senador, "parlamentar/4994"],
  ] as const)("liga a reunião e os votos no eixo %j", async (eixo, caminho) => {
    const args = { ...eixo, ...janela, limite: 1 };
    const rota = eixo === comissao ? ccj : () => envelope(emenda());
    const r = await chamar(nome, args, rota);
    expect(urls).toEqual(["/votacaoComissao/" + caminho + ".json?" +
      (eixo === comissao ? "" : "comissao=CCJ&") + "dataFim=20231110&dataInicio=20231101"]);
    expect(r.provenance.source_url).toBe("https://legis.senado.leg.br/dadosabertos" + urls[0]);
    expect(r.provenance.data_vintage).toContain("2023-11-07");
    expect(r.provenance.derived).not.toBe(true);
    const v = r.votacoes[0];
    expect(v).toMatchObject({
      codigo: "35443", reuniao: "12078", codigoReuniao: 12078, data: "2023-11-07T09:57:00",
      materia: "PEC 45/2019", descricao: "Emenda nº 702 à PEC 45/2019", comissao: "CCJ",
      totalSim: 10, totalNao: 16, totalAbstencao: 0,
    });
    expect(v.votos[0]).toMatchObject({ codigoSenador: 4994, voto: "N" });
    if (eixo === senador) expect(v.votoSenador).toBe("N");
    expect((await chamar(nome, args, rota)).votacoes).toEqual(r.votacoes);
    expect(urls).toEqual([]);
  });

  it.each([comissao, materia, senador])("não transforma um voto em placar em $por", async eixo => {
    const v = emenda();
    delete v.TotalVotosSim;
    delete v.TotalVotosNao;
    delete v.TotalVotosAbstencao;
    v.Votos.Voto = v.Votos.Voto.slice(0, 1);
    const r = await chamar(nome, { ...eixo, ...janela }, () => envelope(v));
    expect(r.votacoes[0]).toMatchObject({ totalSim: null, totalNao: null, totalAbstencao: null });
    expect(r.votacoes[0].placarComputado).toBeUndefined();
    expect(r.provenance.derived).not.toBe(true);
    expect(r.avisoPlacar).toMatch(/parcial|incomplet/i);
    if (eixo === senador) expect(r.votacoes[0].votoSenador).toBe("N");
  });

  it.each([null, "", " ", -1, "1.5", "1e1", false, [], "9007199254740993"].map(valor => ({ valor })))(
    "preserva os demais totais e o zero quando o Sim é $valor", ({ valor }) => {
      expect(parseVotacaoComissao({ TotalVotosSim: valor, TotalVotosNao: "16", TotalVotosAbstencao: 0 }))
        .toMatchObject({ totalSim: null, totalNao: 16, totalAbstencao: 0 });
    },
  );

  it.each(["outro", "conflito", "sem identificação", "sem voto"])("não atribui voto individual em caso de %s", async caso => {
    const v = emenda();
    const [a, b] = v.Votos.Voto;
    v.Votos.Voto = caso === "outro" ? [b] : caso === "sem identificação" ? [{ ...a, CodigoParlamentar: "4994x" }]
      : caso === "sem voto" ? [{ ...a, QualidadeVoto: null }] : [a, { ...a, QualidadeVoto: "S" }];
    const r = await chamar(nome, senador, () => envelope(v));
    expect(r.votacoes[0].votoSenador).toBeNull();
    expect(r.avisoVoto).toBeTruthy();
    expect(r.votacoes[0].totalSim).toBe(10);
  });

  it.each([{}, { dataInicio: "20231107" }, { dataFim: "20231107" }])(
    "preserva a data observada com janela %j", async periodo => {
      const r = await chamar(nome, { ...materia, ...periodo }, () => envelope(emenda()));
      expect(r.provenance.data_vintage).toContain("2023-11-07");
      expect(r.materia).toBe("PEC 45/2019");
    },
  );

  it("não usa o ano da PEC quando falta a data da reunião", async () => {
    const r = await chamar(nome, materia, () => envelope({ CodigoVotacao: "35443" }));
    expect(r.provenance.data_vintage).toBeNull();
  });

  it("filtra localmente pela reunião e conserva os avisos de placar e continuação", async () => {
    const rota = () => envelope({ ...emenda(), TotalVotosNao: null }, { ...emenda(), CodigoVotacao: "35444" },
      { ...emenda(), DataHoraInicioReuniao: "2019-11-07T10:00:00" });
    const args = { ...materia, ...janela, limite: 1 };
    const r = await chamar(nome, args, rota);
    expect(r).toMatchObject({ total: 2, count: 1, proximaPagina: 2 });
    expect(r.votacoes[0].totalNao).toBeNull();
    expect(r.avisoPlacar).toBeTruthy();
    expect(r.aviso).toContain("pagina=2");
    const fim = await chamar(nome, { ...args, pagina: 2 }, rota);
    expect(fim.votacoes[0].codigo).toBe("35444");
    expect(fim.avisoPlacar).toBeUndefined();
    expect(fim.temMais).toBe(false);
  });

  it("as 25 votações nominais cabem por partes e conservam a ordem sem repetir leituras", async () => {
    const v = emenda();
    const ids = Array.from({ length: 25 }, (_, i) => String(1000 + i));
    const rota = () => envelope(...ids.map(CodigoVotacao => ({ ...v, CodigoVotacao })));
    const recebidos = [];
    for (let pagina = 1; pagina <= 26; pagina++) {
      const r = await chamar(nome, { ...comissao, ...janela, pagina, limite: 25 }, rota);
      expect(urls).toHaveLength(pagina === 1 ? 1 : 0);
      expect(r.total).toBe(25);
      recebidos.push(...r.votacoes.map((item: any) => item.codigo));
      if (!r.temMais) break;
      expect(r.proximaPagina).toBe(pagina + 1);
    }
    expect(recebidos).toEqual(ids);
  });

  it.each(["04994", "4994x", -1, "9007199254740993", null])(
    "não converte o identificador %j em uma ligação", async codigo => {
      const v = emenda();
      v.CodigoReuniao = codigo;
      v.Votos.Voto = [{ ...v.Votos.Voto[0], CodigoParlamentar: codigo }];
      const r = await chamar(nome, senador, () => envelope(v));
      expect(r.votacoes[0]).toMatchObject({
        codigoReuniao: null, votoSenador: null, votos: [{ codigoSenador: null }],
      });
      expect(r.avisoVoto).toBeTruthy();
    },
  );

  it("preserva o dia e os avisos em cada fragmento, sem vazar para a página seguinte", async () => {
    const v = emenda();
    const descricao = '🧭"'.repeat(25_000) + "FIM";
    const grande = { ...v, DescricaoVotacao: descricao, TotalVotosSim: null, Votos: { Voto: [] } };
    const rota = () => envelope(v, grande, { ...v, CodigoVotacao: "35444" });
    const args = { ...senador, ...janela, limite: 1 };
    let json = "";
    let pagina = 2;
    for (; pagina <= 12; pagina++) {
      const r = await chamar(nome, { ...args, pagina }, rota);
      expect(r).toMatchObject({ primeiroRegistro: 2, total: 3, count: 0, proximaPagina: pagina + 1 });
      expect(r.provenance.data_vintage).toBe("2023-11-07");
      expect(r.avisoPlacar).toBeTruthy();
      expect(r.avisoVoto).toBeTruthy();
      expect(r.fragmento.inicio).toBe(json.length + 1);
      json += r.fragmento.texto;
      if (r.fragmento.fim === r.fragmento.total) break;
    }
    expect(JSON.parse(json)).toMatchObject({ descricao, votoSenador: null, totalSim: null });
    const ultima = await chamar(nome, { ...args, pagina: pagina + 1 }, rota);
    expect(ultima.votacoes[0]).toMatchObject({ codigo: "35444", votoSenador: "N" });
    expect(ultima.temMais).toBe(false);
    expect(ultima.avisoPlacar).toBeUndefined();
    expect(ultima.avisoVoto).toBeUndefined();
  });

  it("consulta o vetor inteiro para o voto individual, inclusive quando só cabe no último trecho", async () => {
    const v = emenda();
    const nominal = v.Votos.Voto[0];
    v.Votos.Voto = Array.from({ length: 900 }, (_, i) => ({ ...nominal, CodigoParlamentar: String(50000 + i) }));
    v.Votos.Voto.push(nominal);
    const r = await chamar(nome, senador, () => envelope(v));
    expect(r).toMatchObject({ total: 1, count: 1, temMais: true, trecho: { inicio: 1, total: 901 } });
    expect(r.votacoes[0].votos.some((x: any) => x.codigoSenador === 4994)).toBe(false);
    expect(r.votacoes[0].votoSenador).toBe("N");
  });

  it("rejeita data impossível ao aplicar a janela da reunião", async () => {
    const v = emenda();
    v.DataHoraInicioReuniao = "2023-11-31T09:57:00";
    const r = await chamar(nome, { ...materia, dataInicio: "20231101", dataFim: "20231231" }, () => envelope(v));
    expect(r.total).toBe(0);
    expect(r.provenance.data_vintage).toBe("2023-11-01/2023-12-31");
  });
});
