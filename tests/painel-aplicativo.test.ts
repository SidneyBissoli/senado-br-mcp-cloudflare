import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { OPENAI_APP_WIDGET_HTML } from "../src/openai-app-widget.js";

// Executa o script entregue pelo recurso. O DOM mínimo só registra o texto e os cartões.
function painel(toolOutput: unknown) {
  const textos: string[] = [];
  let cartoes = 0;
  function elemento(tag: string) {
    if (tag === "article") cartoes++;
    return {
      appendChild() {},
      replaceChildren() { textos.length = 0; cartoes = 0; },
      set textContent(s: string) { textos.push(s); },
    };
  }
  const programa = OPENAI_APP_WIDGET_HTML.split("<script>")[1].split("</script>")[0];
  runInNewContext(programa, {
    document: { getElementById: elemento, createElement: elemento, addEventListener() {} },
    window: { openai: { toolOutput }, addEventListener() {}, setInterval() {} },
  }, { timeout: 1000 });
  return { cartoes, texto: textos.join("\n") };
}

describe("L06 no cartão de matéria", () => {
  const materia = {
    sigla: "RQS", numero: 276, ano: 2023, identificacao: "RQS 276/2023",
    dataApresentacao: "2023-03-01", ementa: "Requerimento", autor: "Comissão",
    situacao: "Encerrada", tramitando: false, situacaoAutoria: "informada",
    dataDeliberacao: "2023-04-11", siglaTipoDeliberacao: "APROVADA_NO_PLENARIO",
    url: "https://example.org/doc", codigo: 123456, idProcesso: 8373703,
  };

  it("mantém as duas datas, a decisão e as chaves para consulta", () => {
    const { texto } = painel({ materias: [materia], count: 1 });
    expect(texto).toContain("Data de apresentação\n2023-03-01");
    expect(texto).toContain("Data de deliberação\n2023-04-11");
    expect(texto).toContain("Tipo de deliberação\nAPROVADA_NO_PLENARIO");
    for (const campo of ["123.456", "8.373.703", materia.url]) expect(texto).toContain(campo);
  });

  it("não usa a apresentação como data da deliberação ausente", () => {
    const { texto } = painel({ materias: [{ ...materia, dataDeliberacao: null }] });
    expect(texto).toMatch(/Data de deliberação\nN.o informado/);
    expect(texto).toContain("APROVADA_NO_PLENARIO");
  });

  it("não afirma uma decisão quando os dois campos estão vazios", () => {
    const { texto } = painel({ materias: [{ ...materia, dataDeliberacao: null, siglaTipoDeliberacao: null }] });
    expect(texto).not.toMatch(/deliberação/i);
    expect(texto).toContain("2023-03-01");
  });
});

it("T02 mostra as comissões, o tamanho da página e a continuação", () => {
  const comissoes = Array.from({ length: 34 }, (_, i) => ({ sigla: "Sigla " + i }));
  const p = painel({ porCasaETipo: [{}, {}, {}], comissoes, count: 34, proximaPagina: 2 });
  expect(p.cartoes).toBe(10);
  expect(p.texto).toContain("Sigla 9");
  expect(p.texto).toContain("10 cartões · 34 registros recebidos");
  expect(p.texto).toContain("pagina=2");
});

it("T02 preserva o aviso e a ressalva de amostra mesmo quando há outro aviso", () => {
  const p = painel({ aviso: "Confira o período.", meta: { amostraParcial: true, possivelDesatualizacao: true } });
  expect(p.texto).toContain("Confira o período.");
  expect(p.texto).toMatch(/amostra parcial/i);
  expect(p.texto).toContain("desatualizados");
  expect(painel({ meta: 20000 }).texto).toContain("Meta de apoios — 20.000");
});

it("P19 mostra a data usada na ordenação e identifica o prazo no mesmo cartão", () => {
  const ideia = {
    id: 100, titulo: "Ideia", apoios: 0, prazoApoios: "2027-01-01", autorUf: "RJ",
    descricao: "Texto", plConvertido: null, status: "aberta", url: "https://exemplo.invalid",
    proposicoes: [], origemDetalhe: "arquivo", dataProposta: "2020-03-02",
  };
  const { texto } = painel({ ideias: [ideia], count: 1, ordenacao: { campo: "dataProposta", ordem: "asc" } });
  expect(texto).toContain("Data da proposta\n2020-03-02");
  expect(texto).toContain("Prazo para apoios\n2027-01-01");
  expect(texto).toContain("Ordem crescente por data da proposta");
  expect(texto).toContain("Apoios\n0");
  expect(texto).toContain("Status\naberta");
});

