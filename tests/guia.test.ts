import { describe, expect, it } from "vitest";
import { Validator, type Schema } from "@cfworker/json-schema";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { buildGuia } from "../src/resources.js";
import { createServer } from "../src/server.js";
import type { Env } from "../src/types.js";
import { captura, fonteLocal } from "./support/fonte-local.js";

const gravacoes = {
  resultado_plenario: "resultado_plenario-mes-20261201",
  listar_comissoes: "listar_comissoes-permanente",
  reunioes_comissao: "reuniao_comissao-cma-20261221",
  buscar_materias: "buscar_materias-pec-45-2019",
  obter_materia: "obter_materia-158930",
  ceaps: "ceaps-2023-por-tipo",
  ecidadania_listar_consultas: "ecidadania_listar_consultas-aberta",
  votacao_comissao: "votacao_comissao-ccj-2023-11",
  buscar_legislacao: "buscar_legislacao-lei-14133-2021",
  obter_legislacao: "obter_legislacao-33382036",
};

describe.each(["full", "openai-app"] as const)("Guia por intenção em %s", perfil => {
  const { chamar } = fonteLocal(perfil);
  const guia = buildGuia(perfil);
  const exemplos = [...guia.matchAll(/`senado_([a-z_]+)` `({[^\n`]+})`/g)]
    .map(([, nome, json]) => ({ nome, args: JSON.parse(json) }));

  it("publica a cobertura no guia existente e orienta somente operações do perfil", async () => {
    const c = await conectarComoCliente(createServer({} as Env, undefined, { toolProfile: perfil }));
    try {
      const uri = "senado://guia";
      const recursos = (await c.listResources()).resources.map(r => r.uri);
      expect(recursos).toContain(uri);
      expect(recursos).not.toContain("senado://cobertura");
      expect((await c.readResource({ uri })).contents).toEqual([{ uri, mimeType: "text/markdown", text: guia }]);
      const catalogo = new Map((await c.listTools()).tools.map(t => [t.name, t.inputSchema]));
      for (const nome of guia.match(/senado_[a-z_]+/g) ?? []) expect(catalogo.has(nome), nome).toBe(true);
      for (const termo of ["Cobertura por intenção", "último turno", "CMA", "diasNaoLidos", "autoriaIniciativa",
        "autoriaDocumento", "argumentosDetalhe", "limiteGrupos", "Recusa do termo"]) expect(guia).toContain(termo);
      for (const nome of ["senado_votacao_comissao", "senado_buscar_legislacao", "senado_obter_legislacao",
        "senado_tabelas_processo", "senado_discursos_plenario", "senado_ecidadania_consultas_votos"]) {
        expect(guia.includes(nome)).toBe(perfil === "full");
      }
      expect(guia.includes("Sem equivalente neste perfil")).toBe(perfil === "openai-app");
      expect(exemplos).toHaveLength(perfil === "full" ? 10 : 7);
      for (const { nome, args } of exemplos) {
        const schema = catalogo.get("senado_" + nome) as Schema;
        expect(new Validator(schema, "2020-12").validate(args).valid, nome).toBe(true);
      }
    } finally { await c.close(); }
  });

  it("executa cada exemplo publicado e confere a passagem da busca ao detalhe", async () => {
    const resultados = new Map<string, Awaited<ReturnType<typeof chamar>>>();
    for (const { nome, args } of exemplos) {
      const { interacoes } = captura(gravacoes[nome as keyof typeof gravacoes]);
      resultados.set(nome, await chamar(nome, args, url => {
        const resposta = interacoes.find(i => i.url === url.href);
        if (!resposta) throw new Error("Requisição fora da gravação de " + nome);
        return resposta.json;
      }));
    }
    const r = (nome: string) => resultados.get(nome)!;
    const detalhe = (nome: string) => exemplos.find(e => e.nome === nome)!.args;
    expect(r("resultado_plenario").sessoesSemItensOmitidas).toBeGreaterThan(0);
    expect(r("listar_comissoes").comissoes).toContainEqual(expect.objectContaining({ sigla: "CMA", casa: "SF" }));
    expect(r("reunioes_comissao")).toMatchObject({ count: 0, reunioes: [] });
    expect(r("buscar_materias").argumentosDetalhe).toEqual(detalhe("obter_materia"));
    expect(r("obter_materia")).toMatchObject({ identificacao: "PEC 45/2019", autoriaIniciativa: [expect.objectContaining({
      autor: expect.stringContaining("Baleia Rossi"),
    })], autoriaDocumento: [expect.objectContaining({ autor: "Câmara dos Deputados" })] });
    expect(r("ceaps").grupos).toHaveLength(3);
    expect(r("ceaps").periodoReferencia).toBe("2023-01");
    expect(r("ecidadania_listar_consultas").consultas.length).toBeGreaterThan(0);
    if (perfil === "full") {
      expect(r("votacao_comissao").votacoes).toContainEqual(expect.objectContaining({
        codigoReuniao: 12078, codigo: "35443", totalSim: 10, totalNao: 16, totalAbstencao: 0,
      }));
      expect(r("buscar_legislacao").argumentosDetalhe).toEqual(detalhe("obter_legislacao"));
      expect(r("obter_legislacao")).toMatchObject({
        tipo: "LEI-n", codigo: "33382036", numero: "14133", ano: "2021", data: "2021-04-01",
      });
    }
  });
});
