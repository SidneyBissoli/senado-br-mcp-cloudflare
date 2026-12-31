import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { transporteSenado } from "../../src/throttle/transporte.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";
import captura from "../fixtures/ecidadania/eventos-listing-p1.html?raw";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); _resetStore(); });
const bloco = (id: number, estado = "EM_ANDAMENTO", sigla = "CCT") =>
  `<article class="resumo-audiencia resumo-audiencia-${estado}"><div class="descricao"><a href="visualizacaoaudiencia?id=${id}">Evento ${id}</a></div><span class="data">15/12/26 | 11:30</span><em class="sigla"> | ${sigla}</em></article>`;
const prox = '<a href="principalaudiencia?p=2">2</a>';
const corrente = { status: "em andamento" };
type Pedido = (args?: Record<string, unknown>) => Promise<any>;
async function caso(
  ler: (p: number) => string | number, testar: (pedir: Pedido, leituras: string[]) => Promise<void>,
  status = "encerrado",
) {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2026-12-24") });
  const linhas = linhasDeExemplo();
  linhas["eventos/eventos"] = [{ ...linhas["eventos/eventos"][0], id: 1, status, comissao: "CCT" }];
  const db = bancoC3(linhas);
  const leituras: string[] = [];
  vi.stubGlobal("fetch", async (alvo: string) => {
    const u = new URL(alvo);
    leituras.push(u.search);
    const corpo = ler(Number(u.searchParams.get("p")));
    return typeof corpo === "string" ? new Response(corpo) : new Response("", { status: corpo });
  });
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never));
  try {
    await cli.listTools();
    await testar(async (args = {}) => {
      const r = await cli.callTool({ name: "senado_ecidadania_listar_eventos", arguments: args });
      return r.isError ? { erro: true } : r.structuredContent;
    }, leituras);
  } finally { await cli.close(); db.close(); }
}

it("descobre o evento da segunda página e distingue a paginação da ferramenta", () =>
  caso(p => p === 1 ? captura : bloco(23), async (pedir, leituras) => {
    const s = await pedir(corrente);
    expect(s.eventos.map((e: any) => e.id)).toEqual([23]);
    expect(s.atualizacao).toMatchObject({ paginasLidas: 2, maiorPaginaIndicada: 55, parcial: true, novos: 3 });
    expect(s.aviso).toMatch(/parcial/i);
    expect(s.provenance.field_sources.some((x: any) => x.source_url.endsWith("principalaudiencia?p=2") && x.fields.includes("titulo"))).toBe(true);
    expect((await pedir({ pagina: 2, limite: 1 })).total).toBe(4);
    expect(leituras).toEqual(["?p=1", "?p=2"]);
  }));

it("preserva a primeira ocorrência, elimina repetições e não procura a terceira página", () =>
  caso(p => p === 1 ? bloco(2) + prox : bloco(2, "ENCERRADO") + bloco(3) + '<a href="principalaudiencia?p=3">3</a>', async (pedir, leituras) => {
    const s = await pedir(corrente);
    expect(s.eventos.map((e: any) => e.id)).toEqual([2, 3]);
    expect(s.atualizacao).toMatchObject({ novos: 2, parcial: true, maiorPaginaIndicada: 3 });
    expect(leituras).toEqual(["?p=1", "?p=2"]);
  }));

it("a página repetida deixa a cobertura parcial", () =>
  caso(() => bloco(1) + prox, async pedir => {
    const s = await pedir();
    expect(s.eventos).toHaveLength(1);
    expect(s.atualizacao).toMatchObject({ paginasLidas: 2, parcial: true, repetidos: 1 });
  }));

it("sem navegação, registra apenas a página lida", () =>
  caso(() => bloco(1), async (pedir, leituras) => {
    expect((await pedir()).atualizacao).toMatchObject({ paginasLidas: 1, maiorPaginaIndicada: 1, parcial: false });
    expect(leituras).toEqual(["?p=1"]);
  }));

it.each([403, "<div>sem cartões</div>", ""])("falha na segunda página não comprova zero em andamento (%s)", falha =>
  caso(p => p === 1 ? bloco(1, "ENCERRADO") + prox : falha, async pedir => {
    const s = await pedir();
    expect(s.atualizacao).toMatchObject({ paginasLidas: 1, falhaPagina: 2, parcial: true });
    expect(s.aviso).toMatch(/falhou/);
    expect(await pedir(corrente)).toMatchObject({ erro: true });
  }));

it("preserva um positivo na falha parcial e tenta a página faltante novamente", () => {
  let falha = true;
  return caso(p => p === 1 ? bloco(1) + prox : falha ? 403 : bloco(2), async (pedir, leituras) => {
    const s = await pedir(corrente);
    expect(s.total).toBe(1);
    expect(s.atualizacao.falhaPagina).toBe(2);
    falha = false;
    const t = await pedir(corrente);
    expect(t.total).toBe(2);
    expect(t.atualizacao.parcial).toBe(false);
    expect(leituras).toEqual(["?p=1", "?p=2", "?p=2"]);
  });
});

it("a segunda página confirma o início e o fim sem reler o detalhe", () => {
  let estado = "EM_ANDAMENTO";
  return caso(p => p === 1 ? bloco(2, "ENCERRADO") + prox : bloco(1, estado), async (pedir, leituras) => {
    const antes = await pedir(corrente);
    expect(antes.total).toBe(1);
    estado = "ENCERRADO";
    vi.setSystemTime(Date.now() + 121000);
    expect((await pedir(corrente)).total).toBe(0);
    expect((await pedir({ status: "encerrado" })).total).toBe(2);
    expect(antes.eventos[0].status).toBe("em andamento");
    expect(leituras).toEqual(["?p=1", "?p=2", "?p=1", "?p=2"]);
  }, "agendado");
});

it("atualiza a sigla por ID antes do recorte e preserva a comparação integral", () =>
  caso(p => p === 1 ? bloco(2, "ENCERRADO") + prox : bloco(1, "EM_ANDAMENTO", "CDH / CE") + bloco(3, "EM_ANDAMENTO", "CCTVACIN"), async pedir => {
    expect((await pedir({ ...corrente, comissao: "CCT" })).total).toBe(0);
    expect((await pedir({ ...corrente, comissao: "ce" })).eventos[0].id).toBe(1);
  }));

it("a falta de confirmação do único candidato não atesta zero em andamento", () =>
  caso(p => p ? bloco(2, "ENCERRADO") : 403, async pedir => {
    expect(await pedir(corrente)).toMatchObject({ erro: true });
  }, "agendado"));

it("a leitura direta em cache não oculta a recusa da fila", () =>
  caso(() => bloco(1), async pedir => {
    expect((await pedir(corrente)).total).toBe(1);
    const fetch = vi.fn(async () => new Response("", { status: 403 }));
    const resposta = await transporteSenado.run({ fila: { fetch } as never, signal: new AbortController().signal }, () => pedir(corrente));
    expect(resposta).toMatchObject({ erro: true });
    expect(fetch).toHaveBeenCalledTimes(1);
  }));
