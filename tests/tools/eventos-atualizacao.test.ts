import { expect, it, vi, afterEach } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); _resetStore(); });
const bloco = (id: number, classe = "EM_ANDAMENTO", sigla = "CCT", dia = "15") =>
  '<article class="resumo-audiencia resumo-audiencia-' + classe + '"><section><div class="descricao"><a href="visualizacaoaudiencia?id=' + id + '">Evento ' + id + '</a></div></section>' +
  '<footer><span class="data">' + dia + '/12/26 | 11:30</span><em class="sigla"> | ' + sigla + '</em></footer></article>';
const copia = (id: number, comissao = "CCT", status = "agendado") => ({
  id, comissao, status, data: "2026-12-14", hora: "10:00", url: "https://www12.senado.leg.br/ecidadania/visualizacaoaudiencia?id=" + id,
});
const pagina = (classe: string) => '<div class="situacao-audiencia-' + classe + '"><div class="audiencia-titulo">T</div></div>';
const corrente = { status: "em andamento" };
type Args = Record<string, unknown>;
type Chamar = (args?: Args, detalhe?: number) => Promise<any>;

async function caso(itens: ReturnType<typeof copia>[], ler: (id: number) => string | number, executar: (f: Chamar, idas: number[]) => Promise<void>, vencido = false) {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(vencido ? "2026-12-24" : "2026-11-23") });
  const linhas = linhasDeExemplo();
  const [molde] = linhas["eventos/eventos"];
  linhas["eventos/eventos"] = itens.map(e => ({ ...molde, ...e }));
  const db = bancoC3(linhas);
  const idas: number[] = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const id = Number(new URL(url).searchParams.get("id"));
    idas.push(id);
    const corpo = ler(id);
    return typeof corpo === "string" ? new Response(corpo) : new Response("", { status: corpo });
  });
  const cliente = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never));
  try {
    await cliente.listTools();
    await executar(async (args = {}, id) => {
      const r = await cliente.callTool({ name: "senado_ecidadania_" + (id ? "obter_evento" : "listar_eventos"), arguments: id ? { id } : args });
      if (r.isError) return { erro: true };
      return r.structuredContent;
    }, idas);
  } finally { await cliente.close(); db.close(); }
}

it.each([true, false])("união por ID, página e fontes, cópia vencida=%s", vencida =>
  caso([copia(1)], () => bloco(1) + bloco(2, "EM_ANDAMENTO", "CDH / CCT", "16") + bloco(2, "EM_ANDAMENTO", "CDH / CCT", "16") + bloco(3, "EM_ANDAMENTO", "CCTVACIN"), async (f, idas) => {
    const args = { ...corrente, comissao: "CCT", ordenarPor: "data", limite: 1 };
    const a = await f(args), b = await f({ ...args, pagina: 2 });
    expect(a).toMatchObject({ total: 2, count: 1, atualizacao: { novos: 1 } });
    expect(a.eventos[0]).toMatchObject({ id: 2, data: "2026-12-16", hora: "11:30", origemResumo: "ao-vivo", comentarios: null });
    expect(a.eventos[0].url).toMatch(/visualizacaoaudiencia\?id=2$/);
    expect(b.eventos[0].id).toBe(1);
    expect(a.aviso).toMatch(/pagina=2/i);
    expect(a.provenance.field_sources.some((x: any) => x.fields.includes("titulo") && x.source_url.includes("principalaudiencia"))).toBe(true);
    expect(a.meta.possivelDesatualizacao).toBe(vencida);
    expect(idas).toEqual([0]);
  }, vencida));

it("reabre um ID da cópia e encontra o novo mesmo quando não havia pendências", () =>
  caso([copia(1, "CCT", "encerrado")], () => bloco(1) + bloco(2, "AGENDADO"), async f => {
    const s = await f();
    expect(s.total).toBe(2);
    expect(s.eventos.find((e: any) => e.id === 1).status).toBe("em andamento");
    expect((await f({ status: "agendado" })).eventos[0].id).toBe(2);
  }));

it("o portal é relido depois do prazo e a primeira resposta não muda", () => {
  let lista = bloco(1);
  return caso([copia(1)], () => lista, async (f, idas) => {
    const antes = await f(corrente);
    lista = bloco(1, "ENCERRADO") + bloco(2);
    expect((await f(corrente)).eventos[0].id).toBe(1);
    vi.setSystemTime(Date.now() + 121000);
    expect((await f(corrente)).eventos.map((e: any) => e.id)).toEqual([2]);
    expect(antes.eventos[0].status).toBe("em andamento");
    expect(idas).toEqual([0, 0]);
  });
});

it("ausência na listagem não remove, 410 confirma remoção e 403 mantém cópia com aviso", () =>
  caso([copia(1), copia(2), copia(3)], id => [bloco(1), "", 410, 403][id], async f => {
    const s = await f();
    expect(s.eventos.find((e: any) => e.id === 2).status).toBe("removido");
    expect(s.eventos.find((e: any) => e.id === 3)).toMatchObject({ status: "agendado", situacaoNaoConfirmada: true });
    expect(s.aviso).toMatch(/1 .*sem confirmação/);
    expect((await f({}, 3)).aviso).toMatch(/cópia/);
  }));

it("falha total não confirma nenhum estado atual", () =>
  caso([copia(1)], () => 403, async f => {
    expect((await f()).aviso).toMatch(/falhou/);
    expect(await f(corrente)).toMatchObject({ erro: true });
  }));

it("a cópia antiga sozinha não comprova que está em andamento", () =>
  caso([copia(1, "CCT", "em andamento")], id => id ? 403 : bloco(2), async f => {
    const s = await f(corrente);
    expect(s.eventos.map((e: any) => e.id)).toEqual([2]);
    expect(s.aviso).toMatch(/sem confirmação/);
  }));

it("a sigla restringe as leituras antes de aplicar o teto", () =>
  caso(Array.from({ length: 12 }, (_, i) => copia(i + 1, i ? "CCTVACIN" : "CCT")),
    id => id ? pagina("CANCELADO") : bloco(13, "ENCERRADO", "CE"), async (f, idas) => {
      const s = await f({ comissao: "CCT", status: "cancelado" });
      expect(s.eventos.map((e: any) => e.id)).toEqual([1]);
      expect(idas).toEqual([0, 1]);
    }));

it("onze pendências leem dez páginas e sinalizam o restante", () =>
  caso(Array.from({ length: 11 }, (_, i) => copia(i + 1)), id => id ? pagina("CANCELADO") : bloco(22, "ENCERRADO"), async (f, idas) => {
    const s = await f();
    expect(s.atualizacao).toMatchObject({ foraDoLimite: 1, semConfirmacao: 1 });
    expect(s.aviso).toMatch(/limite/);
    expect(idas.length).toBe(11);
  }));

it("classe desconhecida no detalhe não ganha carimbo atual", () =>
  caso([copia(1)], () => pagina("INEDITA"), async f => {
    const s = await f({}, 1);
    expect(s.statusLidoEm).toBeUndefined();
    expect(s.aviso).toMatch(/cópia/);
  }));
