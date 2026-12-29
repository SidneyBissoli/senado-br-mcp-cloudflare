import { describe, expect, it } from "vitest";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const despesa = {
  mes: 1, codSenador: 1234, nomeSenador: "Nome Exemplo", tipoDespesa: "Locomoção",
  fornecedor: "Viagens", cpfCnpj: "000.***.***-00", valorReembolsado: 15,
};
const exemplo = () => [
  despesa,
  { ...despesa, valorReembolsado: -1.25 },
  { ...despesa, mes: 2 },
  { ...despesa, codSenador: 4321 },
  { ...despesa, nomeSenador: "Outro" },
  { ...despesa, tipoDespesa: "Aluguel" },
  { ...despesa, fornecedor: "Passagens" },
];
const filtros = { ano: 2025, mes: 1, codSenador: 1234, nomeSenador: "exemplo", tipoDespesa: "LOCOMOCAO", fornecedor: "VIAG" };

for (const perfil of ["full", "openai-app"] as const) describe("Período da CEAPS em " + perfil, () => {
  const { chamar, urls } = fonteLocal(perfil, true);

  it("distingue o ano, janeiro e fevereiro no ranking sobre o mesmo arquivo", async () => {
    const fonte = corpo("ceaps-2023-por-tipo");
    const args = { ano: 2023, estatisticas: true, agruparPor: "fornecedor", limiteGrupos: 3 };
    for (const [mes, periodo, totalDespesas, valorTotal] of [
      [null, "2023", 18822, 29024400.29], [1, "2023-01", 1017, 1784864.16], [2, "2023-02", 1161, 1962232.26],
    ] as const) {
      const recorte = mes === null ? { ano: 2023 } : { ano: 2023, mes };
      const r = await chamar("ceaps", { ...args, ...recorte }, () => fonte);
      expect(r).toMatchObject({ ano: 2023, mes, periodoReferencia: periodo, modo: "estatisticas", totalDespesas, valorTotal });
      expect(r.filtrosAplicados).toEqual(recorte);
      expect(r.provenance.data_vintage).toBe(periodo);
      expect(r.grupos).toHaveLength(3);
      expect(r.criterioFornecedor).toMatch(/mascarado.*grafia/i);
    }
    expect(urls).toHaveLength(1);
  });

  it.each([
    { modo: "por-senador" }, { modo: "por-tipo" }, { modo: "por-mes" }, { modo: "por-fornecedor" },
    { modo: "detalhe", limite: 1, pagina: 2 },
    { estatisticas: true, topN: 1 },
    { estatisticas: true, agruparPor: "fornecedor", limiteGrupos: 1, topN: 2, pagina: 4, limite: 10, modo: "detalhe" },
  ])("informa somente os filtros efetivos em %j", async opcoes => {
    const r = await chamar("ceaps", { ...filtros, ...opcoes }, exemplo);
    expect(r).toMatchObject({
      ano: 2025, mes: 1, periodoReferencia: "2025-01", totalDespesas: 2, valorTotal: 13.75,
      provenance: { data_vintage: "2025-01" },
    });
    expect(r.filtrosAplicados).toEqual({
      ano: 2025, mes: 1, codSenador: 1234, nomeSenador: true, tipoDespesa: true, fornecedor: true,
    });
    if (r.modo === "detalhe") expect(r.despesas).toMatchObject([{ mes: 1, valor: -1.25 }]);
    if (r.agrupadoPorRotulo === "fornecedor") {
      expect(r.grupos).toMatchObject([{ n: 2, soma: 13.75 }]);
      expect(r.parametrosSemEfeito.map((p: { parametro: string }) => p.parametro).sort())
        .toEqual(["limite", "modo", "pagina", "topN"]);
    }
  });

  it("distingue critério vazio de recorte sem resultados e não ecoa texto livre", async () => {
    const r = await chamar("ceaps", { ano: 2025, nomeSenador: "", tipoDespesa: "", fornecedor: "" }, exemplo);
    expect(r.filtrosAplicados).toEqual({ ano: 2025 });
    expect(r).toMatchObject({ mes: null, periodoReferencia: "2025", totalDespesas: exemplo().length });
    const segredo = "texto-privado-de-busca";
    const vazio = await chamar("ceaps", { ano: 2025, mes: 12, fornecedor: segredo, modo: "detalhe" }, exemplo);
    expect(vazio).toMatchObject({ mes: 12, periodoReferencia: "2025-12", totalDespesas: 0, valorTotal: 0, despesas: [] });
    expect(vazio.filtrosAplicados).toEqual({ ano: 2025, mes: 12, fornecedor: true });
    expect(JSON.stringify(vazio)).not.toContain(segredo);
  });
});
