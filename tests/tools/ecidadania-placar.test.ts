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
