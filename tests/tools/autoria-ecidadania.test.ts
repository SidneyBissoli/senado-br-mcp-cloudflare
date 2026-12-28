import { expect, it } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

it.each(["full", "openai-app"] as const)("P20 distingue a autoria arquivada de uma confirmação atual em %s", async toolProfile => {
  const linhas = linhasDeExemplo();
  const [consulta] = linhas["vinculos/materias"];
  linhas["vinculos/materias"].push({ ...consulta, entidade: "ideias", itemId: 100, metodo: "link-publicado" });
  const db = bancoC3(linhas);
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never, undefined, { toolProfile }));
  try {
    await cli.listTools();
    async function obter(tipo: string, id: number) {
      const r = await cli.callTool({ name: "senado_ecidadania_obter_" + tipo, arguments: { id } });
      expect(r.isError).not.toBe(true);
      return r.structuredContent;
    }
    const lida = expect.objectContaining({
      situacao: "lida", conferidoEm: consulta.conferidoEm,
      autores: [expect.objectContaining({ papel: "iniciativa" }), expect.objectContaining({ papel: "texto" })],
    });
    const aviso = /autoria.*conferidoEm.*lista de processos.*data diferente.*fonte oficial/i;
    const detalhe = await obter("consulta", 5000);
    expect(detalhe).toHaveProperty("avisoVinculos", expect.stringMatching(aviso));
    expect(detalhe).toHaveProperty("materiasOficiais", [lida]);
    expect(await obter("consulta", 4000)).not.toHaveProperty("avisoVinculos");
    const ideia = await obter("ideia", 100);
    expect(ideia).toHaveProperty("avisoVinculos", expect.stringMatching(aviso));
    expect(ideia).toHaveProperty("materiasOficiais", [expect.objectContaining({ situacao: "pendente" }), lida]);
    db.exec("DELETE FROM c3_vinculos_materias WHERE casa = 'SF'");
    expect(await obter("ideia", 100)).not.toHaveProperty("avisoVinculos");
  } finally { await cli.close(); db.close(); }
});
