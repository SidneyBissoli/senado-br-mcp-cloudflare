import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

let cliente: Awaited<ReturnType<typeof conectarComoCliente>> | undefined;
afterEach(async () => {
  vi.unstubAllGlobals();
  await cliente?.close();
  cliente = undefined;
});

function banco(projecao: boolean) {
  const linhas = linhasDeExemplo();
  const itens = linhas["ideias/ideias"];
  Object.assign(itens[0], { dataProposta: "2024-02-01", apoios: 0 });
  Object.assign(itens[1], { dataProposta: "2020-03-02", apoios: null });
  Object.assign(itens[2], { dataProposta: null, apoios: 9, dataPublicacao: "2001-02-03" });
  const extra = { ...itens[1], id: 400, apoios: 9 };
  const db = bancoC3(projecao ? linhas : {}, (projecao ? [extra] : [...itens, extra]).map(payload => ({
    entidade: "ideias", id: Number(payload.id), scrapedAt: "2026-11-22T11:00:00Z", payload,
  })));
  db.exec("CREATE TABLE ecidadania_scrape_runs(id INTEGER, entidade TEXT, run_at TEXT, status TEXT)");
  return db;
}

async function listar(perfil: "full" | "openai-app", db: ReturnType<typeof banco> | undefined, args: Record<string, unknown>) {
  if (!cliente) {
    cliente = await conectarComoCliente(createServer({ ECIDADANIA_DB: db && d1De(db) } as never, undefined, { toolProfile: perfil }));
    await cliente.listTools();
  }
  const r = await cliente.callTool({ name: "senado_ecidadania_listar_ideias", arguments: args });
  expect(r.isError).not.toBe(true);
  const s = r.structuredContent as Record<string, any>;
  expect(JSON.parse((r.content as any)[0].text.split("\n\n")[0]).ideias).toEqual(s.ideias);
  return s;
}

for (const perfil of ["full", "openai-app"] as const) {
  for (const projecao of [true, false]) {
    it.each([
      ["data", "asc", [400, 200, 100, 300]],
      ["data", "desc", [100, 400, 200, 300]],
      ["apoios", "asc", [100, 400, 300, 200]],
      ["apoios", "desc", [400, 300, 100, 200]],
    ] as const)(perfil + (projecao ? " C3 + novas" : " corpus") + " %s %s, incluindo empates entre páginas", async (ordenarPor, ordem, ids) => {
      const db = banco(projecao);
      const paginas = [];
      for (const pagina of [1, 2, 3, 4, 5]) {
        paginas.push(await listar(perfil, db, { ordenarPor, ordem, pagina, limite: 1 }));
      }
      expect(paginas.flatMap(p => p.ideias.map((i: any) => i.id))).toEqual(ids);
      expect(paginas[0].total).toBe(4);
      expect(paginas[0].aviso).toContain("pagina=2");
      expect(paginas[0].aviso).toMatch(/ausente|sem /i);
      expect(paginas[3].ideias[0][ordenarPor === "data" ? "dataProposta" : "apoios"]).toBeNull();
      expect(paginas[4].count).toBe(0);
    });
  }

  it(perfil + " filtra antes de ordenar e separa o prazo da proposta", async () => {
    const s = await listar(perfil, banco(true), { ordenarPor: "data", status: "aberta" });
    expect(s.ideias.map((i: any) => i.id)).toEqual([400, 200]);
    expect(s.ideias[1]).toMatchObject({ dataProposta: "2020-03-02", prazoApoios: "2027-01-01", dataCriacaoEstimada: null });
    for (const i of s.ideias) expect(i).not.toHaveProperty("dataPublicacao");
    expect(s.avisoDatas).toContain("prazoApoios");
    expect(s.avisoDatas).not.toContain("dataPublicacao");
    expect(s.avisoDatas).toMatch(/limite/);
  });

  it(perfil + " usa o prazo histórico só no corpus sem prazoApoios e sem inventar uma proposta", async () => {
    const s = await listar(perfil, banco(false), { ordenarPor: "data", ordem: "asc" });
    const semData = s.ideias.find((i: { id: number }) => i.id === 300);
    expect(semData).toMatchObject({ dataProposta: null, prazoApoios: "2001-02-03", dataCriacaoEstimada: "2000-10-06" });
    expect(semData).not.toHaveProperty("dataPublicacao");
  });

  it(perfil + " comentários sem base não viram ranking", async () => {
    const s = await listar(perfil, banco(true), { ordenarPor: "comentarios", ordem: "asc" });
    expect(s.aviso).toMatch(/comentários/i);
    expect(s.ordenacao.campo).toBe("id");
    expect(s.ideias.map((i: any) => i.id)).toEqual([400, 300, 200, 100]);
  });

  it(perfil + " ordem isolada controla o ID no corpus", async () => {
    const s = await listar(perfil, banco(false), { ordem: "asc" });
    expect(s.ordenacao).toMatchObject({ campo: "id", ordem: "asc" });
    expect(s.ideias.map((i: any) => i.id)).toEqual([100, 200, 300, 400]);
  });

  it(perfil + " destaques sem data, com ausência e com zero", async () => {
    vi.stubGlobal("fetch", async () => Response.json([{ id: 2 }, { id: 1, apoiamentos: "0" }, { id: 3, apoiamentos: "10" }]));
    const s = await listar(perfil, undefined, { ordenarPor: "data", limite: 1 });
    expect(s.aviso).toMatch(/amostra/i);
    expect(s.aviso).toContain("dataProposta");
    expect(s.aviso).toContain("pagina=2");
    expect(s.ordenacao.campo).toBe("id");
    expect(s.total).toBeNull();
    expect(s.ideias[0]).toMatchObject({ dataProposta: null, prazoApoios: null, dataCriacaoEstimada: null });
    expect(s.ideias[0]).not.toHaveProperty("dataPublicacao");
    const a = await listar(perfil, undefined, { ordenarPor: "apoios", ordem: "asc" });
    expect(a.ideias.map((i: any) => i.apoios)).toEqual([0, 10, null]);
  });
}
