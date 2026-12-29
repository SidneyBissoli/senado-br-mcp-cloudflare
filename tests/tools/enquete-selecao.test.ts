import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { bancoC3, d1De, GERADO_EM, linhasDeExemplo } from "../scraper/camada3-fixture.js";
import { buildConsultaResumo, buildIdeiaResumo } from "../../src/scraper/ecidadania.js";

afterEach(() => vi.unstubAllGlobals());
const criterios = { minimoParticipacao: 0, apenasEmTramitacao: false };
const consulta = (id: number, sim = 700) => ({ id, votosFavor: sim, votosContra: 1000 - sim });
const ideia = (id: number, apoiamentos = 1000) => ({ id, apoiamentos, habilitadaVotacao: true });
const tema = "senado_ecidadania_sugerir_tema_enquete";

async function sugerir(cs: unknown[], ideias: unknown[], filtro = {}, banco?: ReturnType<typeof bancoC3>) {
  vi.stubGlobal("fetch", async (url: string) => Response.json(String(url).endsWith("materia") ? cs : ideias));
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: banco && d1De(banco) } as never));
  try {
    await cli.listTools();
    const r = await cli.callTool({ name: tema, arguments: { criterios: filtro } });
    expect(r.isError).not.toBe(true);
    return r.structuredContent as Record<string, any>;
  } finally { await cli.close(); banco?.close(); }
}

it("P07 usa tipo e ID, inclusive se os números coincidem", async () => {
  const s = await sugerir([consulta(10)], [ideia(10)]);
  expect(s.sugestoes.map((x: any) => [x.tipo, x.id, x.url.split("/").at(-1)])).toEqual([
    ["consulta", 10, "visualizacaomateria?id=10"], ["ideia", 10, "visualizacaoideia?id=10"],
  ]);
});
it("P07 ordena empates como volume e apoios antes de limitar a dez", async () => {
  const ids = Array.from({ length: 12 }, (_, i) => i + 1);
  for (const ordem of [ids, [...ids].reverse()]) {
    const s = await sugerir([consulta(3), consulta(1)], ordem.map(id => ideia(id)));
    expect([s.totalAnalisados, s.totalQualificados, s.count]).toEqual([14, 14, 10]);
    expect(s.sugestoes.map((x: any) => x.id)).toEqual([1, 3, 12, 11, 10, 9, 8, 7, 6, 5]);
  }
});
it("P07 considera destaques depois da posição 100", async () => {
  const s = await sugerir([], Array.from({ length: 101 }, (_, i) => ideia(i + 1, i + 400)));
  expect([s.totalAnalisados, s.totalQualificados, s.sugestoes[0]?.id]).toEqual([101, 1, 101]);
});
it("P07 explicita a situação desconhecida e a unidade de cada contagem", async () => {
  const s = await sugerir([consulta(5)], [ideia(5), { id: 6, apoiamentos: 1500 }]);
  expect(s.totalAnalisados).toBe(2);
  expect(s.sugestoes[0]).toMatchObject({ status: null, origemResumo: "ao-vivo", metricas: { unidade: "votos" } });
  expect(s.sugestoes[1]).toMatchObject({ status: "aberta", metricas: { unidade: "apoios" } });
  expect(s.aviso).toMatch(/situação individual/);
});
it("P07 aplica >85 e diferença <20, inclusive com lados invertidos", async () => {
  const votos = [851, 850, 846, 600, 599, 500, 401, 400, 154, 150, 149];
  const cs = votos.map(x => consulta(x, x));
  const s = await sugerir(cs, []);
  expect(s.sugestoes.map((x: any) => x.id).sort((a: number, b: number) => a - b)).toEqual([150, 154, 400, 600, 846, 850]);
  expect((await sugerir(cs, [], { evitarConsenso: false })).totalQualificados).toBe(8);
  expect((await sugerir(cs, [], { evitarPolarizacao: false })).totalQualificados).toBe(9);
  expect((await sugerir(cs, [], { minimoParticipacao: 1001 })).count).toBe(0);
});
it("P07 exibe os dois percentuais e o índice sem ruído de ponto flutuante", async () => {
  const s = await sugerir([consulta(9, 846)], []);
  expect(s.sugestoes[0].metricas).toMatchObject({ percentualSim: 84.6, percentualNao: 15.4, polarizacao: 30.8 });
});
it("P07 exclui voto ausente da seleção", async () => {
  const s = await sugerir([{ id: 2, votosContra: 7 }], [{ id: 3 }], criterios);
  expect(s).toMatchObject({ totalAnalisados: 2, totalQualificados: 0, count: 0 });
  expect(s.aviso).toMatch(/ausente/i);
});
it("P07 considera o complemento de 84,6%, preserva a coleta e não inventa percentual da cópia", async () => {
  const l = linhasDeExemplo();
  l["consultas/consultas"][0].percentualSim = null;
  const payload = buildConsultaResumo({ id: 7, votosSim: 846, votosNao: 154, status: "aberta" });
  const s = await sugerir([], [], { minimoParticipacao: 50 }, bancoC3(l, [{ entidade: "consultas", id: 7, scrapedAt: GERADO_EM, payload }]));
  expect(s.baseDosTotais.consultas).toMatchObject({ analisados: 2, qualificados: 1 });
  expect(s.sugestoes[0]).toMatchObject({ id: 7, origemResumo: "corpus", coletadoEmResumo: GERADO_EM,
    metricas: { participacao: 1000, percentualSim: 84.6 } });
});
for (const origem of ["projeção", "extra", "corpus"]) {
  it("P07 separa zero ambíguo, zero publicado e ausência antes de contar e cortar na origem " + origem, async () => {
    const l = linhasDeExemplo();
    l["consultas/consultas"] = [l["consultas/consultas"][1]];
    const ids = Array.from({ length: 13 }, (_, i) => i + 1);
    const linhas = ids.map(id => ({ ...l["ideias/ideias"][1], id, apoios: id === 1 ? null : 0, origemResumo: "corpus",
      coletadoEmResumo: id === 13 ? "2026-10-17T23:59:59Z" : "2026-10-18T00:00:00Z" }));
    if (origem === "corpus") delete l["ideias/ideias"];
    else l["ideias/ideias"] = origem === "extra" ? linhas.slice(0, 12) : linhas;
    const extras = origem === "projeção" ? [] : linhas.slice(origem === "extra" ? 12 : 0);
    const s = await sugerir([], [], criterios, bancoC3(l, extras.map(x => ({ entidade: "ideias", id: x.id,
      scrapedAt: x.coletadoEmResumo, payload: buildIdeiaResumo({ id: x.id, titulo: "Tema", apoios: x.apoios, status: "aberta" }) }))));
    expect(s.baseDosTotais.ideias).toMatchObject({ analisados: 13, qualificados: 11 });
    expect(s.sugestoes.map((x: any) => x.id)).toEqual([12,11,10,9,8,7,6,5,4,3]);
    expect(s.aviso).toContain("18/10/2026");
    expect(s.sugestoes[0].motivo).not.toMatch(/popular/i);
  });
}

