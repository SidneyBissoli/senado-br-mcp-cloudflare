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
