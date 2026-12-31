import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

afterEach(() => { vi.unstubAllGlobals(); _resetStore(); });
const name = "senado_ecidadania_listar_eventos";
const corrente = { status: "em andamento" };
async function consultar(args: Record<string, unknown>, responder: (u: URL) => Response, pendentes?: number) {
  const linhas = linhasDeExemplo();
  const modelo = linhas["eventos/eventos"][0];
  linhas["eventos/eventos"] = Array.from({ length: pendentes || 1 }, (_, i) =>
    ({ ...modelo, id: i + 1, status: pendentes ? "agendado" : "encerrado" }));
  const db = pendentes == null ? undefined : bancoC3(linhas);
  vi.stubGlobal("fetch", async (input: string) => responder(new URL(input)));
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: db && d1De(db) } as never));
  try {
    await cli.listTools();
    const r = await cli.callTool({ name, arguments: args });
    const texto = JSON.parse((r.content as { text: string }[])[0].text);
    if (r.isError) return texto;
    const s = r.structuredContent as Record<string, unknown>;
    expect(texto.aviso).toEqual(s.aviso);
    return s;
  } finally { await cli.close(); db?.close(); }
}

it("uma situação desconhecida é sinalizada antes do filtro na amostra da comissão", async () => {
  const ler = () => Response.json([{ id: 1, sigla: "CCT" }, { id: 2, sigla: "CE" }]);
  const s = await consultar({ ...corrente, comissao: "CCT" }, ler);
  expect(s).toMatchObject({ total: null, count: 0 });
  expect(s.aviso).toMatch(/1 destaque.*sem situação confirmada/i);
  expect(s.aviso).not.toContain("pagina=");
  expect((await consultar({ ...corrente, comissao: "CCJ" }, ler)).aviso).not.toMatch(/sem situação confirmada/i);
});

it("o filtro e a ordenação veem o destaque após o centésimo", async () => {
  const dados = Array.from({ length: 101 }, (_, i) => ({ id: i + 1, situacaoAudienciaId: i === 100 ? 3 : 2, qtdComentario: i }));
  const ler = () => Response.json(dados);
  expect((await consultar(corrente, ler)).eventos.map((e: any) => e.id)).toEqual([101]);
  expect((await consultar({ ordenarPor: "comentarios", limite: 1 }, ler)).eventos[0].id).toBe(101);
});

const bloco = '<article class="resumo-audiencia resumo-audiencia-ENCERRADO"><div class="descricao"><a href="visualizacaoaudiencia?id=500">Evento</a></div></article>';
it.each([[403, false], [200, true]] as const)("a falha da segunda página informa a página do portal e respeita a repetição (%i)", async (status, repetir) => {
  const s = await consultar(corrente, u => u.searchParams.get("p") === "1"
    ? new Response(bloco + '<a href="principalaudiencia?p=2">2</a>') : new Response("", { status }), 0);
  expect(s.error).toMatch(/página 2 do portal/i);
  expect(s.retryable).toBe(repetir);
  expect(s.error).not.toContain("..");
});
it("detalhe recusado não recomenda repetir nem sugere ausência de eventos", async () => {
  const s = await consultar(corrente, u => u.searchParams.has("p") ? new Response(bloco) : new Response("", { status: 403 }), 1);
  expect(s.retryable).toBe(false);
  expect(s.error).toMatch(/sem confirmação/i);
  expect(s.hint).not.toMatch(/verifique os parâmetros/i);
});
it("a décima primeira pendência aparece na resposta de erro sem recomendar repetir a mesma busca", async () => {
  const s = await consultar(corrente, u => u.searchParams.has("p") ? new Response(bloco)
    : new Response('<div class="situacao-audiencia-CANCELADO"><div class="audiencia-titulo">T</div></div>'), 11);
  expect(s.error).toMatch(/1 fora do limite de 10/);
  expect(s.retryable).toBe(false);
});
it("a recusa da primeira página preserva o 403 e explica a falta de confirmação", async () => {
  const s = await consultar(corrente, () => new Response("", { status: 403 }), 1);
  expect(s.error).toContain("403");
  expect(s.retryable).toBe(false);
  expect(s.hint).toMatch(/sem confirmação/i);
  expect(s.hint).not.toMatch(/verifique os parâmetros/i);
});
it("um detalhe transitório não oculta a recusa permanente de outra leitura", async () => {
  const s = await consultar(corrente, u => u.searchParams.has("p") ? new Response(bloco)
    : new Response("", { status: u.searchParams.get("id") === "1" ? 403 : 200 }), 2);
  expect(s.retryable).toBe(false);
  expect(s.error).toMatch(/sem confirmação/i);
});
