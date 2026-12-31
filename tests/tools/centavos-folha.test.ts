import { describe, expect, it } from "vitest";
import type { arredondarEstatisticas } from "../../src/utils/estatisticas.js";
import { consolidarPorSequencial, estatisticasRemuneracoes, normalizarRemuneracao } from "../../src/tools/servidores.js";

function calcular(valores: string[], modo = "consolidado") {
  const linhas = valores.map((remuneracao_liquida, sequencial) => ({
    sequencial, remuneracao_liquida, tipo_folha: "Normal",
  }));
  const resultado = estatisticasRemuneracoes(linhas, {
    campo: "liquida", consolidar: modo !== "linha", topN: 1,
    ...(modo === "grupo" ? { agruparPor: "tipoFolha" as const } : {}),
  });
  type Saida = ReturnType<typeof arredondarEstatisticas>;
  const dados = resultado as { grupos: { estatisticas: Saida }[] } | { estatisticas: Saida };
  return "grupos" in dados ? dados.grupos[0].estatisticas : dados.estatisticas;
}

describe("Centavos nas estatísticas da folha", () => {
  it.each(["consolidado", "linha", "grupo"])("mantém o valor e o rótulo no ponto médio do P90, modo %s", modo => {
    const e = calcular(["0,00", "1,00", "2,00", "3,00", "38.756,22", "38.759,21"], modo);
    expect(e.percentis?.find(p => p.percentil === 90)).toEqual({
      percentil: 90, valor: 38757.72, rotulo: "90º percentil — R$ 38.757,72",
    });
  });

  it.each([
    ["1,00", "1,01", 1.01],
    ["-1,01", "-1,00", -1],
    ["0,00", "0,00", 0],
  ] as const)("mantém a direção de Math.round na mediana de %s e %s", (a, b, esperado) => {
    const e = calcular([a, b]);
    expect(e.mediana).toBe(esperado);
    expect(e.media).toBe(esperado);
    expect(e.percentis?.find(p => p.percentil === 50)?.valor).toBe(esperado);
  });

  it("preserva os centavos vizinhos ao ponto médio sem arredondar antes da interpolação", () => {
    const e = calcular(["1,00", "1,01"]);
    expect(e.percentis?.map(p => p.valor)).toEqual([1, 1.01, 1.01, 1.01, 1.01, 1.01]);
  });

  it("evita o duplo arredondamento da média antes do meio centavo", () => {
    expect(calcular([...Array(101).fill("1,00"), ...Array(100).fill("1,01")]).media).toBe(1);
  });

  it("preserva frações de centavo no bruto e na consolidação", () => {
    const linha = normalizarRemuneracao({
      sequencial: 1, remuneracao_basica: "0,004", vantagens_pessoais: "0,004", remuneracao_liquida: "0,004",
    });
    expect(linha.bruto).toBe(0.008);
    expect(consolidarPorSequencial([linha, linha])).toMatchObject([{ bruto: 0.016, liquida: 0.008 }]);
  });

  it("preserva a ausência de distribuição", () => {
    const e = calcular([]);
    expect(e.n).toBe(0);
    expect(e).not.toHaveProperty("percentis");
  });
});
