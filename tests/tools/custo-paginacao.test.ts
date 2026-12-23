import { expect, it } from "vitest";
import { paginarPorTamanho, paginarComProjecao } from "../../src/utils/paginar-tamanho.js";

it("mede cada elemento no máximo duas vezes para obter a primeira página", () => {
  let medidas = 0;
  const itens = Array.from({ length: 4000 }, (_, i) => ({
    toJSON() { medidas++; return { i, texto: "a".repeat(500) }; },
  }));
  const pagina = paginarPorTamanho([{ itens }], 1, 1, "ofícios", "itens");
  expect(pagina.temMais).toBe(true);
  expect(medidas).toBeLessThanOrEqual(itens.length * 2);
});

it("respeita o orçamento exato com objetos aninhados, controles e texto Unicode", () => {
  const itens = [{ x: [1, "🚲\n", { y: 2 }] }, { a: null }, { b: "fim" }];
  const tamanho = (n: number) => JSON.stringify({ itens: [{ itens: itens.slice(0, n) }] }, null, 2).length;
  const pagina = (teto: number) => paginarPorTamanho([{ itens }], 1, 1, "ofícios", "itens", teto);
  expect(pagina(tamanho(2)).trecho?.fim).toBe(2);
  expect(pagina(tamanho(2) - 1).trecho?.fim).toBe(1);
  expect(pagina(tamanho(1) - 1).fragmento?.inicio).toBe(1);
});

it("projeta apenas a página necessária e sinaliza continuação sem adiantar o próximo registro", () => {
  let lidos = 0;
  const fonte = Array.from({ length: 1000 }, (_, i) => i);
  const ler = (pagina: number) => paginarComProjecao(fonte, i => { lidos++; return { i }; }, 2, pagina, "pagamentos");
  expect(ler(1)).toMatchObject({ itens: [{ i: 0 }, { i: 1 }], proximaPagina: 2 });
  expect(lidos).toBe(2);
  expect(ler(500).temMais).toBe(false);
  expect(ler(501)).toMatchObject({ count: 0, temMais: false });
});
