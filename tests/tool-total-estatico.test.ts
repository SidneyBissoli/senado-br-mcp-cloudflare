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
 * O recorte do objeto é feito aqui: pula strings, templates e comentários e casa chaves — só o
 * necessário para achar o objeto de cada `count:`. O TypeScript 7.0.2 tem parser acessível do JS, mas
 * como API INSTÁVEL (`typescript/unstable/sync` + `unstable/ast`, um cliente que sobe o compilador
 * nativo); na 7.1 (beta em 20/10/2026) ela vira `typescript/sync` / `typescript/ast`. Trocar este
 * scanner pelo parser oficial quando a 7.1 sair estável (conferido em 01/12/2026).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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

/** Troca strings, templates e comentários por espaços (mesmo comprimento): sobra só o código. */
export function soCodigo(src: string): string {
  const out = src.split("");
  let i = 0;
  const apaga = (a: number, b: number) => {
    for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = " ";
  };
  const pilhaTemplate: number[] = []; // profundidade de chaves quando entrou num `${`
  let chaves = 0;
  const lerTemplate = (inicio: number): number => {
    // a partir do caractere após a crase; devolve o índice após a crase de fechamento, ou o de `${`
    let k = inicio;
    while (k < src.length) {
      if (src[k] === "\\") { k += 2; continue; }
      if (src[k] === "`") return k + 1;
      if (src[k] === "$" && src[k + 1] === "{") return -(k + 2); // entra em expressão
      k++;
    }
    return src.length;
  };
  while (i < src.length) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      const fim = src.indexOf("\n", i);
      const f = fim < 0 ? src.length : fim;
      apaga(i, f);
      i = f;
    } else if (c === "/" && d === "*") {
      const fim = src.indexOf("*/", i + 2);
      const f = fim < 0 ? src.length : fim + 2;
      apaga(i, f);
      i = f;
    } else if (c === '"' || c === "'") {
      let k = i + 1;
      while (k < src.length && src[k] !== c && src[k] !== "\n") k += src[k] === "\\" ? 2 : 1;
      apaga(i, k + 1);
      i = k + 1;
    } else if (c === "`") {
      const r = lerTemplate(i + 1);
      if (r >= 0) { apaga(i, r); i = r; }
      else { apaga(i, -r); pilhaTemplate.push(chaves); i = -r; }
    } else if (c === "}" && pilhaTemplate.length && pilhaTemplate[pilhaTemplate.length - 1] === chaves) {
      pilhaTemplate.pop();
      const r = lerTemplate(i + 1);
      if (r >= 0) { apaga(i, r); i = r; }
      else { apaga(i, -r); pilhaTemplate.push(chaves); i = -r; }
    } else {
      if (c === "{") chaves++;
      else if (c === "}") chaves--;
      i++;
    }
  }
  return out.join("");
}

/** Abre e fecha do objeto que contém a posição `p` (chave imediatamente envolvente). */
function objetoEm(cod: string, p: number): [number, number] {
  let prof = 0;
  let a = p;
  for (; a >= 0; a--) {
    if (cod[a] === "}") prof++;
    else if (cod[a] === "{") {
      if (prof === 0) break;
      prof--;
    }
  }
  prof = 0;
  let b = p;
  for (; b < cod.length; b++) {
    if (cod[b] === "{") prof++;
    else if (cod[b] === "}") {
      if (prof === 0) break;
      prof--;
    }
  }
  return [a, b];
}

/** Trechos do nível de cima do objeto (sem o conteúdo de objetos/chamadas aninhados). */
function nivelDeCima(cod: string, a: number, b: number): string {
  let prof = 0;
  let s = "";
  for (let k = a + 1; k < b; k++) {
    const c = cod[k];
    if ("{([".includes(c)) prof++;
    if (prof === 0) s += c;
    else if (prof === 1 && "{([".includes(c)) s += c; // marca a abertura, para ver `...ident(` / `...(`
    if (")]}".includes(c)) prof--;
  }
  return s;
}

interface Achado {
  arquivo: string;
  linha: number;
  tool: string | null;
  funcao: string | null;
}

/** Todo objeto com `count:` sem `total` no nível de cima nem espalhamento do paginador. */
export function objetosSemTotal(arquivo: string, src: string): Achado[] {
  const cod = soCodigo(src);
  // Onde começa cada registro de tool: `.tool(` seguido do nome.
  const registros: Array<{ pos: number; nome: string }> = [];
  for (const m of src.matchAll(/\.tool\(\s*\n?\s*"([a-z_]+)"/g)) registros.push({ pos: m.index!, nome: m[1] });
  const funcoes: Array<{ pos: number; nome: string }> = [];
  for (const m of cod.matchAll(/(?:^|\n)(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)|(?:^|\n)(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*=/g)) {
    funcoes.push({ pos: m.index!, nome: (m[1] ?? m[2])! });
  }
  const achados: Achado[] = [];
  for (const m of cod.matchAll(/[{,\s]count\s*:/g)) {
    const p = m.index! + m[0].indexOf("count");
    const [a, b] = objetoEm(cod, p);
    if (a < 0 || b >= cod.length) continue;
    const topo = nivelDeCima(cod, a, b);
    if (!/(?:^|[,{\s])count\s*:/.test(topo)) continue; // `count:` de um objeto aninhado
    if (/(?:^|[,{\s])total\s*[:,}]/.test(topo) || /(?:^|[,{\s])total\s*$/.test(topo)) continue;
    // Espalhamento do paginador: `...pagina`, `...pag`, `...paginar(`, `...cabecalhoDePagina(` etc.
    if (/\.\.\.\s*(pag[A-Za-z]*|cabecalho[A-Za-z]*|resumoDePagina[A-Za-z]*)\b/.test(topo)) continue;
    const reg = [...registros].reverse().find((r) => r.pos < p);
    // Registro "dono" só se o `count` estiver antes do próximo registro E dentro de uma função register*.
    const prox = registros.find((r) => r.pos > (reg?.pos ?? -1));
    const fun = [...funcoes].reverse().find((f) => f.pos < p);
    const dentroDeRegistro = !!reg && (!prox || p < prox.pos) && !!fun && /^register/.test(fun.nome) && reg.pos > fun.pos;
    achados.push({
      arquivo,
      linha: src.slice(0, p).split("\n").length,
      tool: dentroDeRegistro ? reg!.nome : null,
      funcao: dentroDeRegistro ? null : (fun?.nome ?? null),
    });
  }
  return achados;
}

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
