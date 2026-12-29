import { describe, expect, it } from "vitest";
import { estatisticasCeaps } from "../../src/tools/senadores-admin.js";
import { estatisticasExecucao } from "../../src/tools/orcamento-senado.js";
import { estatisticasHorasExtras } from "../../src/tools/servidores.js";
import { estatisticasSuprimento } from "../../src/tools/supridos.js";

const base = [0, 1, 2, 3, 38756.22, 38759.21];
const opcoes = { topN: 2 };
const suprimento = (valores: number[], agruparPor?: string) =>
  estatisticasSuprimento(valores.map(valor => ({ valor, fornecedor: "A" })), {
    tipo: "transacoes", agruparPor, ...opcoes,
  });

describe("Arredondamento monetário", () => {
  const casos = [
    ["CEAPS", () => estatisticasCeaps(base.map(valorReembolsado => ({ valorReembolsado })), opcoes)],
    ["execução", () => estatisticasExecucao(base.map(pago => ({ pago })), { tipo: "despesas", ...opcoes })],
    ["suprimento", () => suprimento(base)],
    ["horas extras", () => estatisticasHorasExtras(base.map(valorTotal => ({
      nome: "Teste", pagamento: "01/2025", competencia: "01/2025", valorTotal,
    })), opcoes)],
  ] as const;

  it.each(casos)("conserva o meio centavo no P90 de %s", (_, calcular) => {
    expect(calcular()).toMatchObject({ distribuicao: { percentis: expect.arrayContaining([
      { percentil: 90, valor: 38757.72, rotulo: "90º percentil — R$ 38.757,72" },
    ]) } });
  });

  it("preserva a mediana dos estornos e o desvio populacional por grupo", () => {
    expect(suprimento([-22.40, -22.39], "fornecedor")).toMatchObject({
      grupos: [{ grupo: "A", media: -22.39, mediana: -22.39, desvioPadrao: 0.01 }],
    });
  });

  it("não aproxima valores fracionários para centavos antes do cálculo", () => {
    expect(suprimento([0.004, 0.0051])).toMatchObject({ distribuicao: { media: 0, mediana: 0 } });
  });

  it("não interpreta um percentil empatado como frequência acumulada", () => {
    expect(suprimento(Array(8).fill(2521.02))).toMatchObject({ distribuicao: { percentis: expect.arrayContaining([
      { percentil: 75, valor: 2521.02, rotulo: "75º percentil — R$ 2.521,02" },
      { percentil: 90, valor: 2521.02, rotulo: "90º percentil — R$ 2.521,02" },
    ]) } });
  });
});
