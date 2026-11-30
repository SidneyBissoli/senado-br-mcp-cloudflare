/**
 * Camada 1 das quatro — o GUARDA DE COBERTURA (ordem do dono de 29/11/2026).
 * Até a 3.27.0 o smoke de deploy não chamava nenhuma das 69 tools, e os
 * defeitos que não levantam erro só apareciam em varredura manual. Este teste
 * torna impossível fazer merge de tool sem teste. Tudo é derivado do que o
 * servidor ANUNCIA em `tools/list` (perfil `full`), nunca de lista mantida à
 * mão — então uma tool nova reprova aqui até ter:
 *
 *  1. um caso com conteúdo conferido em `tests/support/tool-cases.ts`
 *     (rodado ao vivo pela camada 2 e reproduzido pela camada 3);
 *  2. uma gravação para CADA caso, com os mesmos args
 *     (`tests/fixtures/tools/<id>.json[.gz]`, por `npm run fixtures:record`);
 *  3. uma consulta de escolha de tool (`evals/fixtures/queries.ts`, 4a);
 *  4. uma pergunta de avaliação de resposta (`evals/answers.ts`, 4b);
 *  5. um caso AMPLO (pior caso plausível) no portão de tamanho (`tests/support/casos-amplos.ts`);
 *  6. se anuncia `limite`, um parâmetro que alcance o que o teto corta (`pagina`, `offset` ou
 *     `sequenciaInicio`) — teto sem página deixa dado inalcançável (varredura de 30/11/2026).
 *
 * O caminho inverso também é guardado: caso, gravação ou pergunta que cita
 * tool que não existe mais é erro, para as tabelas não apodrecerem caladas.
 */

import { readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ANSWER_QUESTIONS } from "../evals/answers.js";
import { FIXTURES } from "../evals/fixtures/queries.js";
import { fecharCliente, limitesDasTools, nomesDasTools, type LimiteDaTool } from "./support/chamar-tool.js";
import { lerGravacao } from "./support/gravacao.js";
import { TOOL_CASES } from "./support/tool-cases.js";
import { CASOS_AMPLOS } from "./support/casos-amplos.js";

const DIR = join(process.cwd(), "tests", "fixtures", "tools");

let tools: string[] = [];
let limites = new Map<string, LimiteDaTool>();

beforeAll(async () => {
  tools = await nomesDasTools();
  limites = await limitesDasTools();
});

/** Tools com `limite` e SEM página, cada uma com o motivo medido. Exceção que deixa de valer reprova. */
const SEM_PAGINA: Record<string, string> = {
  senado_estrutura_organizacional:
    "o organograma é um retrato embutido (820 unidades); a maior subárvore, a da Diretoria-Geral (295 unidades, " +
    "33 mil caracteres em 30/11/2026), cabe no teto de 500, e o aviso de corte manda consultar uma subunidade",
};

afterAll(async () => {
  await fecharCliente();
});

const faltando = (cobertas: Iterable<string>): string[] => {
  const set = new Set(cobertas);
  return tools.filter((t) => !set.has(t));
};
const inexistentes = (citadas: Iterable<string>): string[] => [...new Set(citadas)].filter((n) => !tools.includes(n));

describe("Camada 1 — toda tool é coberta por todas as camadas", () => {
  it("o registro não está vazio (o guarda passaria no vazio)", () => {
    expect(tools.length).toBeGreaterThanOrEqual(69);
  });

  it("camadas 2+3: toda tool tem um caso com conteúdo conferido", () => {
    expect(faltando(TOOL_CASES.map((c) => c.tool)), "tools sem caso em tests/support/tool-cases.ts").toEqual([]);
  });

  it("os casos citam só tools registradas e têm ids únicos", () => {
    expect(inexistentes(TOOL_CASES.map((c) => c.tool))).toEqual([]);
    const ids = TOOL_CASES.map((c) => c.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it("camada 3: todo caso tem gravação da MESMA chamada, e nenhuma gravação está órfã", () => {
    const problemas: string[] = [];
    for (const c of TOOL_CASES) {
      const g = lerGravacao(join(DIR, c.id));
      if (!g) {
        problemas.push(`${c.id}: sem gravação — npm run fixtures:record -- ${c.id}`);
        continue;
      }
      if (g.tool !== c.tool || JSON.stringify(g.args) !== JSON.stringify(c.args)) {
        problemas.push(`${c.id}: gravado para ${g.tool} ${JSON.stringify(g.args)} — o caso mudou, regravar`);
      }
    }
    const ids = new Set(TOOL_CASES.map((c) => c.id));
    const arquivos = readdirSync(DIR);
    for (const f of arquivos) {
      const id = f.replace(/\.json(\.gz)?$/, "");
      if (!ids.has(id)) problemas.push(`${f}: gravação sem caso — apagar`);
    }
    const bases = arquivos.map((f) => f.replace(/\.json(\.gz)?$/, ""));
    for (const b of new Set(bases)) {
      if (bases.filter((x) => x === b).length > 1) problemas.push(`${b}: gravado em .json E .json.gz — apagar o velho`);
    }
    expect(problemas).toEqual([]);
  });

  it("portão de tamanho: toda tool tem um caso amplo (pior caso plausível), e nenhum cita tool inexistente", () => {
    expect(faltando(CASOS_AMPLOS.map((c) => c.tool)), "tools sem caso em tests/support/casos-amplos.ts").toEqual([]);
    expect(inexistentes(CASOS_AMPLOS.map((c) => c.tool))).toEqual([]);
  });

  it("teto: toda tool com `limite` alcança o que o teto corta (pagina/offset/sequenciaInicio)", () => {
    const sem = [...limites].filter(([, l]) => !l.paginador).map(([n]) => n);
    expect(sem.filter((n) => !(n in SEM_PAGINA)), "tools com `limite` sem página — acrescente `pagina` (src/utils/paginar.ts)").toEqual([]);
    expect(Object.keys(SEM_PAGINA).filter((n) => !sem.includes(n)), "exceção vencida em SEM_PAGINA — apagar").toEqual([]);
  });

  it("camada 4a: toda tool é a escolha esperada de alguma consulta", () => {
    expect(faltando(FIXTURES.flatMap((f) => f.expectedTools)), "tools ausentes de evals/fixtures/queries.ts").toEqual([]);
  });

  it("camada 4b: toda tool tem pergunta de avaliação de resposta, e as perguntas citam tools reais", () => {
    expect(faltando(ANSWER_QUESTIONS.map((q) => q.tool)), "tools sem pergunta em evals/answers.ts").toEqual([]);
    expect(inexistentes(ANSWER_QUESTIONS.flatMap((q) => [q.tool, ...(q.alsoOk ?? [])]))).toEqual([]);
    const ids = ANSWER_QUESTIONS.map((q) => q.id);
    expect(ids.length).toBe(new Set(ids).size);
  });
});
