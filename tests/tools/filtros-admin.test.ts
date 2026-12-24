import { describe, expect, it } from "vitest";
import { filtrarCeaps } from "../../src/tools/senadores-admin.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const ceaps = { ano: 2023, modo: "por-tipo" };
for (const perfil of ["full", "openai-app"] as const) {
  describe("filtro da CEAPS em " + perfil, () => {
    const { chamar, recusar } = fonteLocal(perfil);

    it.each([0, -1, 1.5])("recusa código %s antes de ler o ano", async (codSenador) => {
      await recusar("ceaps", { ...ceaps, codSenador }, /codSenador/i);
    });

    it("preserva a consulta anual e restringe pelo código positivo", async () => {
      const despesas = corpo("ceaps-2023-por-tipo");
      const todas = await chamar("ceaps", ceaps, () => despesas);
      expect(todas.total).toBe(8);
      const s = await chamar("ceaps", { ...ceaps, codSenador: 5672 }, () => despesas);
      expect(s.agregado.reduce((n: number, g: any) => n + g.despesas, 0)).toBe(262);
      expect(s.total).toBeLessThanOrEqual(todas.total);
    });
  });
}

it("uma comparação explícita com zero nunca inclui outros senadores", () => {
  expect(filtrarCeaps([{ codSenador: 1 }], { codSenador: 0 })).toEqual([]);
});

describe("filtros de empresas", () => {
  const { chamar, recusar } = fonteLocal("full");
  const ferramenta = "empresas_contratadas";

  it.each(["---", " . / ", "abc", "x1", ""])("recusa documento inválido %j mesmo com nome", async (cnpj) => {
    await recusar(ferramenta, { nome: "Vincora", cnpj }, /cnpj/i);
  });

  it("exige filtro útil antes da leitura", async () => {
    await recusar(ferramenta, {}, /nome.*cnpj/i);
    await recusar(ferramenta, { cnpj: "---" }, /cnpj/i);
    await recusar(ferramenta, { nome: "   " }, /nome/i);
  });

  it.each(["61.993", "61993160", "61.993.160/0001-73"])("mantém a busca parcial por %s", async (cnpj) => {
    const s = await chamar(ferramenta, { cnpj }, () => corpo("empresas_contratadas-cnpj-vincora"));
    expect(s.empresas.some((e: any) => e.nome.includes("VINCORA"))).toBe(true);
    expect(s.empresas.every((e: any) => e.cnpj.replace(/\D/g, "").includes(cnpj.replace(/\D/g, "")))).toBe(true);
  });

  it("combina nome e documento por interseção", async () => {
    const fonte = () => [{ nome: "Empresa", cpf_cnpj: "10" }, { nome: "Outra", cpf_cnpj: "20" }];
    expect((await chamar(ferramenta, { nome: "Empresa", cnpj: "20" }, fonte)).total).toBe(0);
  });
});

for (const perfil of ["full", "openai-app"] as const) {
  describe("documento exato de contratos em " + perfil, () => {
    const { chamar, recusar } = fonteLocal(perfil);
    it("recusa o filtro vazio ou só com pontuação antes de buscar contratos", async () => {
      for (const cnpj of ["---", ""]) await recusar("contratos", { cnpj }, /cnpj/i);
    });
    it("não transforma a igualdade em busca parcial", async () => {
      const rota = () => [{ id: 1, empresa: { cpf_cnpj: "10-20" } }, { id: 2, empresa: null }];
      expect((await chamar("contratos", { cnpj: "10" }, rota)).total).toBe(0);
      expect((await chamar("contratos", { cnpj: "1020" }, rota)).total).toBe(1);
    });
  });
}
