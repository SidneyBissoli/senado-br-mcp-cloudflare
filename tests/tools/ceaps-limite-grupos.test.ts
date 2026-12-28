import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

const linhas = [
  { cpfCnpj: "A", fornecedor: "Viagem", mes: 1, valorReembolsado: 20 },
  { cpfCnpj: "B", fornecedor: "Outra", mes: 2, valorReembolsado: 90 },
  { cpfCnpj: "A", fornecedor: "Viagens", mes: 2, valorReembolsado: 80 },
  { cpfCnpj: "A", fornecedor: "Viagens", mes: 2, valorReembolsado: -0.01 },
  { cpfCnpj: "C", fornecedor: "Demais", mes: 3, valorReembolsado: 5 },
];
const args = { ano: 2025, estatisticas: true, agruparPor: "fornecedor" };

for (const perfil of ["full", "openai-app"] as const) describe("CEAPS em " + perfil, () => {
  const { chamar, recusar } = fonteLocal(perfil);

  it("corta os grupos depois de somar, preservando estornos e o universo filtrado", async () => {
    const r = await chamar("ceaps", { ...args, limiteGrupos: 1, topN: 2 }, () => linhas);
    expect(r.parametrosSemEfeito.map((p: { parametro: string }) => p.parametro)).toEqual(["topN"]);
    expect(r.avisoParametros).toMatch(/topN.*agruparPor=fornecedor.*limiteGrupos=3/);
    expect(r).toMatchObject({ totalGrupos: 3, totalDespesas: 5, valorTotal: 194.99,
      grupos: [{ grupo: "Viagem", n: 3, soma: 99.99 }] });
    expect(r.aviso).toBeTruthy();
    expect(r.criterioFornecedor).toMatch(/antes do agrupamento/);
    const todos = await chamar("ceaps", { ...args, topN: 1 }, () => linhas);
    expect(todos.avisoParametros).toContain("limiteGrupos");
    expect(todos.grupos).toHaveLength(3);
    expect(todos.grupos[0]).toEqual(r.grupos[0]);
    expect(todos.aviso).toBeUndefined();
  });

  it("seleciona a grafia em cada lançamento antes de formar o grupo", async () => {
    const r = await chamar("ceaps", { ...args, fornecedor: "Viagens", limiteGrupos: 1 }, () => linhas);
    expect(r.avisoParametros).toBeUndefined();
    expect(r).toMatchObject({ totalGrupos: 1, totalDespesas: 2, valorTotal: 79.99,
      grupos: [{ grupo: "Viagens", n: 2, soma: 79.99 }] });
    expect(r.aviso).toBeUndefined();
  });

  it("limita também os grupos mensais sem modificar os extremos individuais", async () => {
    const mes = await chamar("ceaps", { ...args, agruparPor: "mes", limiteGrupos: 2 }, () => linhas);
    expect(mes).toMatchObject({ totalGrupos: 3, grupos: [{ grupo: "2", soma: 169.99 }, { grupo: "1", soma: 20 }] });
    expect(mes.aviso).toBeTruthy();
    const r = await chamar("ceaps", { ano: 2025, estatisticas: true, limiteGrupos: 1, topN: 2 }, () => linhas);
    expect(r.parametrosSemEfeito.map((p: { parametro: string }) => p.parametro)).toEqual(["limiteGrupos"]);
    expect(r.top).toHaveLength(2);
    expect(r.bottom).toHaveLength(2);
  });

  it.each([0, 1.5, 51])("recusa limiteGrupos=%s antes de consultar a fonte", async limiteGrupos => {
    await recusar("ceaps", { ...args, limiteGrupos }, /limiteGrupos/, () => linhas);
  });
});
