import { describe, expect, it } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

describe.each(["full", "openai-app"] as const)("Valores das contratações em %s", toolProfile => {
  const { chamar, urls } = fonteLocal(toolProfile);

  it("distingue garantia e cobrança de valor global e pagamento nas duas descrições", async () => {
    const cli = await conectarComoCliente(createServer({} as Env, undefined, { toolProfile }));
    try {
      const { tools } = await cli.listTools();
      for (const nome of ["senado_contratos", "senado_contratacao_detalhe"]) {
        const descricao = tools.find(t => t.name === nome)?.description;
        expect(descricao).toContain("valor_cobrado");
        expect(descricao).toMatch(/valor global/);
        expect(descricao).toMatch(/pagamento efetivo/);
        expect(descricao).toMatch(/garantias.{1,25}valor/);
      }
    } finally { await cli.close(); }
  });

  it.each([["garantias", "valor"], ["pagamentos", "valor_cobrado"]])(
    "preserva valor informado, zero, ausência e nulo em %s", async (secao, campo) => {
      const dados = [{ id: 1, [campo]: "1.234,56" }, { id: 2, [campo]: "0,00" }, { id: 3 }, { id: 4, [campo]: null }];
      const r = await chamar("contratacao_detalhe", { id: 7900, secao }, () => dados);
      expect(urls).toEqual([expect.stringMatching(new RegExp("/contratos/7900/" + secao + "$"))]);
      expect(r.itens).toStrictEqual(dados);
      expect(r.total).toBe(4);
      expect(r).not.toHaveProperty("valorPago");
      expect(r).not.toHaveProperty("valorGlobal");
    });

  it("conserva os valores e nulos da gravação de aditivos", async () => {
    const dados = corpo("contratacao_detalhe-7900-aditivos");
    const r = await chamar("contratacao_detalhe", { id: 7900, secao: "aditivos" }, () => dados);
    expect(r.itens).toEqual(dados);
    expect(dados.filter((d: { valor: string | null }) => d.valor != null)).toHaveLength(4);
  });
});
