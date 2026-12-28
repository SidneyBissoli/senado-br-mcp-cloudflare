import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, GERADO_EM, linhasDeExemplo } from "../scraper/camada3-fixture.js";
import { buildConsultaResumo } from "../../src/scraper/ecidadania.js";

afterEach(() => { vi.unstubAllGlobals(); });

const par = (id: number, votosSim: number | null, votosNao: number, totalVotos: number) =>
  buildConsultaResumo({ id, votosSim, votosNao, totalVotos, status: "aberta" });
const extras = [par(7, 846, 154, 1000), par(8, 554, 446, 1000),
  par(10, 0, 0, 0), par(11, null, 0, 1000), par(12, 850, 150, 1000)];

async function verificar(copia: boolean, teste: (chamar: (modo: string, pagina?: number) => Promise<any>) => Promise<void>) {
  const db = copia ? bancoC3(linhasDeExemplo(), extras.map(payload => ({
    entidade: "consultas", id: payload.id, scrapedAt: GERADO_EM, payload,
  }))) : null;
  vi.stubGlobal("fetch", async () => Response.json(extras.map(c => ({
    id: c.id, votosFavor: c.votosSim, votosContra: c.votosNao, totalVotos: c.totalVotos,
  }))));
  const cli = await conectarComoCliente(createServer(db ? { ECIDADANIA_DB: d1De(db) } as never : {} as never));
  try {
    await cli.listTools();
    await teste(async (modo, pagina) => {
      const nome = modo ? "consultas_analise" : "listar_consultas";
      const args = modo ? { modo, minimoVotos: 0, ...(modo === "polarizada" ? { margemPolarizacao: 10 } : {}) } : {};
      const r = await cli.callTool({ name: "senado_ecidadania_" + nome, arguments: { ...args, ...(pagina ? { pagina, limite: 1 } : {}) } });
      expect(r.isError).not.toBe(true);
      return r.structuredContent;
    });
  } finally { await cli.close(); db?.close(); }
}

for (const copia of [true, false]) {
  it("P06 compara com o limiar antes da paginação, cópia=" + copia, () => verificar(copia, async chamar => {
    const primeira = await chamar("consenso", 1);
    expect(primeira.consultas.map((c: any) => c.id)).toEqual([12]);
    expect(primeira.total).toBe(copia ? 1 : null);
    expect((await chamar("consenso", 2)).consultas).toEqual([]);
  }));
  it("P06 diferença de 10,8 pontos não passa por dez, cópia=" + copia, () => verificar(copia, async chamar => {
    expect((await chamar("polarizada")).consultas).toEqual([]);
  }));
  it.each(["lista", "volume"])("P06 distingue zero e contagem ausente de percentual calculável em %s, cópia=" + copia, modo =>
    verificar(copia, async chamar => {
      const s = await chamar(modo === "lista" ? "" : modo);
      const item = (id: number) => s.consultas.find((c: any) => c.id === id);
      expect(item(10)).toMatchObject({ totalVotos: 0, percentualSim: null });
      expect(item(11)).toMatchObject({ votosSim: null, percentualSim: null });
      expect(item(7)).toMatchObject({ percentualSim: 84.6, percentualNao: 15.4 });
    }));
}

for (const fonte of ["projeção", "complemento", "destaques"]) {
  it.each([
    ["consenso", [2, 3, 4]],
    ["polarizada", [6, 7]],
  ] as const)("P06 usa votos antes de arredondar e paginar em %s, " + fonte, async (modo, ids) => {
    // 84,99%, 85,01% e 85,02% aparecem como 85,0%. Diferenças de 10,02 e 10 também se confundem.
    const itens = [8499, 8502, 8501, 8500, 5501, 5499, 5500].map((sim, i) =>
      ({ ...par(i + 1, sim, 10000 - sim, 10000), percentualSim: i < 4 ? 85 : 55, percentualNao: i < 4 ? 15 : 45 }));
    const linhas = linhasDeExemplo();
    if (fonte === "projeção") linhas["consultas/consultas"] = itens;
    const db = fonte === "destaques" ? null : bancoC3(linhas, fonte === "complemento" ?
      itens.map(payload => ({ entidade: "consultas", id: payload.id, scrapedAt: GERADO_EM, payload })) : []);
    vi.stubGlobal("fetch", async () => Response.json(itens.map(c => ({
      id: c.id, votosFavor: c.votosSim, votosContra: c.votosNao,
    }))));
    const cli = await conectarComoCliente(createServer(db ? { ECIDADANIA_DB: d1De(db) } as never : {} as never));
    try {
      await cli.listTools();
      const vistos: number[] = [];
      for (let pagina = 1; pagina <= ids.length + 1; pagina++) {
        const r = await cli.callTool({ name: "senado_ecidadania_consultas_analise",
          arguments: { modo, margemPolarizacao: 10, limite: 1, pagina } });
        expect(r.isError).not.toBe(true);
        const s = r.structuredContent as { consultas: { id: number }[]; total: number | null };
        vistos.push(...s.consultas.map(c => c.id));
        expect(s.total).toBe(db ? ids.length : null);
      }
      expect(vistos).toEqual(ids);
    } finally { await cli.close(); db?.close(); }
  });
}