it("P13 no painel não confunde apoios ausentes com zero nem estima a data ausente", () => {
  const ideias = [{ titulo: "Ideia", apoios: null, status: null, dataProposta: null, prazoApoios: "2027-01-01" }];
  const { texto } = painel({ ideias, count: 1, ordenacao: { campo: "apoios", ordem: "desc" }, avisoDatas: "Confira o prazo." });
  expect(texto).toContain("Ordem decrescente por apoios");
  expect(texto).toContain("Data da proposta\nNão informado");
  expect(texto).toContain("Apoios\nNão informado");
  expect(texto.split("Confira o prazo.")).toHaveLength(2);
});

it("P19 usa o critério efetivo inclusive em página vazia e limita a legenda à lista de ideias", () => {
  const ordem = { ordenacao: { campo: "id", ordem: "desc" }, count: 0 };
  expect(painel({ ...ordem, ideias: [] }).texto).toContain("Ordem decrescente por ID");
  expect(painel({ ...ordem, consultas: [] }).texto).not.toContain("Ordem decrescente por ID");
});

it.each([{ itens: [] }, { itens: [{ identificacao: "PL 45/2021" }] }])("P19 mantém as datas no detalhe com a coleção %#", ({ itens }) => {
  const { texto } = painel({
    id: 100, titulo: "Ideia", apoios: 0, status: "aberta", dataPublicacao: "2027-01-01", prazoApoios: "2027-01-01",
    dataProposta: "2026-09-03", meta: 20000, proposicoes: itens,
    avisoSeries: ["Zero do corpus antes de 18/10/2026 pode ser ausência."],
  });
  expect(texto).toContain("Data da proposta\n2026-09-03");
  expect(texto).toContain("Prazo para apoios\n2027-01-01");
  expect(texto).not.toContain("Data Publicacao");
  expect(texto).toContain("Apoios\n0");
  expect(texto).toContain("18/10/2026");
  expect(texto).toContain("Meta de apoios — 20.000");
  if (itens.length) expect(texto).toContain("PL 45/2021");
});

it("P13 no detalhe mantém prazo e ausências com série e avisos", () => {
  const { texto } = painel({
    id: 200, titulo: "Ideia", dataProposta: null, apoios: null, prazoApoios: "2027-01-01", dataPublicacao: "2027-01-01",
    serieApoios: [{ apoios: 0 }], avisoDetalhe: "Sem leitura.", avisoSeries: ["Série parcial."],
  });
  expect(texto).toContain("Data da proposta\nNão informado");
  expect(texto).toContain("Apoios\nNão informado");
  expect(texto).toContain("Prazo para apoios\n2027-01-01");
  expect(texto).toContain("Sem leitura.");
  expect(texto).toContain("Série parcial.");
});

const consulta = {
  id: 5000, materia: "PL 10/2026", ementa: "Uma proposta", votosSim: 13, votosNao: 0,
  totalVotos: 13, percentualSim: 100, percentualNao: 0, status: "aberta",
  url: "https://exemplo.invalid/consulta", coletadoEmResumo: "2026-11-20T00:00:00Z",
};
it.each([true, false])("P06 preserva a consulta e o vínculo oficial com série=%s", comSerie => {
  const { texto } = painel({
    ...consulta, comentarios: null, autor: null, coletadoEmDetalhe: "2026-11-18T00:00:00Z",
    serieVotos: comSerie ? Array.from({ length: 11 }, (_, i) => ({ em: "instante-" + i, votosSim: i, votosNao: 0 })) : [],
    materiasOficiais: [{ casa: "SF", codigo: 5000, identificacao: "PL 10/2026 (SF)", situacao: "lida" }],
    avisoSeries: ["Série parcial."],
  });
  expect(texto).toContain("Total de votos\n13");
  expect(texto).toContain("Status\naberta");
  expect(texto).toContain("Votos NÃO\n0");
  expect(texto).toContain("PL 10/2026 (SF)");
  expect(texto).toContain("2026-11-20T00:00:00Z");
  expect(texto).toContain("2026-11-18T00:00:00Z");
  expect(texto).toContain("Série parcial.");
  if (comSerie) {
    expect(texto).toContain("instante-10");
    expect(texto).not.toContain("instante-0");
    expect(texto.indexOf("Total de votos")).toBeLessThan(texto.indexOf("instante-10"));
  }
});
it("P06 no painel da lista identifica a consulta, o denominador e a situação desconhecida", () => {
  const { texto } = painel({ consultas: [{ ...consulta, status: null, percentualNao: null }], count: 1, total: null });
  expect(texto).toContain("ID\n5000");
  expect(texto).toContain("Status\nNão informado");
  expect(texto).toContain("Total de votos\n13");
  expect(texto).toContain("Percentual NÃO\nNão informado");
  expect(texto).toContain("2026-11-20T00:00:00Z");
});
