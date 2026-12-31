import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { _resetStore } from "../../src/cache/l0-memory.js";

afterEach(() => { vi.unstubAllGlobals(); _resetStore(); });

async function verificar(qtd: number | undefined, teste: (chamar: (args: Record<string, unknown>) => Promise<any>) => Promise<void>) {
  let detalhes = 0;
  const dados = Array.from({ length: 101 }, (_, i) => ({
    id: i + 1, sigla: i === 100 ? "CCT" : "CE", situacaoAudienciaId: i === 100 ? 3 : 2,
    qtdComentario: i === 100 ? qtd : 5,
  }));
  vi.stubGlobal("fetch", async (url: string) => {
    if (String(url).endsWith("/restcolecaomaisaudiencia")) return Response.json(dados);
    expect(String(url)).toMatch(/visualizacaoaudiencia\?id=101$/);
    detalhes++;
    return new Response('<input id="audienciaId" value="101"><div class="situacao-audiencia-AGENDADO"><div class="audiencia-titulo">Teste</div></div>');
  });
  const cli = await conectarComoCliente(createServer({} as never));
  try {
    await cli.listTools();
    await teste(async args => {
      const name = args.id ? "senado_ecidadania_obter_evento" : "senado_ecidadania_listar_eventos";
      const r = await cli.callTool({ name, arguments: args });
      expect(r.isError).not.toBe(true);
      return r.structuredContent;
    });
    expect(detalhes).toBeLessThanOrEqual(1);
  } finally { await cli.close(); }
}

it("P09 filtra o destaque 101 por comissão e situação antes de limitar", () =>
  verificar(37, async chamar => {
    const s = await chamar({ comissao: "CCT", status: "em andamento", limite: 1 });
    expect(s.eventos.map((e: { id: number }) => e.id)).toEqual([101]);
  }));

it("P09 ordena por comentários antes de limitar os destaques", () =>
  verificar(37, async chamar => {
    expect((await chamar({ ordenarPor: "comentarios", limite: 1 })).eventos[0].id).toBe(101);
  }));

it.each([37, 0, undefined])("P09 preserva a contagem %s do destaque 101 na lista e no detalhe", qtd =>
  verificar(qtd, async chamar => {
    for (let vez = 0; vez < 2; vez++)
      expect((await chamar({ id: 101 })).comentarios).toBe(qtd ?? null);
    const s = await chamar({ comissao: "CCT", limite: 1 });
    expect(s.eventos).toMatchObject([{ id: 101, comentarios: qtd ?? null }]);
  }));
