import { it, expect, vi, afterEach } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

const t = Date.parse("2026-12-25T12:00:00Z");
const em = (seg: number) => new Date(t + seg * 1000).toISOString();
const cartao = (id: number, classe: string) =>
  `<article class="resumo-audiencia resumo-audiencia-${classe}"><div class="descricao"><a href="visualizacaoaudiencia?id=${id}">Evento</a></div><span class="data">25/12/26 | 10:00</span><em class="sigla"> | CCT</em></article>`;
const detalhe = (id: number) => `<input id="audienciaId" value="${id}"><div class="situacao-audiencia-AGENDADO"><div class="audiencia-titulo">Evento</div></div>`;
afterEach(() => { _resetStore(); vi.unstubAllGlobals(); vi.useRealTimers(); });

type Pedir = (seg: number, id?: number) => Promise<any>;
async function caso(db: ReturnType<typeof bancoC3>, ler: (url: URL) => Response, conferir: (pedir: Pedir) => Promise<void>) {
  vi.useFakeTimers({ now: t, toFake: ["Date"] });
  vi.stubGlobal("fetch", async (u: string) => ler(new URL(u)));
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never));
  try {
    await cli.listTools();
    await conferir(async (seg, id) => {
      vi.setSystemTime(t + seg * 1000);
      const r = await cli.callTool({ name: "senado_ecidadania_" + (id ? "obter_evento" : "listar_eventos"),
        arguments: id ? { id } : {} });
      expect(r.isError).not.toBe(true);
      return r.structuredContent;
    });
  } finally { await cli.close(); db.close(); }
}

it("a segunda página recuperada tem hora própria e a reabertura não renova o arquivo", async () => {
  const linhas = linhasDeExemplo();
  const antigo = linhas["eventos/eventos"][0];
  const acessos: string[] = [];
  await caso(bancoC3(linhas), u => {
    acessos.push(u.search);
    if (u.search === "?p=1") return new Response(cartao(901, "AGENDADO") + '<a href="principalaudiencia?p=2">2</a>');
    return Date.now() === t ? new Response("", { status: 403 }) : new Response(cartao(900, "EM_ANDAMENTO"));
  }, async pedir => {
    const a = await pedir(0);
    expect(a.atualizacao.falhaPagina).toBe(2);
    const b = await pedir(7);
    expect(b.eventos.find((e: any) => e.id === 900)).toMatchObject({
      status: "em andamento", statusLidoEm: em(7), coletadoEmComentarios: antigo.coletadoEmComentarios,
    });
    expect(b.eventos.find((e: any) => e.id === 901)).toMatchObject({ statusLidoEm: em(0), coletadoEmResumo: em(0) });
    const c = await pedir(12, 900);
    expect(c).toMatchObject({ situacaoNaoConfirmada: true, coletadoEmDetalhe: antigo.coletadoEmDetalhe });
    expect(c.statusLidoEm).toBeUndefined();
    expect(acessos).toEqual(["?p=1", "?p=2", "?p=2"]);
  });
});

it.each([404, 410])("a remoção %i data só a situação em cada leitura e preserva o arquivo", async codigo => {
  const linhas = linhasDeExemplo();
  const antigo = linhas["eventos/eventos"][0];
  antigo.status = "agendado";
  await caso(bancoC3(linhas), u => u.searchParams.has("p") ? new Response(cartao(901, "AGENDADO")) :
    new Response("", { status: codigo }), async pedir => {
    const a = (await pedir(0)).eventos.find((e: any) => e.id === 900);
    const b = await pedir(8, 900);
    expect(a).toMatchObject({ status: "removido", statusLidoEm: em(0) });
    expect(b).toMatchObject({ status: "removido", statusLidoEm: em(8), coletadoEmResumo: antigo.coletadoEmResumo,
      coletadoEmDetalhe: antigo.coletadoEmDetalhe, coletadoEmComentarios: antigo.coletadoEmComentarios });
    const removido = b.provenance.field_sources.find((f: any) => f.fields.includes("status"));
    expect(removido.fields).toEqual(["status"]);
    expect(Date.parse(removido.retrieved_at)).toBe(t + 8000);
  });
});

it.each([0, 37])("na falta da camada 3 usa a coleta da linha de comentários (%i), mesmo com outra execução mais nova", async comentarios => {
  const db = bancoC3({}, [900, 901].map(id => ({
    entidade: "eventos", id, scrapedAt: em(id === 900 ? -70 : -20),
    payload: { id, titulo: "Evento", comentarios, comissao: "CCT", status: "encerrado", url: "https://www12.senado.leg.br/ecidadania/visualizacaoaudiencia?id=" + id },
  })));
  db.exec("CREATE TABLE ecidadania_scrape_runs (id INTEGER, entidade TEXT, run_at TEXT, status TEXT)");
  db.prepare("INSERT INTO ecidadania_scrape_runs VALUES (1, 'eventos', ?, 'ok')").run(em(-10));
  await caso(db, u => u.searchParams.has("p") ? new Response(cartao(900, "AGENDADO")) : new Response(detalhe(900)), async pedir => {
    const a = await pedir(0, 900);
    expect(a).toMatchObject({ comentarios, origemComentarios: "corpus", coletadoEmComentarios: em(-70),
      coletadoEmDetalhe: em(0), statusLidoEm: em(0) });
    expect(Date.parse(a.provenance.retrieved_at)).toBe(t - 70000);
    const b = (await pedir(7)).eventos.find((e: any) => e.id === 900);
    expect(b).toMatchObject({ comentarios, origemResumo: "corpus", coletadoEmResumo: em(-70),
      statusLidoEm: em(7), coletadoEmComentarios: em(-70) });
  });
});