it("P07 compara as frações antes de arredondar inclusive no limite de 20 pontos", async () => {
  const fonte = [8501, 8500, 8499, 6000, 5999, 4001, 4000, 1500, 1499]
    .map(id => ({ id, votosFavor: id, votosContra: 10000 - id }));
  const s = await sugerir(fonte, []);
  expect(s.sugestoes.map((x: { id: number }) => x.id)).toEqual([1500, 4000, 6000, 8499, 8500]);
});

it("P07 recusa o total incoerente antes de selecionar sugestões", async () => {
  vi.stubGlobal("fetch", async (url: string) => Response.json(String(url).endsWith("materia")
    ? [{ ...consulta(1), totalVotos: 50 }] : [ideia(3)]));
  const cli = await conectarComoCliente(createServer({} as never));
  try {
    await cli.listTools();
    const r = await cli.callTool({ name: tema, arguments: { criterios } });
    expect(r).toMatchObject({ isError: true, structuredContent: { error: expect.stringMatching(/inconsistente/i), retryable: false } });
    expect(r.structuredContent).not.toHaveProperty("sugestoes");
  } finally { await cli.close(); }
});

it("recusa IDs repetidos na mesma origem de destaques", async () => {
  for (const repetidos of ["consultas", "ideias"]) {
    vi.stubGlobal("fetch", async (url: string) => Response.json(String(url).endsWith("materia")
      ? repetidos === "consultas" ? [consulta(1), consulta(1)] : [consulta(1)]
      : repetidos === "ideias" ? [ideia(1), ideia(1)] : [ideia(1)]));
    const cli = await conectarComoCliente(createServer({} as never));
    try {
      await cli.listTools();
      expect(await cli.callTool({ name: tema, arguments: {} })).toMatchObject({
        isError: true, structuredContent: { error: expect.stringMatching(/repetido/), retryable: false },
      });
    } finally { await cli.close(); }
  }
});

it("ignora contagens fracionárias ou textuais antes do corte e na contagem de qualificadas", async () => {
  const l = linhasDeExemplo();
  l["ideias/ideias"] = [500, 500.5, "??", -1].map((n, j) => ({
    ...l["ideias/ideias"][1], id: j + 1, apoios: n as number,
  }));
  for (const s of [
    await sugerir([], [], criterios, bancoC3(l)),
    await sugerir([], [ideia(1, 500), ideia(2, 500.5)], criterios),
  ]) {
    expect(s.baseDosTotais.ideias.qualificados).toBe(1);
    expect(s.sugestoes.filter((i: any) => i.tipo === "ideia").map((i: any) => i.id)).toEqual([1]);
    expect(s.aviso).toContain("inválidas");
  }
});
