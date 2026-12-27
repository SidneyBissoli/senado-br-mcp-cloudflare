import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

describe("A05 e A12 · totais dos atos e linhas da fonte", () => {
  const { chamar, urls } = fonteLocal("full");
  const consultar = (linhas: unknown[], opcoes = {}) => chamar("suprimento_fundos", {
    ano: 2018, tipo: "atos-concessao", estatisticas: true, agruparPor: "regimeEspecial",
    campo: "valorTotalMovimentacoes", ...opcoes,
  }, () => linhas);

  it.each([
    ["valorTotalMovimentacoes", "movimentacoes", "valor"],
    ["valorTotalTransacoes", "transacoes", "valor"],
    ["valorTotalEmpenhos", "empenhos", "valorConcedido"],
  ])("preserva o total informado em %s, mesmo com diferenças que se anulam", async (campo, vetor, coluna) => {
    const linhas = [9.99, 10.01].map(valor => ({ [campo]: 10, [vetor]: [{ [coluna]: valor }] }));
    const s = await consultar(linhas, { campo });
    expect(s.campoAnalisado).toMatch(/informado nos atos/);
    expect(s.aviso).toContain("Atos com diferença entre o total informado e a soma das linhas: 2");
    expect(s.grupos[0]).toMatchObject({ soma: 20, n: 2 });
    expect(urls).toHaveLength(1);
  });

  it("não elimina repetições por ID, nem troca movimentação por empenho executado", async () => {
    const m = { id: 3, valor: 489 };
    const s = await consultar([{ valorTotalMovimentacoes: 489, movimentacoes: [m, m], empenhos: [{ valorExecutado: 489 }] }]);
    expect(s.aviso).toContain("soma das linhas: 1");
    expect(s.grupos[0].soma).toBe(489);
  });

  it("confere o campo padrão por ato filtrado sem trocar ausência por zero", async () => {
    const s = await consultar([
      { codigoAtoConcessao: "incluir", valorTotalTransacoes: 10, transacoes: [{ valor: "9" }, { valor: null }] },
      { codigoAtoConcessao: "outro", valorTotalTransacoes: 30, transacoes: [{ valor: 2 }] },
    ], { filtro: "incluir", campo: undefined, agruparPor: undefined });
    expect(s.aviso).toContain("Sem detalhe suficiente para conferir: 1");
    expect(s.aviso).not.toContain("soma das linhas:");
    expect(s.distribuicao.soma).toBe(10);
    expect(urls).toHaveLength(1);
  });

  it.each([null, [], {}, [null], [{ valor: "12x" }], [{ valor: "0.001" }]])("não presume uma soma com detalhe insuficiente (%j)", async detalhe => {
    const s = await consultar([{ valorTotalMovimentacoes: 0, movimentacoes: detalhe }]);
    expect(s.aviso).toContain("Sem detalhe suficiente para conferir: 1");
    expect(s.aviso).not.toContain("soma das linhas:");
    expect(s.grupos[0].soma).toBe(0);
  });

  it("aceita centavos em números e texto, inclusive estorno, sem comparar outro campo", async () => {
    const s = await consultar([{ valorTotalMovimentacoes: "0.30", movimentacoes: [{ valor: 0.1 }, { valor: "0.25" }, { valor: -0.05 }],
      valorTotalTransacoes: 2, transacoes: [{ valor: 10 }] }]);
    expect(s.aviso).not.toMatch(/soma das linhas:|detalhe suficiente/);
    expect(s.grupos[0].soma).toBe(0.3);
  });

  it("preserva a ausência de elemento e o total do ato sem rateio", async () => {
    const s = await consultar([{ valorTotalElementosDespesa: 50, elementoDespesa: [] }],
      { campo: "valorTotalElementosDespesa", agruparPor: "elementoDespesa" });
    expect(s.aviso).toContain("sem rateio");
    expect(s.campoAnalisado).toContain("informado nos atos");
    expect(s.grupos[0].soma).toBe(50);
  });

  it.each([true, false])("preserva repetição, continuação e alerta de subtipo na lista (estatísticas %s)", async estatisticas => {
    const m = { id: 103, codigoAtoConcessao: "A", valor: 512, subTipos: [{ valor: 512 }, { valor: 723 }] };
    for (const pagina of [1, 2]) {
      const s = await consultar([m, m], { tipo: "movimentacoes", estatisticas, limite: 1, pagina });
      expect(s.registros).toEqual([m]);
      expect(s.aviso).toMatch(/ID repetido/);
      expect(s.aviso).toMatch(/subtipos/);
      if (estatisticas) expect(s.aviso).toMatch(/estatísticas indisponíveis/);
      if (pagina === 1) expect(s.aviso).toContain("pagina=2");
    }
  });
  it("delimita a cobertura das transações mesmo se as linhas do ato conferem", async () => {
    const s = await consultar([{ valorTotalTransacoes: 20, transacoes: [{ valor: 20 }] }], { campo: undefined });
    expect(s.aviso).toContain("relação anual de transações");
    expect(s.aviso).not.toContain("soma das linhas:");
    expect(urls).toHaveLength(1);
  });

  it("não acusa repetição fora do filtro nem presume valor de subtipo incompleto", async () => {
    const m = { id: 103, codigoAtoConcessao: "primeiro", valor: 20, subTipos: [{ valor: 1 }, null] };
    const s = await consultar([m, { ...m, codigoAtoConcessao: "segundo" }],
      { tipo: "movimentacoes", filtro: "primeiro", estatisticas: false });
    expect(s.aviso).toBeUndefined();
    expect(s.registros).toEqual([m]);
  });

  it("mantém avisos do cadastro e de valor excluído com divergência na seleção", async () => {
    const s = await consultar([
      { codigo_suprido: 1, valorTotalMovimentacoes: "10", movimentacoes: [{ valor: 9 }] },
      { codigo_suprido: 2, valorTotalMovimentacoes: null, movimentacoes: [] },
    ], { agruparPor: "suprido" });
    expect(s.aviso).toContain("soma das linhas: 1");
    expect(s.aviso).toContain("1 de 2 registros sem valor informado");
    expect(s.aviso).toContain("sem nome");
    expect(s.aviso).not.toContain("detalhe suficiente");
    expect(s.grupos[0].soma).toBe(10);
  });
});
