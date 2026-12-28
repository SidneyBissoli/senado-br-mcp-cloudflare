import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { lerGravacao } from "../support/gravacao.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); _resetStore(); });

for (const toolProfile of ["full", "openai-app"] as const) {
  it.each([null, 0])("a fonte dos apoios no detalhe depende do valor da cópia (%s), " + toolProfile, async apoios => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-25") });
    const [pagina] = lerGravacao("tests/fixtures/tools/ecidadania_obter_ideia-80429")!.interacoes;
    const linhas = linhasDeExemplo();
    const item = linhas["ideias/ideias"][1];
    Object.assign(item, { id: 80429, url: pagina.url, apoios, status: "convertida" });
    const db = bancoC3(linhas);
    vi.stubGlobal("fetch", async () => new Response(pagina.texto));
    const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never, undefined, { toolProfile }));
    try {
      await cli.listTools();
      const r = await cli.callTool({ name: "senado_ecidadania_obter_ideia", arguments: { id: 80429 } });
      const { provenance, attribution, ...s } = r.structuredContent as any;
      expect(JSON.parse((r.content as any)[0].text)).toEqual(s);
      expect(s.apoios).toBe(apoios ?? 253804);
      const origens = provenance.field_sources.filter((x: { fields: string[] }) => x.fields.includes("apoios"));
      expect(origens).toHaveLength(1);
      expect(Date.parse(origens[0].retrieved_at)).toBe(Date.parse(apoios === null ? s.coletadoEmDetalhe : s.coletadoEmResumo));
      expect(s.avisoCamada3).toMatch(/desatualizada/);
    } finally { await cli.close(); db.close(); }
  });
}
