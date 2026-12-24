import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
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
    id: 100, titulo: "Ideia", apoios: 0, dataPublicacao: "2027-01-01", autorUf: "RJ",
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
  const ideias = [{ titulo: "Ideia", apoios: null, status: null, dataProposta: null, dataPublicacao: "2027-01-01" }];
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
