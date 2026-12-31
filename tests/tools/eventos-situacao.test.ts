/**
 * Situação dos eventos em aberto relida no portal (4.2.0): a cópia do banco é da madrugada, então o
 * evento que está acontecendo agora só sai como "em andamento" se a situação vier do portal na hora.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

const BASE = "https://www12.senado.leg.br/ecidadania";
const URL_DA_LISTAGEM = `${BASE}/principalaudiencia?p=1`;
const urlDoEvento = (id: number) => `${BASE}/visualizacaoaudiencia?id=${id}`;
const bloco = (id: number, classe: string, quando = "15/12/26 | 09:00") =>
  `<article class="resumo-audiencia resumo-audiencia-${classe}"><section><div class="descricao"><a href="visualizacaoaudiencia?id=${id}">T</a></div></section>` +
  `<footer><div class="comissao"><span class="data">${quando}</span><em class="sigla" title="C"> | CDH</em></div></footer></article>`;
const pagina = (classe: string, quando: string | null, local = "Plenário 9") =>
  `<div id="audiencia" class="situacao-audiencia-${classe}"><div class="audiencia-titulo">T</div><span class="audiencia-tag">Audiência Pública</span><span class="audiencia-tag">CDH</span>` +
  `${quando ? `<span class="audiencia-data">${quando}</span>` : ""}<div class="audiencia-local">${local}</div><p class="titulo-convidados"><span>Nova Convidada</span></p></div>`;

// 1 acontecendo; 2 já acabou hoje (a listagem passa a mostrar a hora em que começou); 3 amanhã; 4 encerrado
// há muito; 5 remarcado; 6 adiado (a listagem omite a data nova); 7 cancelado hoje; 8 removido do portal.
const NA_COPIA = [
  { id: 1, data: "2026-12-15", hora: "09:00", status: "agendado" },
  { id: 2, data: "2026-12-15", hora: "09:00", status: "agendado" },
  { id: 3, data: "2026-12-16", hora: "10:00", status: "agendado" },
  { id: 4, data: "2024-01-10", hora: "10:00", status: "encerrado" },
  { id: 5, data: "2026-12-01", hora: "10:00", status: "agendado" },
  { id: 6, data: "2026-12-15", hora: "09:00", status: "agendado" },
  { id: 7, data: "2026-12-16", hora: "11:00", status: "agendado" },
  { id: 8, data: "2026-12-08", hora: "13:00", status: "agendado" },
];
const PORTAL = [
  bloco(1, "EM_ANDAMENTO"), bloco(3, "AGENDADO", "16/12/26 | 10:00"), bloco(5, "AGENDADO", "16/12/26 | 14:00"),
  bloco(6, "REGISTRADO", "Sem data prevista"), bloco(2, "ENCERRADO", "15/12/26 | 09:25"),
].join("");
const PAGINAS: Record<number, string> = {
  1: pagina("EM_ANDAMENTO", "15/12/2026 - 09:00"),
  5: pagina("AGENDADO", "16/12/2026 - 14:00"),
  6: pagina("REGISTRADO", "03/07/2027 - 09:00"),
  7: pagina("CANCELADO", "16/12/2026 - 11:00"),
};
/** O portal: a listagem, a página dos eventos que existem e 404 para o resto. */
const portal = async (u: unknown) => {
  const url = String(u);
  if (url === URL_DA_LISTAGEM) return new Response(PORTAL, { status: 200 });
  const corpo = PAGINAS[Number(/visualizacaoaudiencia\?id=(\d+)/.exec(url)?.[1])];
  return corpo ? new Response(corpo, { status: 200 }) : new Response("não existe", { status: 404 });
};

const mockFetch = vi.fn();
let agora = Date.parse("2026-12-15T12:30:00Z");

async function conectar(eventos: typeof NA_COPIA) {
  const linhas = linhasDeExemplo() as Record<string, Record<string, unknown>[]>;
  const [molde] = linhas["eventos/eventos"];
  linhas["eventos/eventos"] = eventos.map((e) => ({ ...molde, ...e }));
  const server = createServer({ ECIDADANIA_DB: d1De(bancoC3(linhas as never)) } as never);
  const [ct, st] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "situacao", version: "0.0.0" });
  await Promise.all([server.connect(st), client.connect(ct)]);
  return client;
}

