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
