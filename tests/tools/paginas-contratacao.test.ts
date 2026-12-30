import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

describe.each(["full", "openai-app"] as const)("A07 · detalhe de contratação em %s", perfil => {
  const { chamar, urls } = fonteLocal(perfil, true);
  const consultar = (pagina: number, dados: unknown[], args = {}) =>
    chamar("contratacao_detalhe", { id: 1, secao: "pagamentos", pagina, ...args }, () => dados);

  it.each([1, 100, 300])("conserva cada cobrança e sua posição com limite %i", async limite => {
    const dados = Array.from({ length: 12 }, (_, i) => ({
      id: i % 3, valor_cobrado: i ? "0,00" : null, documentos_fiscais: [{ texto: "x".repeat(13500) + i }],
    }));
    const obtidos = [];
    for (let p = 1; p <= 13; p++) {
      const r = await consultar(p, dados, { limite });
      expect(r.primeiroRegistro).toBe(obtidos.length + 1);
      expect(r.total).toBe(12);
      expect(r.count).toBeLessThanOrEqual(limite);
      expect(urls).toHaveLength(p === 1 ? 1 : 0);
      obtidos.push(...r.itens);
      if (!r.temMais) {
        expect(r.proximaPagina).toBeNull();
        expect(await consultar(p + 1, dados, { limite })).toMatchObject({
          count: 0, total: 12, itens: [], temMais: false, existencia: "confirmada",
        });
        break;
      }
      expect(r.aviso).toContain("pagina=" + (p + 1));
      expect(r.proximaPagina).toBe(p + 1);
    }
    expect(obtidos).toEqual(dados);
  });

  it("permite recompor os documentos sem somar a cobrança em cada parte", async () => {
    const documentos_fiscais = Array.from({ length: 9 }, (_, i) => ({ i, nome: "a".repeat(19000) }));
    const dados = [{ id: 1, valor_cobrado: "3,00", documentos_fiscais }];
    const documentos = [];
    for (let p = 1; p <= 9; p++) {
      const r = await consultar(p, dados);
      expect(r.trecho).toMatchObject({ campo: "documentos_fiscais", inicio: documentos.length + 1, total: 9 });
      expect(r.itens[0].valor_cobrado).toBe("3,00");
      expect(r.aviso).toMatch(/uma vez/);
      documentos.push(...r.itens[0].documentos_fiscais);
      if (!r.temMais) break;
    }
    expect(documentos).toEqual(documentos_fiscais);
  });

  it("remonta um item excepcional, inclusive após uma página sem itens completos", async () => {
    const dados = [{ id: 2, nome: "🌎".repeat(40000) }, { id: 3 }];
    let texto = "";
    for (let p = 1; p <= 10; p++) {
      const r = await consultar(p, dados, { secao: "itens", tipo: "atas_registro_preco" });
      if (!r.temMais) {
        expect(r.itens).toEqual([dados[1]]);
        expect(r.primeiroRegistro).toBe(2);
        break;
      }
      expect(r.count).toBe(0);
      expect(r.fragmento.inicio).toBe(texto.length + 1);
      texto += r.fragmento.texto;
    }
    expect(JSON.parse(texto)).toEqual(dados[0]);
  });
});

describe("Documentos fiscais repetidos no próprio contrato", () => {
  const { chamar, urls } = fonteLocal("full", true);

  it.each([true, false])("mantém documentos e ordem, inclusive com códigos iguais (listas iguais %s)", async iguais => {
    const dados = Array.from({ length: 30 }, (_, id) => ({
      id, valor_cobrado: "1,00", documentos_fiscais: [{ id: 7, texto: "a".repeat(11000) + (iguais ? "" : id) }],
    }));
    for (const pagina of [1, 30, 15]) {
      const s = await chamar("contratacao_detalhe", { id: 2412, secao: "pagamentos", limite: 1, pagina }, () => dados);
      expect(s.itens).toEqual([dados[pagina - 1]]);
      if (iguais) expect(urls).toHaveLength(pagina === 1 ? 1 : 0);
    }
  });
});