describe("eventos: situação de agora sobre a cópia da madrugada", () => {
  let client: Client;
  const chamar = async (name: string, args: Record<string, unknown> = {}) => {
    const r = await client.callTool({ name, arguments: args });
    return { erro: r.isError === true, s: r.structuredContent as Record<string, any> };
  };
  const situacoes = (s: Record<string, any>) => Object.fromEntries(s.eventos.map((e: any) => [e.id, e.status]));

  beforeAll(async () => {
    vi.stubGlobal("fetch", mockFetch);
    client = await conectar(NA_COPIA);
  });
  beforeEach(() => {
    mockFetch.mockReset();
    mockFetch.mockImplementation(portal);
    // Cada teste 10 min depois do anterior: fora do cache da leitura.
    agora += 600_000;
    vi.useFakeTimers({ toFake: ["Date"], now: agora });
  });
  afterAll(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await client.close();
  });

  const idas = () => mockFetch.mock.calls.map(([u]) => String(u)).sort();

  it("a lista diz a situação do portal e só abre a página dos três que a listagem não resolve", async () => {
    const { s } = await chamar("senado_ecidadania_listar_eventos");
    expect(situacoes(s)).toEqual({
      1: "em andamento", 2: "encerrado", 3: "agendado", 4: "encerrado", 5: "agendado", 6: "sem data prevista", 7: "cancelado", 8: "removido",
    });
    expect(idas()).toEqual([URL_DA_LISTAGEM, urlDoEvento(6), urlDoEvento(7), urlDoEvento(8)]);
    const porId = new Map<number, any>(s.eventos.map((e: any) => [e.id, e]));
    expect(porId.get(1).statusLidoEm).toBe(new Date(agora).toISOString());
    expect(porId.get(4)).not.toHaveProperty("statusLidoEm");
    const fontes = s.provenance.field_sources.filter((f: any) => f.fields.includes("status")).map((f: any) => f.source_url);
    expect(fontes.sort()).toEqual([URL_DA_LISTAGEM, urlDoEvento(6), urlDoEvento(7), urlDoEvento(8)]);
  });

  it("data e hora: remarcado leva a nova, adiado a da página, removido fica com a última conhecida", async () => {
    const { s } = await chamar("senado_ecidadania_listar_eventos");
    const quando = Object.fromEntries(s.eventos.map((e: any) => [e.id, `${e.data} ${e.hora}`]));
    expect(quando).toMatchObject({ 5: "2026-12-16 14:00", 6: "2027-07-03 09:00", 7: "2026-12-16 11:00", 8: "2026-12-08 13:00" });
    // 2 já começou: 09:25 é a hora em que começou, não a marcada.
    expect(quando[2]).toBe("2026-12-15 09:00");
  });

  it("a página de um duvidoso fora do ar não derruba a lista: ele fica como a coleta o viu", async () => {
    mockFetch.mockImplementation(async (u: unknown) => (String(u) === urlDoEvento(8) ? new Response("não", { status: 403 }) : portal(u)));
    const { erro, s } = await chamar("senado_ecidadania_listar_eventos");
    expect(erro).toBe(false);
    const oito = s.eventos.find((e: any) => e.id === 8);
    expect(oito.status).toBe("agendado");
    expect(oito).not.toHaveProperty("statusLidoEm");
    expect(situacoes(s)[7]).toBe("cancelado");
  });

  it("o filtro usa a situação de agora", async () => {
    const ids = async (status: string) => (await chamar("senado_ecidadania_listar_eventos", { status })).s.eventos.map((e: any) => e.id).sort();
    expect(await ids("em andamento")).toEqual([1]);
    expect(await ids("agendado")).toEqual([3, 5]);
    expect(await ids("sem data prevista")).toEqual([6]);
    expect(await ids("cancelado")).toEqual([7]);
    expect(await ids("suspenso")).toEqual([]);
    expect(await ids("removido")).toEqual([8]);
    expect(await ids("encerrado")).toEqual([2, 4]);
  });

  it("o detalhe do evento em aberto é a página dele agora: data, local e convidados novos", async () => {
    const { s } = await chamar("senado_ecidadania_obter_evento", { id: 5 });
    expect(s).toMatchObject({ status: "agendado", data: "2026-12-16", hora: "14:00", local: "Plenário 9", convidados: ["Nova Convidada"], origemDetalhe: "ao-vivo" });
    expect(s.coletadoEmDetalhe).toBe(s.statusLidoEm);
    expect(idas()).toEqual([urlDoEvento(5)]);
  });

  it("o detalhe do evento removido diz `removido` e mantém os últimos dados", async () => {
    const { erro, s } = await chamar("senado_ecidadania_obter_evento", { id: 8 });
    expect(erro).toBe(false);
    expect(s).toMatchObject({ status: "removido", data: "2026-12-08", hora: "13:00", origemDetalhe: "arquivo" });
    expect(s).toHaveProperty("statusLidoEm");
  });

  it("o detalhe com o portal fora do ar fica como a coleta o viu", async () => {
    mockFetch.mockImplementation(async () => new Response("não", { status: 403 }));
    const { erro, s } = await chamar("senado_ecidadania_obter_evento", { id: 7 });
    expect(erro).toBe(false);
    expect(s).toMatchObject({ status: "agendado", origemDetalhe: "arquivo" });
    expect(s).not.toHaveProperty("statusLidoEm");
  });

  it("o detalhe diz o mesmo que a lista; o evento encerrado na cópia não vai ao portal", async () => {
    const { s } = await chamar("senado_ecidadania_obter_evento", { id: 1 });
    expect(s.status).toBe("em andamento");
    const doStatus = s.provenance.field_sources.filter((f: any) => f.fields.includes("status"));
    expect(doStatus.map((f: any) => f.source_url)).toEqual([urlDoEvento(1)]);
    mockFetch.mockClear();
    vi.setSystemTime(agora + 300_000);
    expect((await chamar("senado_ecidadania_obter_evento", { id: 4 })).s.status).toBe("encerrado");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it.each([
    ["fora do ar", () => new Response("não", { status: 404 })],
    ["sem nenhum evento na página", () => new Response("<html>molde novo</html>", { status: 200 })],
  ])("portal %s: a lista fica com a situação da coleta; o pedido por em andamento dá erro, nunca zero", async (_de, resposta) => {
    mockFetch.mockImplementation(async () => resposta());
    const { erro, s } = await chamar("senado_ecidadania_listar_eventos");
    expect(erro).toBe(false);
    expect(situacoes(s)[1]).toBe("agendado");
    expect(s.eventos.some((e: any) => "statusLidoEm" in e)).toBe(false);
    expect((await chamar("senado_ecidadania_listar_eventos", { status: "em andamento" })).erro).toBe(true);
  });

  it("sem evento em aberto na cópia, descobre os novos com uma leitura da listagem", async () => {
    const outro = await conectar([NA_COPIA[3]]);
    const r = await outro.callTool({ name: "senado_ecidadania_listar_eventos", arguments: {} });
    expect(r.structuredContent).toMatchObject({ total: 6, atualizacao: { novos: 5 } });
    expect(idas()).toEqual([URL_DA_LISTAGEM]);
    await outro.close();
  });
});