it("P06 ignora percentuais antigos da projeção quando a base é ausente ou zero", async () => {
  const linhas = linhasDeExemplo();
  linhas["consultas/consultas"] = [par(21, null, 5, 10), par(23, 0, 0, 0)]
    .map(item => ({ ...item, percentualSim: 90, percentualNao: 10 }));
  const db = bancoC3(linhas);
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never));
  try {
    await cli.listTools();
    for (const modo of ["consenso", "volume"]) {
      const r = await cli.callTool({ name: "senado_ecidadania_consultas_analise", arguments: { modo, minimoVotos: 0 } });
      expect(r.isError).not.toBe(true);
      const s = r.structuredContent as { consultas: { id: number }[] };
      expect(s.consultas.map(c => c.id)).toEqual(modo === "volume" ? [21, 23] : []);
      for (const c of s.consultas) expect(c).toMatchObject({ percentualSim: null, percentualNao: null });
    }
  } finally { await cli.close(); db.close(); }
});

it("P06 respeita o percentual ausente da projeção mesmo com duas contagens", async () => {
  const linhas = linhasDeExemplo();
  linhas["consultas/consultas"] = [{ ...par(42, 90, 10, 100), percentualSim: null }];
  const db = bancoC3(linhas);
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: d1De(db) } as never));
  try {
    await cli.listTools();
    const volume = await cli.callTool({ name: "senado_ecidadania_consultas_analise", arguments: { modo: "volume" } });
    expect(volume.structuredContent).toMatchObject({ consultas: [{ id: 42, totalVotos: 100, percentualSim: null }] });
    const consenso = await cli.callTool({ name: "senado_ecidadania_consultas_analise", arguments: { modo: "consenso", minimoVotos: 0 } });
    expect(consenso.structuredContent).toMatchObject({ total: 0, consultas: [] });
  } finally { await cli.close(); db.close(); }
});

for (const copia of [true, false]) {
  it.each(["listar_consultas", "consultas_analise"])("P06 bloqueia o total inferior a uma parcela em %s, cópia=" + copia, async nome => {
    const payload = par(9, 15, 5, 10);
    const db = copia ? bancoC3(linhasDeExemplo(), [{ entidade: "consultas", id: 9, scrapedAt: GERADO_EM, payload }]) : null;
    vi.stubGlobal("fetch", async () => Response.json([{ id: 9, votosFavor: 15, votosContra: 5, totalVotos: 10 }]));
    const cli = await conectarComoCliente(createServer(db ? { ECIDADANIA_DB: d1De(db) } as never : {} as never));
    try {
      await cli.listTools();
      const r = await cli.callTool({ name: "senado_ecidadania_" + nome,
        arguments: nome === "listar_consultas" ? {} : { modo: "volume", minimoVotos: 0 } });
      expect(r).toMatchObject({ isError: true, structuredContent: { error: expect.stringMatching(/inconsistente/i), retryable: false } });
      expect(r.structuredContent).not.toHaveProperty("consultas");
    } finally { await cli.close(); db?.close(); }
  });
}

for (const via of ["projeção", "complemento", "destaques"]) {
  it.each(["consenso", "polarizada"])("P06 recusa a soma contraditória antes do corte em %s, " + via, async modo => {
    const dados = linhasDeExemplo();
    const ruim = { ...par(81, 15, 5, 10), percentualSim: 150, percentualNao: 50 };
    if (via === "projeção") dados["consultas/consultas"] = [ruim];
    const db = via === "destaques" ? null : bancoC3(dados, via === "complemento"
      ? [{ entidade: "consultas", id: ruim.id, scrapedAt: GERADO_EM, payload: ruim }] : []);
    vi.stubGlobal("fetch", async () => Response.json([{ id: 81, votosFavor: 15, votosContra: 5, totalVotos: 10 }]));
    const cli = await conectarComoCliente(createServer(db ? { ECIDADANIA_DB: d1De(db) } as never : {} as never));
    try {
      await cli.listTools();
      const chamar = (minimoVotos: number) => cli.callTool({
        name: "senado_ecidadania_consultas_analise", arguments: { modo, minimoVotos, pagina: 2 },
      });
      const r = await chamar(0);
      expect(r).toMatchObject({ isError: true, structuredContent: { error: expect.stringMatching(/inconsistente/i), retryable: false } });
      expect(r.structuredContent).not.toHaveProperty("consultas");
      expect((await chamar(1000)).isError).not.toBe(true);
    } finally { await cli.close(); db?.close(); }
  });
}
