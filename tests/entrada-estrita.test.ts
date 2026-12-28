import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { z } from "zod";
import { createServer } from "../src/server.js";
import { entradaEstrita } from "../src/utils/entrada-estrita.js";
import type { Env } from "../src/types.js";

// As 11 tentativas do parecer de 28/12 repetiram o limite de votações e o
// parâmetro extra da lista de comissões. Os demais valores aqui são controles.
const casos: [string, Record<string, unknown>, RegExp][] = [
  ["discursos_plenario", { dataInicio: "20231108", dataFim: "20231108", limite: 100 }, /limite.*35.*filtros/],
  ["ecidadania_consultas_votos", { codigoMateria: 999999 }, /codigoMateria.*materia.*texto/],
  ["ecidadania_consultas_votos", { materia: 1.5 }, /materia.*texto ou inteiro positivo/],
  ["obter_legislacao", { codigo: null }, /buscar_legislacao.*codigo.*33382036/],
  ["obter_materia", { idProcesso: 999999 }, /codigoMateria.*idProcesso/],
  ["resultado_veto", { veto: "conteudo_privado" }, /numero.*ano.*senado_vetos.*12985/],
  ["requerimentos_cpi", { siglaCpi: "CPIVD", tamanho: 100 }, /tamanho.*30.*pagina.*0/],
  ["reunioes_comissao", { sigla: "CMA", dataInicio: "conteudo_privado" }, /dataInicio.*AAAAMMDD.*AAAA-MM-DD/],
  ["ecidadania_listar_ideias", { ordenarPor: "dataProposta" }, /ordenarPor=data\b/],
  ["votacao_comissao", { siglaComissao: "CCJ", limite: 80 }, /limite.*25.*filtros/],
  ["listar_comissoes", { limite: 10 }, /Retire limite.*tipo.*casa/],
  ["search_processos", { palavraChave: "conteudo_privado" }, /palavraChave.*senado_buscar_materias/],
  ["senador_historico", { codigoSenador: 1, tipo: "conteudo_privado" }, /tipo.*licencas.*comissoes.*filiacoes.*profissoes/],
  ["vetos", { ano: 2019, limite: 81 }, /limite.*80.*filtros/],
  ["reunioes_comissao", { sigla: "CMA", limite: 10 }, /Retire limite.*sigla.*dataInicio.*dataFim/],
];

for (const toolProfile of ["full", "openai-app"] as const) describe("Orientação antes do callback em " + toolProfile, () => {
  let cliente: Awaited<ReturnType<typeof conectarComoCliente>>;
  const gravados = new Map<string, number>();
  beforeAll(async () => {
    vi.stubGlobal("fetch", vi.fn(() => { throw Error("A entrada inválida chegou à fonte"); }));
    cliente = await conectarComoCliente(createServer({} as Env, undefined, { toolProfile, gravados }));
    await cliente.listTools();
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    await cliente.close();
  });

  async function recusar(op: string, args: Record<string, unknown>) {
    const r = await cliente.callTool({ name: "senado_" + op, arguments: args });
    expect(r.isError).toBe(true);
    expect(r.structuredContent).toBeUndefined();
    expect(gravados.size).toBe(0);
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify(r)).not.toMatch(/conteudo_privado|999999|texto_livre/);
    const texto = r.content[0];
    if (texto.type !== "text") throw Error("Recusa sem texto");
    expect(texto.text.length).toBeLessThan(400);
    return texto.text;
  }

  const noPerfil = toolProfile === "full" ? casos :
    casos.filter(([op]) => ["obter_materia", "ecidadania_listar_ideias", "listar_comissoes", "reunioes_comissao"].includes(op));
  it.each(noPerfil)("orienta a correção de %s sem executar a consulta", async (op, args, mensagem) => {
    expect(await recusar(op, args)).toMatch(mensagem);
  });

  it("recusa nomes livres, sem ecoá-los mesmo junto a outro erro", async () => {
    const desconhecido = { ["texto_livre\n" + "x".repeat(500)]: "conteudo_privado" };
    expect(await recusar("listar_comissoes", desconhecido)).toContain("tipo");
    expect(await recusar("reunioes_comissao", { ...desconhecido, sigla: 999999 })).toContain("sigla");
  });
});

it("mantém o esquema publicado, os padrões e as transformações da entrada estrita", async () => {
  const campos = { sigla: z.string().trim(), limite: z.number().int().min(1).max(25).default(20) };
  const original = z.object(campos).strict()["~standard"];
  const adaptado = entradaEstrita("exemplo", campos)["~standard"];
  const alvo = { target: "draft-2020-12" } as const;
  expect(adaptado.jsonSchema.input(alvo)).toEqual(original.jsonSchema.input(alvo));
  expect(await adaptado.validate({ sigla: " CMA " })).toEqual({ value: { sigla: "CMA", limite: 20 } });
  const invalido = await adaptado.validate({ sigla: "CMA", limite: "20" });
  expect(invalido.issues?.[0].message).toContain("número");
});
