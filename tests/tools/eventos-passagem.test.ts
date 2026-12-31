import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

const t = Date.parse("2026-12-25T00:00:00Z");
const em = (segundos: number) => new Date(t + 1000 * segundos).toISOString();
const pagina = (classe = "AGENDADO") =>
  '<input id="audienciaId" value="101"><div class="situacao-audiencia-' + classe + '"><div class="audiencia-titulo">Teste</div></div>';
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); _resetStore(); });

async function caso(ler: (url: string) => Response, conferir: (pedir: (id?: number) => Promise<any>) => Promise<void>, status?: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: t });
  const linhas = linhasDeExemplo();
  linhas["eventos/eventos"][0].status = status;
  const db = status ? bancoC3(linhas) : null;
  vi.stubGlobal("fetch", async (url: string) => ler(String(url)));
  const cli = await conectarComoCliente(createServer((db ? { ECIDADANIA_DB: d1De(db) } : {}) as never));
  try {
    await cli.listTools();
    await conferir(async id => {
      const r = await cli.callTool({ name: "senado_ecidadania_" + (id ? "obter_evento" : "listar_eventos"),
        arguments: id ? { id } : { comissao: "CCT", limite: 1 } });
      expect(r.isError).not.toBe(true);
      const { attribution, provenance, ...s } = r.structuredContent as any;
      expect(JSON.parse((r.content as any)[0].text)).toEqual(s);
      return r.structuredContent;
    });
  } finally { await cli.close(); db?.close(); }
}

const destaques = (qtdComentario?: number) => Response.json(Array.from({ length: 101 }, (_, i) =>
  ({ id: i + 1, sigla: i === 100 ? "CCT" : "CE", qtdComentario: i === 100 ? qtdComentario : 5, situacaoAudienciaId: 2 })));

it.each([37, 0, undefined])("o destaque 101 mantém comentários %s ao seguir o ID", qtd =>
  caso(u => u.includes("restcolecao") ? destaques(qtd) : new Response(pagina()), async pedir => {
    const [item] = (await pedir()).eventos;
    expect(item).toMatchObject({ id: 101, comentarios: qtd ?? null });
    expect((await pedir(item.id)).comentarios).toBe(item.comentarios);
  }));

it("a coleta da página continua a primeira quando só os comentários são relidos", () =>
  caso(u => u.includes("restcolecao") ? destaques(0) : new Response(pagina()), async pedir => {
    await pedir(101);
    vi.setSystemTime(t + 7000);
    const s = await pedir(101);
    expect(s).toMatchObject({ statusLidoEm: em(0), origemDetalhe: "ao-vivo", coletadoEmDetalhe: em(0),
      comentarios: 0, origemComentarios: "ao-vivo", coletadoEmComentarios: em(7) });
    expect(Date.parse(s.provenance.retrieved_at)).toBe(t);
    const [detalhe, comentarios] = s.provenance.field_sources;
    expect(detalhe.served_from_cache).toBe(true);
    expect(comentarios.source_url).toMatch(/\/restcolecaomaisaudiencia$/);
    expect(Date.parse(comentarios.retrieved_at)).toBe(t + 7000);
  }));

it("uma classe desconhecida permite identificar a página, sem datar a situação", () =>
  caso(u => u.includes("restcolecao") ? destaques() : new Response(pagina("INEDITA")), async pedir => {
    const s = await pedir(101);
    expect(s).toMatchObject({ status: null, situacaoNaoConfirmada: true, origemDetalhe: "ao-vivo", coletadoEmDetalhe: em(0) });
    expect(s.statusLidoEm).toBeUndefined();
    expect(s.aviso).toMatch(/situação/);
  }));

it("o detalhe sobrevive à recusa da contagem sem dar zero nem inventar coleta", () =>
  caso(u => u.includes("restcolecao") ? new Response("", { status: 403 }) : new Response(pagina()), async pedir => {
    const s = await pedir(101);
    expect(s.comentarios).toBeNull();
    expect(s.coletadoEmComentarios).toBeUndefined();
    expect(s.aviso).toMatch(/comentários/i);
    expect(s.provenance.field_sources ?? []).toEqual([]);
  }));

it("uma reabertura vista na lista impede tratar o encerramento da cópia vencida como confirmação atual", () =>
  caso(() => new Response('<article class="resumo-audiencia resumo-audiencia-EM_ANDAMENTO"><section class="descricao"><a href="visualizacaoaudiencia?id=900">Evento</a></section><footer><em class="sigla"> | CCT</em><span class="data">15/12/26 | 11:30</span></footer></article>'),
    async pedir => {
      const [item] = (await pedir()).eventos;
      expect(item.status).toBe("em andamento");
      const s = await pedir(item.id);
      expect(s).toMatchObject({ status: "encerrado", origemDetalhe: "arquivo", situacaoNaoConfirmada: true });
      expect(s.statusLidoEm).toBeUndefined();
      expect(s.aviso).toMatch(/cópia.*desatualizada/i);
    }, "encerrado"));

it("a nova leitura de um evento aberto não renova os comentários da cópia vencida", () =>
  caso(() => new Response(pagina().replace("101", "900")), async pedir => {
    const s = await pedir(900);
    expect(s.statusLidoEm).toBe(em(0));
    expect(Date.parse(s.coletadoEmComentarios)).toBeLessThan(t);
    expect(s.aviso).toMatch(/cópia.*desatualizada/i);
  }, "agendado"));
