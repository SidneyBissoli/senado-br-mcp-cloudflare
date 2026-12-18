// Atualização explícita via scripts/contract/retrato-openapi.ts. O teste nunca consulta a rede.
import { join } from "node:path";
import { afterAll, expect, it } from "vitest";
import { chamarTool, esquemasDasTools, fecharCliente } from "./support/chamar-tool.js";
import { parseServidor } from "../src/tools/servidores.js";
import { lerGravacao, reproduzirFetch } from "./support/gravacao.js";
import { modos } from "./support/modos-openapi.js";
import { lerRotasGravadas, resolver, validarRotas } from "./support/rotas-openapi.js";

afterAll(fecharCliente);

it("distingue caminhos literais de parâmetros, mesmo com sufixo e consulta", () => {
  expect(resolver("https://adm.senado.gov.br/adm-dadosabertos/api/v1/senadores/escritorios-apoio"))
    .toBe("adm /api/v1/senadores/escritorios-apoio");
  const base = "https://legis.senado.leg.br/dadosabertos/processo/";
  expect(resolver(base + "siglas.json?a=1")).toBe("legis /dadosabertos/processo/siglas");
  expect(resolver(base + "123.json")).toBe("legis /dadosabertos/processo/{id}");
  expect(resolver("https://legis.senado.leg.br/dadosabertos/comissao/lista/colegiados.json"))
    .toBe("legis /dadosabertos/comissao/lista/colegiados");
  expect(resolver("https://legis.senado.leg.br/dadosabertos/composicao/lista/blocos.json"))
    .toBe("legis /dadosabertos/composicao/lista/blocos");
});

it("confere as rotas gravadas e os modos anunciados com as operações GET ativas", async () => {
  const gravadas = lerRotasGravadas();
  for (const api of ["adm", "legis"]) {
    expect([...gravadas.keys()].some(chave => chave.startsWith(api + " "))).toBe(true);
  }
  expect(validarRotas(gravadas, modos, await esquemasDasTools())).toEqual([]);
});

it("rejeita uma rota descontinuada mesmo se o caminho ainda constar na OpenAPI", () => {
  const chave = resolver("https://legis.senado.leg.br/dadosabertos/senador/123/votacoes.json");
  expect(chave).toBe("legis /dadosabertos/senador/{codigo}/votacoes");
  const gravadas = new Map([[chave!, new Set(["lista"])]]);
  expect(validarRotas(gravadas, {}, new Map([["lista", {}]]))).toEqual([
    "GET inexistente ou descontinuado: " + chave,
  ]);
});

it("distingue outras fontes de um GET desconhecido em uma das APIs", () => {
  expect(resolver("https://example.org/dadosabertos/processo/123")).toBeUndefined();
  expect(() => resolver("https://adm.senado.gov.br/adm-dadosabertos/api/v1/inexistente")).toThrow("GET fora do retrato");
});

it("detecta referências a ferramentas e parâmetros removidos e modos inválidos", () => {
  const chave = "legis /dadosabertos/processo/assuntos";
  const esquemas = new Map([["lista", { tipo: { enum: ["ativo"] } }]]);
  const erros = validarRotas(new Map(), {
    [chave]: { ferramenta: "lista", parametros: { tipo: "removido", antigo: true } },
    "legis /dadosabertos/processo/classes": { ferramenta: "lista_antiga", parametros: { tipo: "ativo" } },
  }, esquemas);
  expect(erros).toEqual([
    chave + ": modo inválido em lista tipo=removido",
    chave + ": modo inválido em lista antigo=true",
    "legis /dadosabertos/processo/classes: ferramenta inexistente lista_antiga",
  ]);
});

// Só usamos respostas já gravadas. Os filtros locais podem mudar sem alterar a URL.
function gravacao(id: string) {
  const g = lerGravacao(join(process.cwd(), "tests/fixtures/tools", id));
  if (!g) throw new Error("Gravação ausente: " + id);
  return g;
}

async function reproduzir(id: string, filtrosLocais: Record<string, unknown> = {}) {
  const g = gravacao(id);
  const replay = reproduzirFetch(g.interacoes);
  try {
    const resposta = await chamarTool(g.tool, { ...g.args, ...filtrosLocais });
    expect(replay.naoGravados).toEqual([]);
    expect(replay.pendentes()).toEqual([]);
    expect(resposta.isError).toBe(false);
    return resposta.structured;
  } finally {
    replay.parar();
  }
}

it("preserva os detalhes aninhados no resultado da busca de licitações", async () => {
  const { licitacoes } = await reproduzir("licitacoes-limpeza");
  expect(licitacoes[0].detalhamentos).toContainEqual(expect.objectContaining({
    id: expect.anything(), descricao: expect.any(String), link: expect.any(String),
  }));
});

it("preserva a direção das cessões na lista de ativos antes dos filtros locais", () => {
  const { interacoes } = gravacao("servidores-subordinadas-sgm");
  const lista = interacoes.find(i => i.url.endsWith("/servidores/servidores/ativos"))?.json;
  if (!Array.isArray(lista)) throw new Error("Sem lista de ativos na gravação");
  const direcoes = new Set(lista.map(s => parseServidor(s).cedido?.tipo_cessao));
  expect(direcoes.has("para SF")).toBe(true);
  expect(direcoes.has("pelo SF")).toBe(true);
});

it("localiza a CCAI entre as mistas usando a lista geral de colegiados", async () => {
  const { comissoes } = await reproduzir("listar_comissoes-permanente", { tipo: "mista" });
  expect(comissoes).toContainEqual(expect.objectContaining({ sigla: "CCAI", codigo: 449 }));
});

it("expõe a pauta e o resultado de uma reunião específica", async () => {
  const reuniao = await reproduzir("reuniao_comissao-12078");
  expect(reuniao.urlPauta).toMatch(/^https?:/);
  expect(reuniao.urlResultado).toMatch(/^https?:/);
});

it("permite consultar as emendas de um ofício na listagem", async () => {
  const { oficios } = await reproduzir("orcamento_parlamentar-oficios-2023", { incluirEmendas: true });
  expect(oficios[0].id).toBeDefined();
  expect(oficios[0].emendas).toContainEqual(expect.objectContaining({ numero: expect.anything() }));
});