it("a comissão retificada pela listagem tem data distinta do resumo antigo", async () => {
  const linhas = linhasDeExemplo();
  const antigo = linhas["eventos/eventos"][0];
  antigo.comissao = "CE";
  await caso(bancoC3(linhas), () => new Response(cartao(900, "AGENDADO")), async pedir => {
    const [item] = (await pedir(14)).eventos;
    expect(item).toMatchObject({ comissao: "CCT", comissaoLidaEm: em(14), coletadoEmResumo: antigo.coletadoEmResumo });
  });
});

it("a amostra REST data a leitura sem inventar coleta para a contagem ausente", async () => {
  await caso(bancoC3({}), () => Response.json([{ id: 901, sigla: "CE", situacaoAudienciaId: 3, qtdComentario: 0 },
    { id: 902, sigla: "CE" }]), async pedir => {
    const s = await pedir(1);
    expect(s.provenance.source_url).toMatch(/restcolecaomaisaudiencia$/);
    expect(s.eventos[0]).toMatchObject({ statusLidoEm: em(1), comentarios: 0, coletadoEmComentarios: em(1) });
    expect(s.eventos[1]).toMatchObject({ situacaoNaoConfirmada: true, comentarios: null, coletadoEmResumo: em(1) });
    expect(s.eventos[1].coletadoEmComentarios).toBeUndefined();
    expect(s.eventos[1].statusLidoEm).toBeUndefined();
  });
});

it.each([false, true])("o detalhe antigo em cache não desfaz a reabertura publicada depois, L1=%s", async l1 => {
  const cache = new Map<string, string>();
  if (l1) vi.stubGlobal("caches", { default: {
    match: async (r: Request) => cache.has(r.url) ? new Response(cache.get(r.url)) : undefined,
    put: async (r: Request, res: Response) => { cache.set(r.url, await res.text()); },
  } });
  const linhas = linhasDeExemplo();
  linhas["eventos/eventos"][0].status = "agendado";
  let leituras = 0;
  await caso(bancoC3(linhas), u => {
    if (u.searchParams.has("p")) {
      if (Date.now() === t) return new Response(cartao(901, "ENCERRADO"));
      return new Response(cartao(900, "EM_ANDAMENTO").replace("25/12/26 | 10:00", ""));
    }
    leituras++;
    return leituras === 1 ? new Response("", { status: 403 })
      : new Response(detalhe(900).replace("AGENDADO", "CANCELADO"));
  }, async pedir => {
    await pedir(0);
    const a = await pedir(7);
    expect(a.eventos.find((e: any) => e.id === 900)).toMatchObject({ status: "cancelado", statusLidoEm: em(7) });
    const fim = l1 ? 120 : 30;
    if (l1) await pedir(119);
    const [b] = (await pedir(fim)).eventos;
    expect(b).toMatchObject({ id: 900, status: "em andamento", statusLidoEm: em(fim), data: null, hora: null });
    expect(leituras).toBe(2);
  });
});

it.each([
  ["CAE | CCT", null, "CAE | CCT", true],
  ["", "Comissão por extenso", "CE", false],
  ["", null, "CE", false],
] as const)("no detalhe aberto a comissão usa a sigla disponível na página (%s, %s)", async (sigla, nome, esperada, mudou) => {
  const linhas = linhasDeExemplo();
  const copia = linhas["eventos/eventos"][0];
  copia.status = "agendado";
  copia.comissao = "CE";
  const html = detalhe(900) + '<span class="audiencia-tag">Tipo</span>'
    + (sigla ? '<span class="audiencia-tag">' + sigla + '</span>' : "")
    + (nome ? '<div class="audiencia-comissao">' + nome + '</div>' : "");
  await caso(bancoC3(linhas), () => new Response(html), async pedir => {
    const item = await pedir(5, 900);
    expect(item).toMatchObject({ comissao: esperada, statusLidoEm: em(5), coletadoEmResumo: copia.coletadoEmResumo, comentarios: 12 });
    expect(item.comissaoLidaEm).toBe(mudou ? em(5) : undefined);
    expect(item.provenance.field_sources.filter((s: any) => s.fields.includes("comissao")).map((s: any) => new Date(s.retrieved_at).toISOString()))
      .toEqual([mudou ? em(5) : copia.coletadoEmResumo]);
  });
});
