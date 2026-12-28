import { describe, expect, it } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { fonteLocal } from "../support/fonte-local.js";

describe("Mês de lançamento da previsão anual de receitas", () => {
  const { chamar } = fonteLocal("full");

  it("orienta a conferir o mês em vez de fixá-lo em janeiro", async () => {
    const cli = await conectarComoCliente(createServer({} as Parameters<typeof createServer>[0], undefined, { toolProfile: "full" }));
    try {
      const { tools } = await cli.listTools();
      const descricao = tools.find(t => t.name === "senado_execucao_orcamentaria")?.description;
      expect(descricao).toMatch(/previsão anual.*mês.*variar.*por-ano.*detalhe/i);
      expect(descricao).not.toMatch(/inteira no mês 1/);
    } finally {
      await cli.close();
    }
  });

  it.each([1, 4])("soma a previsão lançada no mês %i e preserva o mês no detalhe", async mes => {
    const fonte = () => ({ receitas: [1, 4].map(m => ({
      ano: 2025, mes: m, receita_anual_prevista: m === mes ? 300 : 0, receita_arrecadada: m,
    })) });
    const args = { tipo: "receitas", ano: 2025 };
    const anual = await chamar("execucao_orcamentaria", { ...args, modo: "por-ano" }, fonte);
    expect(anual.agregado).toEqual([{ chave: "2025", prevista: 300, arrecadada: 5, lancamentos: 2 }]);
    const detalhe = await chamar("execucao_orcamentaria", { ...args, modo: "detalhe" }, fonte);
    expect(detalhe.receitas).toContainEqual(expect.objectContaining({ mes, prevista: 300 }));
  });
});
