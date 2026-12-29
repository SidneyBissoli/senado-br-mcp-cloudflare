import { afterEach, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { createServer } from "../../src/server.js";
import { buildConsultaDetalheResult } from "../../src/tools/ecidadania.js";
import { bancoC3, d1De, GERADO_EM, linhasDeExemplo } from "../scraper/camada3-fixture.js";

afterEach(() => vi.unstubAllGlobals());

const placarInvalido = { votosSim: 3, votosNao: 2, totalVotos: 6 };
const inconsistente = {
  isError: true,
  structuredContent: {
    error: expect.stringMatching(/contagem de votos inconsistente/i),
    retryable: false,
    hint: expect.stringMatching(/apuração/),
  },
};

async function cliente(db?: ReturnType<typeof bancoC3>, toolProfile: "full" | "openai-app" = "full") {
  const cli = await conectarComoCliente(createServer({ ECIDADANIA_DB: db && d1De(db) } as never, undefined, { toolProfile }));
  const { tools } = await cli.listTools();
  return {
    tools,
    chamar: (nome: string, args: Record<string, unknown> = {}) =>
      cli.callTool({ name: "senado_ecidadania_" + nome, arguments: args }),
    async fechar() { await cli.close(); db?.close(); },
  };
}

for (const perfil of ["full", "openai-app"] as const) {
  it(perfil + " recusa 3 + 2 = 6 na consulta, lista e análise antes da publicação", async () => {
    const linhas = linhasDeExemplo();
    Object.assign(linhas["consultas/consultas"][0], placarInvalido);
    const c = await cliente(bancoC3(linhas), perfil);
    try {
      for (const [nome, args] of [
        ["obter_consulta", { id: 5000 }],
        ["listar_consultas", {}],
        ["consultas_analise", { modo: "volume" }],
      ] as const) {
        const r = await c.chamar(nome, args);
        expect(r).toMatchObject(inconsistente);
        expect(r.structuredContent).not.toHaveProperty("consultas");
        expect(r.structuredContent).not.toHaveProperty("totalVotos");
      }
    } finally { await c.fechar(); }
  });

  it(perfil + " anuncia a chave de ordenação da proposta e distingue o campo devolvido", async () => {
    const c = await cliente(bancoC3(linhasDeExemplo()), perfil);
    try {
      const tool = c.tools.find(t => t.name === "senado_ecidadania_listar_ideias");
      expect(tool?.description).toContain('"ordenarPor":"data"');
      expect(tool?.inputSchema.properties).toMatchObject({
        ordenarPor: { enum: expect.arrayContaining(["data"]), description: expect.stringContaining("dataProposta") },
        limite: { maximum: 100 },
      });
      const r = await c.chamar("listar_ideias", { ordenarPor: "data", ordem: "desc", limite: 3 });
      expect(r.structuredContent).toMatchObject({
        ordenacao: { campo: "dataProposta" },
        avisoDatas: expect.stringContaining('ordenarPor="data"'),
      });
    } finally { await c.fechar(); }
  });
}

it("não publica totais contraditórios nem nos destaques ao vivo", async () => {
  vi.stubGlobal("fetch", async () => Response.json([{ id: 5000, votosFavor: "3", votosContra: "2", totalVotos: "6" }]));
  const c = await cliente();
  try {
    expect(await c.chamar("listar_consultas")).toMatchObject(inconsistente);
  } finally { await c.fechar(); }
});

it("distingue total nulo, zero e placar incompleto de contradições", () => {
  for (const dados of [
    { votosSim: 3, votosNao: 2, totalVotos: null },
    { votosSim: null, votosNao: 2, totalVotos: 6 },
    { votosSim: 0, votosNao: 0, totalVotos: 0 },
  ]) {
    expect(buildConsultaDetalheResult(dados)).toMatchObject({ ...dados, percentualSim: null, percentualNao: null });
  }
  for (const dados of [
    placarInvalido,
    { votosSim: 3, votosNao: null, totalVotos: 2 },
    { votosSim: -1, votosNao: 2, totalVotos: 1 },
    { votosSim: "3", votosNao: 2, totalVotos: 5 },
  ]) expect(() => buildConsultaDetalheResult(dados)).toThrow(/inconsistente/);
});

it("explica a busca por código em texto ou inteiro seguro e confere o histórico no corpus e na projeção", async () => {
  const linhas = linhasDeExemplo();
  Object.assign(linhas["consultas_votos/materias"][0], placarInvalido);
  const c = await cliente(bancoC3(linhas, [{
    entidade: "consultas_votos", id: 79, scrapedAt: GERADO_EM, payload: { id: 79, ...placarInvalido, votosPorUf: {} },
  }]));
  try {
    const tool = c.tools.find(t => t.name === "senado_ecidadania_consultas_votos");
    expect(tool?.description).toContain('{"materia":"134775","uf":"DF","limite":1}');
    expect(tool?.inputSchema.properties).toMatchObject({
      materia: { anyOf: [{ type: "string" }, { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER }] },
      limite: { minimum: 1, maximum: 100 }, uf: { minLength: 2, maxLength: 2 },
    });
    expect(tool?.inputSchema.properties).not.toHaveProperty("codigoMateria");
    for (const materia of ["77", "79"]) {
      const r = await c.chamar("consultas_votos", { materia });
      expect(r).toMatchObject(inconsistente);
      expect(r.structuredContent).toMatchObject({ error: expect.stringMatching(/soma de votosSim/) });
    }
  } finally { await c.fechar(); }
});

it.each([
  { votosSim: 14, votosNao: 6 }, // A soma nacional fecha, mas as UFs têm 15 SIM.
  { votosSim: 16, votosNao: null }, // Só os 5 NÃO das UFs já ultrapassam o saldo de 4.
])("rejeita parcelas regionais incompatíveis com o placar nacional %j", async (nacional) => {
  const linhas = linhasDeExemplo();
  Object.assign(linhas["consultas_votos/materias"][0], nacional);
  const c = await cliente(bancoC3(linhas));
  try {
    for (const args of [{ materia: "77" }, { uf: "SP" }]) {
      const r = await c.chamar("consultas_votos", args);
      expect(r).toMatchObject(inconsistente);
      expect(r.structuredContent).toMatchObject({ error: expect.stringMatching(/UFs/) });
    }
  } finally { await c.fechar(); }
});

it("não arredonda um total estadual fora do intervalo de inteiros seguros", async () => {
  const c = await cliente(bancoC3(linhasDeExemplo(), [{
    entidade: "consultas_votos", id: 79, scrapedAt: GERADO_EM,
    payload: { id: 79, votosSim: null, votosNao: null, totalVotos: null, votosPorUf: { DF: { sim: Number.MAX_SAFE_INTEGER, nao: 2 } } },
  }]));
  try {
    expect(await c.chamar("consultas_votos", { materia: "79", uf: "DF" })).toMatchObject(inconsistente);
  } finally { await c.fechar(); }
});

it("aceita UF parcial, sem exigir igualdade com o país nem completar o placar ausente", async () => {
  const linhas = linhasDeExemplo();
  linhas["consultas_votos/votos-uf"] = linhas["consultas_votos/votos-uf"].filter(v => v.codigo !== 77 || v.uf === "SP");
  Object.assign(linhas["consultas_votos/materias"][1], { votosNao: null, totalVotos: null });
  const c = await cliente(bancoC3(linhas, [{
    entidade: "consultas_votos", id: 79, scrapedAt: GERADO_EM,
    payload: { id: 79, votosSim: 2, votosNao: null, totalVotos: null, votosPorUf: { DF: { sim: 2, nao: null } } },
  }]));
  try {
    const votos = async (materia: string, uf: string) =>
      (await c.chamar("consultas_votos", { materia, uf, ordenarPor: "sim" })).structuredContent;
    expect(await votos("77", "SP")).toMatchObject({ consultas: [{ totalVotos: 20, recorteUf: { totalVotos: 12 } }] });
    expect(await votos("78", "RJ")).toMatchObject({ consultas: [{ totalVotos: null, recorteUf: { totalVotos: 2 } }] });
    expect(await votos("79", "DF")).toMatchObject({ consultas: [{ totalVotos: null, recorteUf: { votosSim: 2, votosNao: null, totalVotos: null } }] });
  } finally { await c.fechar(); }
});

const siglas = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");

it("reconcilia as 27 UFs uma vez na edição da matéria, inclusive com recorte, sem ampliar os rankings", async () => {
  const linhas = linhasDeExemplo();
  const m = linhas["consultas_votos/materias"][0];
  Object.assign(m, { codigo: 134775, votosSim: 12094, votosNao: 67, totalVotos: 12161, referencePeriod: "2026-12-27",
    coletadoEm: "2026-12-28T10:00:00.000Z" });
  // Distribuição fictícia com os totais do caso de referência, inclusive no DF.
  const atuais = siglas.map(uf => ({
    codigo: 134775, uf, sim: uf === "DF" ? 625 : uf === "SP" ? 11469 : 0,
    nao: uf === "DF" ? 5 : uf === "SP" ? 62 : 0, desde: m.coletadoEm, ate: m.coletadoEm, leituras: 1, origem: "csv",
  }));
  const df = atuais.find(l => l.uf === "DF")!;
  linhas["consultas_votos/votos-uf"] = [
    ...atuais, { ...df, sim: 1, desde: GERADO_EM },
    { ...df, sim: 2, desde: "2026-10-01T00:00:00.000Z", ate: GERADO_EM },
  ];
  const c = await cliente(bancoC3(linhas));
  try {
    for (const args of [{ materia: 134775, uf: "DF" }, { materia: "00134775" }]) {
      const r = await c.chamar("consultas_votos", args);
      expect(r.structuredContent).toMatchObject({
        consultas: [{
          ...(args.uf && { recorteUf: { totalVotos: 630 } }),
          reconciliacaoUf: {
            situacao: "confere", quantidadeUfs: 27, ufsPresentes: siglas, codigosAdicionais: [],
            somaUfs: { sim: 12094, nao: 67, total: 12161 }, diferencaNacionalMenosUfs: { sim: 0, nao: 0, total: 0 },
            origemNacional: expect.stringContaining("CSV Arquimedes"), aviso: expect.stringContaining("não identifica votos sem UF"),
          },
        }],
      });
    }
    for (const args of [{ limite: 1 }, { materia: "PLS 1/" }]) {
      const r = await c.chamar("consultas_votos", args);
      expect(r.structuredContent).toMatchObject({ consultas: [{ id: 134775 }] });
      expect(r.structuredContent).not.toHaveProperty("consultas.0.reconciliacaoUf");
    }
  } finally { await c.fechar(); }
});

it("separa N/INF e ZZ, exige siglas oficiais e distingue divergência de contagens e datas incompletas", async () => {
  const zero = { sim: 0, nao: 0 };
  const ufs = Object.fromEntries(siglas.map(uf => [uf, zero]));
  const extras = { "N/INF": { sim: 4, nao: 2 }, ZZ: { sim: 1, nao: 0 } };
  const base = { votosSim: 5, votosNao: 2, totalVotos: 7, referencePeriod: "2026-12-27" };
  const casos = [
    { votosPorUf: { ...ufs, ...extras } },
    { votosPorUf: ufs },
    { votosPorUf: { ...ufs, DF: undefined, ZZ: zero } }, // 27 chaves, só 26 oficiais
    { votosPorUf: { DF: zero } },
    { votosPorUf: { ...ufs, AC: { sim: null, nao: 0 } } },
    { votosPorUf: ufs, referencePeriod: null },
    { votosPorUf: ufs, referencePeriod: "2026-02-30" },
    { votosPorUf: { ...ufs, DF: { sim: 90, nao: 0, referencePeriod: "2026-12-26" } } },
    { votosPorUf: ufs, votosNao: null },
    { votosPorUf: { ...ufs, ZZ: { sim: 1, nao: null } } },
  ];
  const c = await cliente(bancoC3(linhasDeExemplo(), casos.map((caso, i) => ({
    entidade: "consultas_votos", id: 100 + i, scrapedAt: GERADO_EM, payload: { id: 100 + i, ...base, ...caso },
  }))));
  try {
    for (const [i, caso] of casos.entries()) {
      const r = await c.chamar("consultas_votos", { materia: 100 + i });
      const esperado = i < 2 ? {
        situacao: i === 0 ? "confere" : "divergente", quantidadeUfs: 27,
        somaUfs: { ...zero, total: 0 }, diferencaNacionalMenosUfs: { sim: 5, nao: 2, total: 7 },
        codigosAdicionais: i === 0 ? [{ codigo: "N/INF", ...extras["N/INF"] }, { codigo: "ZZ", ...extras.ZZ }] : [],
      } : {
        situacao: "inconclusiva", somaUfs: null, diferencaNacionalMenosUfs: null,
        quantidadeUfs: i === 2 ? 26 : i === 3 ? 1 : 27,
      };
      expect(r.structuredContent, JSON.stringify(caso)).toMatchObject({ consultas: [{ reconciliacaoUf: esperado }] });
    }
  } finally { await c.fechar(); }
});
