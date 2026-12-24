import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { globalBucket } from "../../src/throttle/token-bucket.js";

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); _resetStore(); });

it.each([
  ["ceaps", { ano: 2023, modo: "detalhe" }, "despesas"],
  ["contratacoes_lista", { tipo: "notas_empenho" }, "registros"],
  ["contratos", {}, "contratos"],
  ["contratacao_detalhe", { id: 1, secao: "itens" }, "itens"],
  ["empresas_contratadas", { nome: "Teste" }, "empresas"],
  ["licitacoes", { numero: "1" }, "licitacoes"],
  ["terceirizados", {}, "terceirizados"],
] as const)("cache de %s distingue as origens administrativas", async (nome, args, campo) => {
  vi.spyOn(globalBucket, "tryConsume").mockReturnValue(true);
  const fontes: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const host = new URL(input instanceof Request ? input.url : String(input)).hostname;
    fontes.push(host);
    const id = host === "a.invalid" ? 1 : 2;
    return Response.json([{ id, nome: "Teste " + id, codSenador: id, valorReembolsado: id, contratos: [] }]);
  });
  for (const id of [1, 2, 1]) {
    const base = id === 1 ? "https://a.invalid" : "https://b.invalid";
    const c = await conectarComoCliente(createServer({ SENADO_ADM_BASE_URL: base } as never));
    try {
      await c.listTools();
      const r = await c.callTool({ name: "senado_" + nome, arguments: args });
      expect(r.isError).not.toBe(true);
      const s = r.structuredContent as any;
      const item = s[campo][0];
      expect(item.idEmpresa ?? item.id ?? item.codSenador ?? Number(item.nome.slice(-1))).toBe(id);
      expect(s.provenance.source_url).toContain(base);
    } finally { await c.close(); }
  }
  expect(fontes).toEqual(["a.invalid", "b.invalid"]);
});
