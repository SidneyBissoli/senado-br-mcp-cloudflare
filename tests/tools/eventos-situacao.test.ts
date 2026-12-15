/**
 * Situação dos eventos em aberto relida no portal (4.2.0): a cópia do banco é da madrugada, então o
 * evento que está acontecendo agora só sai como "em andamento" se a situação vier do portal na hora.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

const URL_DA_LISTAGEM = "https://www12.senado.leg.br/ecidadania/principalaudiencia?p=1";
const bloco = (id: number, classe: string) =>
  `<article class="resumo-audiencia resumo-audiencia-${classe}"><section><div class="descricao"><a href="visualizacaoaudiencia?id=${id}">T</a></div></section>` +
  `<footer><div class="comissao"><span class="data">15/12/26 | 09:00</span><em class="sigla" title="C"> | CDH</em></div></footer></article>`;

// 1 acontecendo, 2 já acabou hoje, 3 amanhã, 4 encerrado há muito, 5 remarcado (a cópia tem a data velha).
const NA_COPIA = [
  { id: 1, data: "2026-12-15", status: "agendado" },
  { id: 2, data: "2026-12-15", status: "agendado" },
  { id: 3, data: "2026-12-16", status: "agendado" },
  { id: 4, data: "2024-01-10", status: "encerrado" },
  { id: 5, data: "2026-12-01", status: "agendado" },
];
const PORTAL = [bloco(1, "EM_ANDAMENTO"), bloco(5, "EM_ANDAMENTO"), bloco(3, "AGENDADO"), bloco(2, "ENCERRADO")].join("");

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
    mockFetch.mockImplementation(async () => new Response(PORTAL, { status: 200 }));
    // Cada teste 10 min depois do anterior: fora do cache da leitura.
    agora += 600_000;
    vi.useFakeTimers({ toFake: ["Date"], now: agora });
  });
  afterAll(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    await client.close();
  });

  it("a lista diz a situação do portal, com uma ida só, e atribui `status` a ela", async () => {
    const { s } = await chamar("senado_ecidadania_listar_eventos");
    expect(situacoes(s)).toEqual({ 1: "em andamento", 2: "encerrado", 3: "agendado", 4: "encerrado", 5: "em andamento" });
    expect(mockFetch.mock.calls.map(([u]) => String(u))).toEqual([URL_DA_LISTAGEM]);
    const porId = new Map<number, any>(s.eventos.map((e: any) => [e.id, e]));
    expect(porId.get(1).statusLidoEm).toBe(new Date(agora).toISOString());
    expect(porId.get(4)).not.toHaveProperty("statusLidoEm");
    const fonte = s.provenance.field_sources.find((f: any) => f.fields.includes("status"));
    expect(fonte.source_url).toBe(URL_DA_LISTAGEM);
  });

  it("o filtro usa a situação de agora", async () => {
    const ids = async (status: string) => (await chamar("senado_ecidadania_listar_eventos", { status })).s.eventos.map((e: any) => e.id).sort();
    expect(await ids("em andamento")).toEqual([1, 5]);
    expect(await ids("agendado")).toEqual([3]);
    expect(await ids("encerrado")).toEqual([2, 4]);
  });

  it("o detalhe diz o mesmo que a lista; o evento encerrado na cópia não vai ao portal", async () => {
    const { s } = await chamar("senado_ecidadania_obter_evento", { id: 1 });
    expect(s.status).toBe("em andamento");
    const doStatus = s.provenance.field_sources.filter((f: any) => f.fields.includes("status"));
    expect(doStatus.map((f: any) => f.source_url)).toEqual([URL_DA_LISTAGEM]);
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

  it("sem evento em aberto até hoje, não vai ao portal", async () => {
    const outro = await conectar([NA_COPIA[2], NA_COPIA[3]]);
    await outro.callTool({ name: "senado_ecidadania_listar_eventos", arguments: {} });
    expect(mockFetch).not.toHaveBeenCalled();
    await outro.close();
  });
});
