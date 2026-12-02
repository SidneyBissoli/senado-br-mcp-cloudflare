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
 *
 * As guardas são as do `@sbissoli/mcp-tool-tests` (`problemasDeCobertura`,
 * `problemasDeGravacao`, `limiteSemPaginador`); aqui só se diz quais tabelas e quais
 * exceções. Até 02/12/2026 este arquivo montava as checagens à mão.
 */

import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { limiteSemPaginador, problemasDeCobertura, problemasDeGravacao } from "@sbissoli/mcp-tool-tests";
import { ANSWER_QUESTIONS } from "../evals/answers.js";
import { FIXTURES } from "../evals/fixtures/queries.js";
import { fecharCliente, limitesDasTools, nomesDasTools, type LimiteDaTool } from "./support/chamar-tool.js";
import { TOOL_CASES } from "./support/tool-cases.js";
import { CASOS_AMPLOS } from "./support/casos-amplos.js";

let tools: string[] = [];
let limites = new Map<string, LimiteDaTool>();

beforeAll(async () => {
  tools = await nomesDasTools();
  limites = await limitesDasTools();
});

const SEM_PAGINA: Record<string, string> = {
  senado_estrutura_organizacional:
    "o organograma é um retrato embutido (820 unidades); a maior subárvore, a da Diretoria-Geral (295 unidades, " +
    "33 mil caracteres em 30/11/2026), cabe no teto de 500, e o aviso de corte manda consultar uma subunidade",
};

afterAll(async () => {
  await fecharCliente();
});

describe("Camada 1 — toda tool é coberta por todas as camadas", () => {
  it("casos (2+3), consultas de escolha (4a), perguntas de resposta (4b) e casos amplos cobrem toda tool", () => {
    expect(
      problemasDeCobertura(
        tools,
        [
          { onde: "tests/support/tool-cases.ts", cobre: TOOL_CASES.map((c) => c.tool), ids: TOOL_CASES.map((c) => c.id) },
          { onde: "evals/fixtures/queries.ts", cobre: FIXTURES.flatMap((f) => f.expectedTools), ids: FIXTURES.map((f) => f.id) },
          {
            onde: "evals/answers.ts",
            cobre: ANSWER_QUESTIONS.map((q) => q.tool),
            cita: ANSWER_QUESTIONS.flatMap((q) => [q.tool, ...(q.alsoOk ?? [])]),
            ids: ANSWER_QUESTIONS.map((q) => q.id),
          },
          { onde: "tests/support/casos-amplos.ts", cobre: CASOS_AMPLOS.map((c) => c.tool) },
        ],
        { minimoDeTools: 69 },
      ),
    ).toEqual([]);
  });

  it("camada 3: todo caso tem gravação da MESMA chamada, nenhuma órfã, nenhuma em .json E .json.gz", () => {
    expect(problemasDeGravacao({ casos: TOOL_CASES, pasta: join(process.cwd(), "tests", "fixtures", "tools") })).toEqual([]);
  });

  it("teto: toda tool com `limite` alcança o que o teto corta (pagina/offset/sequenciaInicio)", () => {
    const { semPagina, excecoesMortas } = limiteSemPaginador(limites, SEM_PAGINA);
    expect(semPagina, "tools com `limite` sem página — acrescente `pagina` (src/utils/paginar.ts)").toEqual([]);
    expect(excecoesMortas, "exceção vencida em SEM_PAGINA — apagar").toEqual([]);
  });
});
