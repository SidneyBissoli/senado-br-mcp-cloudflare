import { afterEach, expect, it, vi } from "vitest";
import { cachedFetchWithMeta } from "../../src/cache/manager.js";
import { CACHE_ON_DEMAND } from "../../src/types.js";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { transporteSenado } from "../../src/throttle/transporte.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { lerGravacao } from "../support/gravacao.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

afterEach(() => { vi.unstubAllGlobals(); _resetStore(); });

const gravado = (nome: string) => lerGravacao("tests/fixtures/tools/ecidadania_obter_" + nome)!.interacoes;
function pelaFila<T>(fetch: () => Promise<Response>, fn: () => T) {
  return transporteSenado.run({ fila: { fetch }, signal: new AbortController().signal }, fn);
}

for (const toolProfile of ["full", "openai-app"] as const) {
  for (const [tipo, id] of [["ideia", 80429], ["consulta", 176328], ["evento", 29280]] as const) {
    if (tipo === "evento" && toolProfile !== "full") continue;
    it.each([false, true])("L1=%s, " + tipo + " em " + toolProfile + " respeita a via após leitura direta", async l1 => {
      const respostas = gravado(tipo + "-" + id);
      const direta = vi.fn(async (input: string | Request) => {
        const r = respostas.find(x => x.url === (typeof input === "string" ? input : input.url))!;
        return new Response(r.texto ?? JSON.stringify(r.json), { headers: { "content-type": r.contentType ?? "text/html" } });
      });
      vi.stubGlobal("fetch", direta);
      const cache = new Map<string, string>();
      if (l1) vi.stubGlobal("caches", { default: {
        put: async (req: Request, res: Response) => { cache.set(req.url, await res.text()); },
        match: async (req: Request) => cache.has(req.url) ? new Response(cache.get(req.url)) : undefined,
      } });
      const cli = await conectarComoCliente(createServer({} as never, undefined, { toolProfile }));
      try {
        await cli.listTools();
        const pedir = () => cli.callTool({ name: "senado_ecidadania_obter_" + tipo, arguments: { id } });
        const fila = vi.fn(async () => new Response("", { status: 403 }));
        expect((await pedir()).structuredContent).toMatchObject({ id });
        if (l1) { expect(cache.size).toBeGreaterThan(0); _resetStore(); }
        direta.mockClear();
        const r = await pelaFila(fila, pedir);
        expect(fila).toHaveBeenCalledTimes(1);
        expect(r.isError).toBe(true);
        expect(direta).not.toHaveBeenCalled();
        expect((await pedir()).structuredContent).toMatchObject({ id });
        expect(direta).toHaveBeenCalledTimes(tipo === "evento" ? 1 : 0);
      } finally { await cli.close(); }
    });
  }

  it("a cópia parcial de ideia continua disponível na recusa em " + toolProfile, async () => {
    const linhas = linhasDeExemplo();
    const item = linhas["ideias/ideias"][1];
    Object.assign(item, { id: 80429, url: gravado("ideia-80429")[0].url });
    const db = bancoC3(linhas);
    const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never, undefined, { toolProfile }));
    try {
      await cli.listTools();
      const pedir = () => cli.callTool({ name: "senado_ecidadania_obter_ideia", arguments: { id: 80429 } });
      vi.stubGlobal("fetch", async () => new Response(gravado("ideia-80429")[0].texto));
      expect((await pedir()).structuredContent).toMatchObject({ origemDetalhe: "ao-vivo" });
      const r = await pelaFila(async () => new Response("", { status: 403 }), pedir);
      expect(r.structuredContent).toMatchObject({ origemDetalhe: "corpus", avisoDetalhe: expect.stringMatching(/403/) });
    } finally { await cli.close(); db.close(); }
  });
}

it.each(["listar_eventos", "obter_evento"])("a fila não herda a situação lida diretamente por %s", async nome => {
  const linhas = linhasDeExemplo();
  linhas["eventos/eventos"][0].status = "agendado";
  const db = bancoC3(linhas);
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never));
  try {
    await cli.listTools();
    vi.stubGlobal("fetch", async (u: string) => new Response(String(u).includes("principalaudiencia")
      ? '<article class="resumo-audiencia resumo-audiencia-ENCERRADO"><section class="descricao"><a href="visualizacaoaudiencia?id=1">Outro</a></section></article>'
      : '<div class="situacao-audiencia-EM_ANDAMENTO"><div class="audiencia-titulo">Evento</div></div>'));
    const pedir = () => cli.callTool({ name: "senado_ecidadania_" + nome, arguments: nome === "listar_eventos" ? {} : { id: 900 } });
    const item = (s: any) => s.eventos?.find((x: {id: number}) => x.id === 900) ?? s;
    expect(item((await pedir()).structuredContent).status).toBe("em andamento");
    const fila = vi.fn(async () => new Response("", { status: 403 }));
    const r = await pelaFila(fila, pedir);
    expect(fila).toHaveBeenCalledTimes(1);
    expect(item(r.structuredContent).status).toBe("agendado");
    expect(item(r.structuredContent).statusLidoEm).toBeUndefined();
  } finally { await cli.close(); db.close(); }
});

it("a atualização de um evento em aberto ignora a situação presumida no cache anterior", async () => {
  const linhas = linhasDeExemplo();
  linhas["eventos/eventos"][0].status = "agendado";
  const db = bancoC3(linhas);
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never));
  try {
    await cli.listTools();
    // Na versão anterior, a ausência da classe de situação produzia um agendamento.
    await cachedFetchWithMeta("ecidadania_evento", { id: 900, via: "direta" }, CACHE_ON_DEMAND,
      async () => ({ titulo: "Evento", status: "agendado" }));
    const direta = vi.fn(async () => new Response(
      '<div class="situacao-audiencia-EM_ANDAMENTO"><div class="audiencia-titulo">Evento</div></div>'));
    vi.stubGlobal("fetch", direta);
    const pedir = () => cli.callTool({ name: "senado_ecidadania_obter_evento", arguments: { id: 900 } });
    expect((await pedir()).structuredContent).toMatchObject({ id: 900, status: "em andamento" });
    expect((await pedir()).structuredContent).toMatchObject({ id: 900, status: "em andamento" });
    expect(direta).toHaveBeenCalledTimes(1);
  } finally { await cli.close(); db.close(); }
});
