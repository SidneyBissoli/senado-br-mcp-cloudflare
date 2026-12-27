import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

describe("A12 · linhas idênticas na relação de empenhos", () => {
  const { chamar, urls } = fonteLocal("full");
  const consultar = (linhas: unknown[], opcoes = {}) =>
    chamar("suprimento_fundos", { ano: 2026, tipo: "empenhos", ...opcoes }, () => linhas);
  const item = { numero: "1", codigoAtoConcessao: "A", rubrica: "R", descricao: "papel", valorExecutado: 8, valorConcedido: 20 };
  const igual = Object.fromEntries(Object.entries(item).reverse());
  const outro = { ...item, numero: "2", descricao: "tinta", valorExecutado: 4, valorConcedido: 15 };
  const lista = [item, outro, igual];

  it("conta a seleção completa mesmo na página sem a linha repetida", async () => {
    for (const pagina of [1, 2, 3, 4]) {
      const s = await consultar(lista, { pagina, limite: 1 });
      expect(s.registros).toEqual(lista.slice(pagina - 1, pagina));
      expect(s.total).toBe(3);
      expect(s.aviso).toContain("linhas idênticas");
      expect(s.aviso).toContain("3 linhas");
      expect(s.aviso).toContain("2 conteúdos distintos");
      expect(s.proximaPagina).toBe(pagina < 3 ? pagina + 1 : null);
      if (pagina < 3) expect(s.aviso).toContain("pagina=" + (pagina + 1));
      expect(urls).toEqual(["/adm-dadosabertos/api/v1/supridos/empenhos/2026"]);
    }
  });

  for (const [campo, soma, papel] of [[undefined, 20, 16], ["valorConcedido", 55, 40]] as const) {
    it.each([undefined, "rubrica", "descricao"])("mantém as ocorrências em " + (campo ?? "valorExecutado") + " por %s", async agruparPor => {
      const s = await consultar(lista, { estatisticas: true, agruparPor, campo });
      expect(s.aviso).toContain("linhas idênticas");
      expect(s.aviso).toContain("Cada linha com valor");
      expect(s.aviso).toContain("gasto");
      expect(s.campoAnalisado).toBe(campo ? "valor concedido por linha" : "valor executado por linha");
      if (agruparPor) {
        expect(s.grupos[0]).toMatchObject(agruparPor === "rubrica" ? { n: 3, soma } : { n: 2, soma: papel });
      } else {
        expect(s.distribuicao).toMatchObject({ n: 3, soma });
        expect(s.top.slice(0, 2).map((r: any) => r.numero)).toEqual(["1", "1"]);
      }
      expect(urls).toHaveLength(1);
    });
  }

  it.each([true, false])("respeita o filtro inclusive em seleção vazia (estatísticas %s)", async estatisticas => {
    for (const [filtro, total] of [["papel", 2], ["tinta", 1], ["ausente", 0]] as const) {
      const s = await consultar(lista, { filtro, estatisticas });
      expect(s.total).toBe(total);
      if (total === 2) expect(s.aviso).toContain("1 conteúdo distinto");
      else expect(s.aviso ?? "").not.toContain("idênticas");
    }
  });

  it("preserva os avisos de exclusão e de medida ou dimensão incompatível", async () => {
    const s = await consultar([...lista, { ...outro, valorExecutado: null }],
      { estatisticas: true, campo: "valor", agruparPor: "tipo" });
    expect(s.aviso).toContain("1 de 4 registros");
    expect(s.aviso).toContain("valor executado por linha");
    expect(s.aviso).not.toContain("(gasto)");
    expect(s.aviso).toContain("não foram agrupados");
    expect(s.aviso).toContain("linhas idênticas");
    expect(s.distribuicao.soma).toBe(20);
  });

  it("distingue atos, valores, campos adicionais e ordem dos elementos de uma lista", async () => {
    const linhas = [item, { ...item, codigoAtoConcessao: "B" }, { ...item, valorConcedido: 21 },
      { ...item, extra: null }, { ...item, extra: [1, 2] }, { ...item, extra: [2, 1] }];
    const s = await consultar(linhas, { estatisticas: true });
    expect(s.aviso).toBeUndefined();
    expect(s.distribuicao.soma).toBe(48);
  });

  it("compara objetos sem depender da ordem das chaves, mesmo sem valor", async () => {
    const base = { ...item, valorExecutado: null };
    const s = await consultar([{ ...base, extra: { a: 0, b: 1 } }, { ...base, extra: { b: 1, a: 0 } }], { estatisticas: true });
    expect(s.aviso).toContain("linhas idênticas");
    expect(s.aviso).toContain("2 de 2 registros");
    expect(s.distribuicao.n).toBe(0);
  });

  it("não atribui repetições de empenhos a outras relações", async () => {
    const s = await consultar(lista, { tipo: "transacoes" });
    expect(s.aviso).toBeUndefined();
  });
});
