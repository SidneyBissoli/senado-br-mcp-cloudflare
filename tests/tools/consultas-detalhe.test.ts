import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
async function detalhe(caso: string, id = 5000) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-25T00:00:00Z"));
  const l = linhasDeExemplo();
  if (caso === "ausente") delete l["consultas/serie-votos"];
  const db = bancoC3(l);
  if (caso === "falha") db.exec("DROP TABLE c3_consultas_serie_votos");
  if (caso === "recente") db.exec("UPDATE c3_projecao SET gerado_em='2026-12-24T23:59:00Z'");
  if (caso === "serie-velha") db.exec("UPDATE c3_projecao SET gerado_em='2026-12-24T23:59:00Z' WHERE tabela='c3_consultas'");
  const fetch = vi.fn(async () => new Response("", { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never));
  try {
    await cli.listTools();
    const r = await cli.callTool({ name: "senado_ecidadania_obter_consulta", arguments: { id } });
    expect(fetch).not.toHaveBeenCalled();
    expect(r.isError).not.toBe(true);
    return r.structuredContent as any;
  } finally { await cli.close(); db.close(); }
}

it.each(["falha", "ausente"])("P06 conserva apuração, origem e matéria com série indisponível (%s)", async caso => {
  const r = await detalhe(caso);
  expect(r).toMatchObject({ id: 5000, totalVotos: 100, coletadoEmResumo: "2026-11-21T10:00:00.000Z" });
  expect(r.materiasOficiais[0]).toMatchObject({ codigo: 5000, casa: "SF" });
  expect(r.serieVotos).toBeUndefined();
  expect(r.avisoSeries.join(" ")).toMatch(/indisponível/i);
  expect(r.avisoDetalhe).toMatch(/desatualizada/i);
});
it.each(["velha", "serie-velha"])("P06 mantém o aviso de cópia vencida no detalhe (%s)", async caso => {
  const r = await detalhe(caso);
  expect(r.serieVotos).toHaveLength(2);
  expect(r.avisoDetalhe).toMatch(/desatualizada/i);
});
it("P06 distingue tabela legível sem pontos de série indisponível", async () => {
  const r = await detalhe("recente", 4000);
  expect(r.serieVotos).toEqual([]);
  expect(r.avisoSeries).toBeUndefined();
  expect(r.avisoDetalhe ?? "").not.toMatch(/desatualizada/i);
  expect(r.totalVotos).toBe(0);
  expect(r.percentualSim).toBeNull();
});

it.each(["full", "openai-app"] as const)("P06 recusa na lista e no detalhe os totais contraditórios e preserva as ausências em %s", async toolProfile => {
  const linhas = linhasDeExemplo();
  const [modelo] = linhas["consultas/consultas"];
  linhas["consultas/consultas"] = [
    { ...modelo, id: 5000, votosSim: 15, votosNao: 5, totalVotos: 10 },
    { ...modelo, id: 5001, votosSim: 0, votosNao: 2, totalVotos: 0 },
    { ...modelo, id: 5002, votosSim: null },
    { ...modelo, id: 5003, votosSim: 0, votosNao: 0, totalVotos: 0 },
    { ...modelo, id: 5004 },
  ].map(c => ({ ...c, url: modelo.url?.toString().replace("5000", String(c.id)) }));
  const db = bancoC3(linhas);
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never, undefined, { toolProfile }));
  try {
    await cli.listTools();
    const lista = await cli.callTool({ name: "senado_ecidadania_listar_consultas", arguments: {} });
    const erro = { isError: true, structuredContent: { error: expect.stringMatching(/inconsistente/i), retryable: false } };
    expect(lista).toMatchObject(erro);
    expect(lista.structuredContent).not.toHaveProperty("consultas");
    for (const id of [5000, 5001, 5002, 5003, 5004]) {
      const r = await cli.callTool({ name: "senado_ecidadania_obter_consulta", arguments: { id } });
      if (id <= 5001) {
        expect(r).toMatchObject(erro);
        expect(r.structuredContent).not.toHaveProperty("totalVotos");
      } else {
        expect(r.isError).not.toBe(true);
        expect(r.structuredContent).toMatchObject({ aviso: expect.stringMatching(/dataAbertura/) });
        if (id === 5002) expect(r.structuredContent).toMatchObject({ votosSim: null, percentualSim: null });
        if (id === 5003) expect(r.structuredContent).toMatchObject({ totalVotos: 0, percentualSim: null });
      }
    }
  } finally { await cli.close(); db.close(); }
});
