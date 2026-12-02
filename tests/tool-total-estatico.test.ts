/**
 * Guarda de `total` em TODOS os modos — estática, lida no código-fonte das tools.
 *
 * A guarda do replay (tests/tools/tool-replay.test.ts) só vê o modo do caso gravado de cada tool:
 * medido em 01/12/2026, das tools com `limite`, 79 valores de modo/tipo/seção/status não têm caso
 * (ex.: `senado_ceaps` `modo=detalhe`, `senado_remuneracoes_servidores` `modo=detalhe`,
 * `senado_contratacao_detalhe` `secao=itens`). Gravar um caso por valor seria dezenas de gravações para
 * caminhos em grande parte iguais. Esta guarda lê o FONTE: todo objeto com `count` dentro do handler de
 * uma tool que anuncia `limite` (derivado de `tools/list`) tem de ter `total` — ou vir do paginador
 * comum por espalhamento (`...pagina`, `...paginar(…)`). Sem `total`, o modelo lê o tamanho da página
 * como a contagem. Objetos fora de handler (funções auxiliares) seguem a mesma regra, salvo as exceções
 * listadas com motivo; exceção que deixa de casar reprova.
 *
 * O scanner (recorte do objeto de cada `count:` pulando strings, templates e comentários) mora no
 * `@sbissoli/mcp-tool-tests` desde 02/12/2026; aqui ficam a regra deste servidor e as exceções.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { objetosSemTotal } from "@sbissoli/mcp-tool-tests";
import { fecharCliente, limitesDasTools } from "./support/chamar-tool.js";

const DIR = join(process.cwd(), "src", "tools");

/** Objetos com `count` e sem `total` FORA de handler, com o motivo. Chave: `arquivo:função`. */
const EXCECOES: Record<string, string> = {
  "comissoes.ts:montarReunioesComissao": "reuniões de uma comissão no período, lista inteira: a tool que a serve (`senado_reunioes_comissao`) não anuncia `limite`",
};

let comLimite = new Set<string>();
beforeAll(async () => {
  comLimite = new Set((await limitesDasTools()).keys());
});
afterAll(async () => {
  await fecharCliente();
});

describe("guarda estática de `total`", () => {
  const arquivos = readdirSync(DIR).filter((f) => f.endsWith(".ts"));
  const todos = arquivos.flatMap((f) => objetosSemTotal(f, readFileSync(join(DIR, f), "utf8")));

  it("tool que anuncia `limite`: todo objeto com `count` tem `total` (em qualquer modo)", () => {
    const furos = todos.filter((a) => a.tool && comLimite.has(a.tool)).map((a) => `${a.arquivo}:${a.linha} (${a.tool})`);
    expect(furos).toEqual([]);
  });

  it("fora de handler: `count` sem `total` só nas exceções com motivo", () => {
    const fora = todos.filter((a) => !a.tool).map((a) => `${a.arquivo}:${a.funcao}`);
    expect([...new Set(fora)].filter((k) => !(k in EXCECOES))).toEqual([]);
  });

  it("toda exceção ainda casa um objeto (exceção morta reprova)", () => {
    const fora = new Set(todos.filter((a) => !a.tool).map((a) => `${a.arquivo}:${a.funcao}`));
    expect(Object.keys(EXCECOES).filter((k) => !fora.has(k))).toEqual([]);
  });

  it("a guarda enxerga: objeto com `count` e sem `total` num handler com limite é achado", () => {
    const src = `export function registerX(server) {\n  server.tool(\n    "senado_x",\n    "d",\n    {},\n    async (params) => {\n      const s = "count: 1 // não conta";\n      return resultWithProvenance({ count: itens.length, itens, aviso: \`\${a ? "{" : "}"}\` }, prov);\n    },\n  );\n}\n`;
    expect(objetosSemTotal("x.ts", src)).toEqual([{ arquivo: "x.ts", linha: 8, tool: "senado_x", funcao: null }]);
    expect(objetosSemTotal("x.ts", src.replace("count: itens.length,", "total: n, count: itens.length,"))).toEqual([]);
    expect(objetosSemTotal("x.ts", src.replace("count: itens.length,", "...pagina, count: itens.length,"))).toEqual([]);
    expect(objetosSemTotal("x.ts", src.replace("count: itens.length,", "...(cond ? { total: 1 } : {}), count: itens.length,"))).toHaveLength(1);
  });
});
