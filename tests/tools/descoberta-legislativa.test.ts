import { describe, expect, it } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { fonteLocal } from "../support/fonte-local.js";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";
import { dicaBuscaVazia } from "../../src/tools/materias.js";

describe.each(["full", "openai-app"] as const)("orientação legislativa no perfil %s", perfil => {
  const { chamar } = fonteLocal(perfil);

  it("só oferece o código para detalhe se houver uma única matéria identificável", async () => {
    const item = { codigoMateria: "158930", id: 8503515, identificacao: "PEC 45/2019" };
    for (const [i, itens] of [[item], [item, item], [{ ...item, codigoMateria: null }]].entries()) {
      const r = await chamar("buscar_materias", { sigla: "PEC", numero: 45 + i, ano: 2019, limite: 1 }, () => itens);
      expect(r.argumentosDetalhe).toEqual(i ? undefined : { codigoMateria: 158930 });
    }
  });

  it("sugere consultas separadas sem alterar o período de deliberação", async () => {
    const r = await chamar("buscar_materias", {
      palavraChave: "direitos dos animais", dataInicioDeliberacao: "20260101", dataFimDeliberacao: "20261221",
    }, () => []);
    expect(r.dica).toMatch(/animais.*animal.*fauna/);
    expect(r.dica).toMatch(/dataInicioDeliberacao.*dataFimDeliberacao.*código da matéria/);
  });
});

it("contextualiza os termos para outro tema", () => {
  expect(dicaBuscaVazia("energia solar")).toContain('"energia", "solar"');
  expect(dicaBuscaVazia("energia solar")).not.toContain("fauna");
});

it("mostra exemplos de consulta e corrige argumentos conflitantes", async () => {
  const c = await conectarComoCliente(createServer({} as Env, undefined, { toolProfile: "full" }));
  try {
    const { tools } = await c.listTools();
    const descricao = (nome: string) => tools.find(t => t.name === "senado_" + nome)?.description;
    expect(descricao("obter_processo")).toContain('{"idProcesso":8503515}');
    expect(descricao("vetos")).toContain('{"ano":2019}');
    const r = await c.callTool({ name: "senado_vetos", arguments: { ano: 2019, status: "encerrados" } });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toMatchObject({ hint: expect.stringContaining('{"ano":2019,"apuracao":true}') });
  } finally { await c.close(); }
});

describe("Código da norma para o detalhe", () => {
  const { chamar } = fonteLocal("full");
  it("distingue resultado único, sem código e página única de lista maior", async () => {
    const item = { id: "33382036" };
    for (const [i, documento] of [[item], [item, item], [{ id: "0" }]].entries()) {
      const r = await chamar("buscar_legislacao", { tipo: "LEI", numero: 14133 + i, ano: 2021, limite: 1 },
        () => ({ ListaDocumento: { documentos: { documento } } }));
      expect(r.argumentosDetalhe).toEqual(i ? undefined : { codigo: 33382036 });
    }
  });
});
