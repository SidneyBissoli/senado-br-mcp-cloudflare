import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { listarEventosInternal } from "../../src/scraper/ecidadania.js";
import { parseEventoListingPage } from "../../src/scraper/eventos-listagem.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";
import { lerGravacao } from "../support/gravacao.js";

afterEach(() => vi.unstubAllGlobals());
const gravados = lerGravacao("tests/fixtures/tools/ecidadania_listar_eventos-destaques")!.interacoes[0].json;
const eventos = ["CCTVACIN", "CDH / CCT", "CCT e CAE", "CCT", "CCT-ES", "CCJ | CCT", "CCT"].map((sigla, i) => ({
  id: 100 - i, sigla, titulo: "Evento", situacaoAudienciaId: i === 6 ? 5 : 4,
  dataPublicacao: "01/12/26 13:00", qtdComentario: i === 0 ? 100 : i === 1 ? 12 : 10,
}));

async function listar(args: Record<string, unknown>, origem = "gravacao") {
  const linhas = linhasDeExemplo();
  const [molde] = linhas["eventos/eventos"];
  linhas["eventos/eventos"] = eventos.map(e => ({
    ...molde, id: e.id, comissao: e.sigla, comentarios: e.qtdComentario,
    status: e.situacaoAudienciaId === 5 ? "cancelado" : "encerrado",
  }));
  vi.stubGlobal("fetch", async (url: string) => {
    if (String(url).includes("principalaudiencia")) return new Response("", { status: 403 });
    return Response.json(origem === "gravacao" ? gravados : eventos);
  });
  const c = await conectarComoCliente(createServer(origem === "d1" ? { ECIDADANIA_DB: d1De(bancoC3(linhas)) } as never : {} as never));
  try {
    await c.listTools();
    const r = await c.callTool({ name: "senado_ecidadania_listar_eventos", arguments: args });
    expect(r.isError).not.toBe(true);
    const s = r.structuredContent as Record<string, any>;
    return { total: s.total, ids: s.eventos.map((e: { id: number }) => e.id) };
  } finally { await c.close(); }
}

it.each([["CCT", 41390], [" cct ", 41390], ["CCTVACIN", 41830]])("sigla inteira %s na gravação", async (comissao, id) => {
  expect(await listar({ comissao })).toEqual({ total: null, ids: [id] });
});

it("o filtro do leitor REST usa a mesma regra e preserva siglas com hífen", async () => {
  vi.stubGlobal("fetch", async () => Response.json(eventos));
  expect((await listarEventosInternal({ comissao: "cct" })).map(e => e.id)).toEqual([99, 98, 97, 95, 94]);
  expect((await listarEventosInternal({ comissao: "cct-es" })).map(e => e.id)).toEqual([96]);
});

it("a listagem HTML mantém as duas siglas", () => {
  const [e] = parseEventoListingPage('<article class="resumo-audiencia resumo-audiencia-AGENDADO"><a href="visualizacaoaudiencia?id=123">X</a><em class="sigla"> | CCT | CE</em></article>');
  expect(e.comissao).toBe("CCT | CE");
});

for (const fonte of ["d1", "rest"]) {
  it.each([["comentarios", "desc", [99, 95, 97, 98]], ["comentarios", "asc", [95, 97, 98, 99]], ["data", "asc", [95, 97, 98, 99]]] as const)(
    fonte + " filtra antes de ordenar %s %s e paginar", async (ordenarPor, ordem, ids) => {
      const args = { comissao: "cct", status: "encerrado", ordenarPor, ordem, limite: 2 };
      const paginas = await Promise.all([1, 2, 3].map(pagina => listar({ ...args, pagina }, fonte)));
      expect(paginas.flatMap(p => p.ids)).toEqual(ids);
      for (const p of paginas) expect(p.total).toBe(fonte === "d1" ? 4 : null);
    });
}
