import { afterEach, describe, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";
import { limparIndices } from "../../src/tools/deep-research.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const origem = (url: URL) => url.pathname.includes("colegiados")
  ? corpo("search-constituicao-justica", 1) : corpo("listar_senadores-ac-em-exercicio");
const atual = "/senador/lista/atual.json";
const t = Date.parse("2026-12-01T12:00:00Z");
const em = (s: number) => vi.setSystemTime(t + s * 1000);
function iniciar(l1 = false) {
  vi.useFakeTimers({ toFake: ["Date"] });
  em(0);
  const cache = new Map<string, string>();
  if (l1) vi.stubGlobal("caches", { default: {
    put: async (k: Request, r: Response) => cache.set(k.url, await r.text()),
    match: async (k: Request) => cache.has(k.url) ? new Response(cache.get(k.url)) : undefined,
  } });
}

describe("cadastro atual, tabelas e índice", () => {
  const { chamar, urls } = fonteLocal("full", true);
  const ler = (nome: string) => nome === "lista"
    ? chamar("listar_senadores", { uf: "AC" }, origem)
    : nome === "indice" ? chamar("search", { query: "CCJ" }, origem)
    : chamar("tabelas_referencia", { tabela: nome }, origem);
  afterEach(() => { vi.useRealTimers(); limparIndices(); });

  it.each(["lista", "ufs", "partidos", "indice"])("uma leitura começando por %s", async inicio => {
    iniciar();
    const a = await ler(inicio);
    const data = (inicio === "indice" ? a.provenance[0] : a.provenance).retrieved_at;
    expect(urls.filter(u => u === atual)).toHaveLength(1);
    em(119.999);
    const lista = await ler("lista");
    expect(urls).toEqual([]);
    const ufs = await ler("ufs");
    expect(urls).toEqual([]);
    const partidos = await ler("partidos");
    expect(urls).toEqual([]);
    const indice = await ler("indice");
    expect(urls).not.toContain(atual);
    expect(lista.count).toBe(3);
    expect(ufs.ufs).toHaveLength(27);
    expect(ufs.ufs.find((x: any) => x.sigla === "AC").senadores).toBe(lista.count);
    expect(ufs.totalSenadores).toBe(partidos.totalSenadores);
    expect(ufs.totalSenadores).toBe(81);
    for (const p of [lista.provenance, ufs.provenance, partidos.provenance, indice.provenance[0]]) {
      expect(p.retrieved_at).toBe(data);
      expect(p.source_url).toBe(lista.provenance.source_url);
    }
  });

  for (const l1 of [false, true]) {
    it("não prolonga a lista a partir de UFs, L1 = " + l1, async () => {
      iniciar(l1);
      const limite = l1 ? 300 : 120;
      const a = await ler("ufs");
      if (l1) _resetStore();
      em(limite - 0.001);
      const b = await ler("lista");
      expect(b.provenance.retrieved_at).toBe(a.provenance.retrieved_at);
      em(limite);
      const c = await ler("lista");
      expect(urls).toEqual([atual]);
      expect(c.provenance.retrieved_at).not.toBe(a.provenance.retrieved_at);
      expect((await ler("partidos")).provenance.retrieved_at).toBe(c.provenance.retrieved_at);
    });

    it("preserva o prazo maior para as tabelas, L1 = " + l1, async () => {
      iniciar(l1);
      const limite = l1 ? 600 : 300;
      const a = await ler("lista");
      if (l1) _resetStore();
      em(limite - 0.001);
      expect((await ler("ufs")).provenance.retrieved_at).toBe(a.provenance.retrieved_at);
      expect(urls).toEqual([]);
      em(limite);
      await ler("partidos");
      expect(urls).toEqual([atual]);
    });
  }

  it.each(["senadores", "colegiados"])("conta as 24 h desde a coleta mais antiga de %s", async antiga => {
    iniciar();
    if (antiga === "senadores") await ler("lista");
    else await chamar("listar_comissoes", { tipo: "permanente" }, origem);
    em(119);
    const a = await ler("indice");
    expect(urls).toHaveLength(1);
    const datas = a.provenance.map((p: any) => Date.parse(p.retrieved_at));
    expect(Math.min(...datas)).toBe(t);
    em(86399.999);
    const b = await ler("indice");
    expect(urls).toEqual([]);
    expect(b.provenance.map((p: any) => Date.parse(p.retrieved_at))).toEqual(datas);
    em(86400);
    await ler("indice");
    expect(urls).toHaveLength(2);
  });

  it("refaz o índice se o relógio retroceder para antes das coletas", async () => {
    iniciar();
    await ler("indice");
    em(-1);
    await ler("indice");
    expect(urls).toHaveLength(2);
  });

  it("descarta a fonte com data futura se o relógio voltar para entre as duas coletas", async () => {
    iniciar(true);
    await ler("lista");
    em(90);
    await ler("indice");
    em(60);
    const indice = await ler("indice");
    expect(urls).toEqual(["/comissao/lista/colegiados.json"]);
    expect(indice.provenance.map((p: { retrieved_at: string }) => Date.parse(p.retrieved_at)))
      .toEqual([t, t + 60_000]);
  });

  it("o aplicativo reutiliza a coleta das tabelas do completo só pelo prazo do cadastro", async () => {
    iniciar(true);
    const tabela = await ler("ufs");
    _resetStore();
    const app = await conectarComoCliente(createServer({} as Env, undefined, { toolProfile: "openai-app" }));
    try {
      const nomes = (await app.listTools()).tools.map(tool => tool.name);
      expect(nomes).toContain("senado_listar_senadores");
      expect(nomes).not.toContain("senado_tabelas_referencia");
      expect(nomes).not.toContain("search");
      const listar = () => app.callTool({ name: "senado_listar_senadores", arguments: { uf: "AC" } });
      em(299.999);
      expect((await listar()).structuredContent).toMatchObject({
        count: 3, provenance: { retrieved_at: tabela.provenance.retrieved_at },
      });
      expect(urls).toEqual([atual]);
      em(300);
      const renovada = (await listar()).structuredContent;
      expect(urls).toEqual([atual, atual]);
      const partidos = await ler("partidos");
      expect(urls).toEqual([]);
      expect(partidos.provenance.retrieved_at).not.toBe(tabela.provenance.retrieved_at);
      expect(renovada).toMatchObject({ count: 3, provenance: { retrieved_at: partidos.provenance.retrieved_at } });
    } finally { await app.close(); }
  });

  it.each(["ufs", "partidos", "afastados"])("isola duas origens para %s", async modo => {
    const fora = modo === "afastados";
    const nome = fora ? "senadores_afastados" : "tabelas_referencia";
    const args = fora ? {} : { tabela: modo };
    const fonte = () => fora ? corpo("senadores_afastados") : corpo("listar_senadores-ac-em-exercicio");
    await chamar(nome, args, fonte);
    const cli = await conectarComoCliente(createServer({ SENADO_BASE_URL: "https://outra.invalid" } as Env));
    try {
      await cli.listTools();
      const r = await cli.callTool({ name: "senado_" + nome, arguments: args });
      expect(r.isError).toBeFalsy();
      expect(urls).toHaveLength(2);
    } finally { await cli.close(); }
  });

  it("uma raiz inválida nas tabelas permite reler o cadastro", async () => {
    await expect(chamar("tabelas_referencia", { tabela: "ufs" }, () => ({}))).rejects.toThrow();
    expect((await ler("lista")).count).toBe(3);
    expect(urls).toEqual([atual]);
  });
});
