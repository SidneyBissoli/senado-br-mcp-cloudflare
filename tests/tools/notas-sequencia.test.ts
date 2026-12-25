import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { lerGravacao } from "../support/gravacao.js";

const fonte = lerGravacao("tests/fixtures/tools/notas_taquigraficas-474111")!.interacoes[0];
const orador = "Dirceu Teixeira";
const cliente = (toolProfile: "full" | "openai-app") => conectarComoCliente(createServer({} as never, undefined, { toolProfile }));
let c: Awaited<ReturnType<typeof cliente>>;
beforeEach(() => {
  _resetStore();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    expect(String(url)).toBe(fonte.url);
    return Response.json(fonte.json);
  }));
});
afterEach(async () => {
  await c.close();
  vi.unstubAllGlobals();
  _resetStore();
});
const pedir = (args: Record<string, unknown>) => c.callTool({
  name: "senado_notas_taquigraficas", arguments: { id: 474111, ...args },
});
async function ler(args: Record<string, unknown>) {
  const r = await pedir(args);
  expect(r.isError).not.toBe(true);
  const s = r.structuredContent as Record<string, any>;
  const texto = (r.content as any)[0].text;
  expect(texto.length).toBeLessThan(80000);
  expect(JSON.parse(texto.split("\n\n")[0]).blocos).toEqual(s.blocos);
  return s;
}

for (const perfil of ["full", "openai-app"] as const) {
  it(perfil + " guia até a menção mesmo sem bloco na janela", async () => {
    c = await cliente(perfil);
    const s = await ler({ modo: "texto", orador });
    expect(s).toMatchObject({ totalBlocos: 1, blocos: [], proximaSequencia: 23 });
    expect(s.aviso).toContain("sequenciaInicio=23");
    expect(s.aviso).toMatch(/autoria/);
    const t = await ler({ modo: "texto", orador, sequenciaInicio: s.proximaSequencia });
    expect(t.blocos[0].texto).toContain(orador);
    expect(t.proximaSequencia).toBeUndefined();
    expect(t.aviso).toMatch(/autoria/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it(perfil + " o trecho do resumo mostra a menção distante do início", async () => {
    c = await cliente(perfil);
    const s = await ler({ modo: "resumo", orador: orador.toUpperCase() });
    expect(s.blocos[0].sequencia).toBe(23);
    expect(s.blocos[0].trecho).toContain(orador);
    expect(s.blocos[0].trecho.length).toBeLessThanOrEqual(202);
    expect(s.aviso).toMatch(/autoria/);
  });

  it.each(["resumo", "texto"])(perfil + " %s recupera os 23 blocos em ordem", async modo => {
    c = await cliente(perfil);
    const ids = [];
    let sequenciaInicio = 1;
    for (let i = 0; i < 8; i++) {
      const s = await ler({ modo, sequenciaInicio, ...(modo === "resumo" ? { limite: 4 } : { sequenciaFim: 100 }) });
      expect(s.totalBlocos).toBe(23);
      ids.push(...s.blocos.map((b: any) => b.sequencia));
      if (!s.proximaSequencia) break;
      if (modo === "texto") expect(s.intervalo.sequenciaFim).toBe(20);
      expect(s.aviso).toContain("sequenciaInicio=" + s.proximaSequencia);
      sequenciaInicio = s.proximaSequencia;
    }
    expect(ids).toEqual(Array.from({ length: 23 }, (_, i) => i + 3));
  });

  it(perfil + " recusa janela invertida sem leitura", async () => {
    c = await cliente(perfil);
    const r = await pedir({ modo: "texto", sequenciaInicio: 25, sequenciaFim: 3 });
    expect(r.isError).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it(perfil + " distingue ausência, limite explícito e ocorrência anterior", async () => {
    c = await cliente(perfil);
    expect((await ler({ modo: "texto", orador: "zzzzz" })).aviso).toMatch(/nenhum bloco/i);
    expect((await ler({ modo: "texto", sequenciaFim: 2 })).proximaSequencia).toBe(3);
    const t = await ler({ modo: "texto", sequenciaInicio: 24, orador });
    expect(t.blocos).toHaveLength(0);
    expect(t.proximaSequencia).toBeUndefined();
    expect(t.aviso).toMatch(/anterior/i);
    expect((await ler({ modo: "texto", sequenciaInicio: 25, sequenciaFim: 25 })).blocos[0].sequencia).toBe(25);
  });
}
