import { expect, it } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";

for (const toolProfile of ["full", "openai-app"] as const) {
  it(toolProfile + " documenta a referência à íntegra no catálogo de resultados do plenário", async () => {
    const cliente = await conectarComoCliente(createServer({} as never, undefined, { toolProfile }));
    try {
      const { tools } = await cliente.listTools();
      const resultado = tools.find(t => t.name === "senado_resultado_plenario");
      expect(resultado?.inputSchema.properties?.integra).toMatchObject({
        properties: {
          codigoSessao: { description: expect.stringMatching(/código da sessão/i) },
          item: { description: expect.stringMatching(/posição.*\b1\b/i) },
          campo: { description: expect.stringMatching(/campo.*abreviado/i) },
        },
      });
    } finally {
      await cliente.close();
    }
  });
}
