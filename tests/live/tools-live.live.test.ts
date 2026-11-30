/**
 * Camada 2 das quatro: toda tool, pelo servidor de verdade (`createServer` do
 * canal stdio, como cliente MCP), contra as fontes REAIS, com o check de
 * CONTEÚDO do seu caso (`tests/support/tool-cases.ts`). Roda no cron semanal
 * (`contract-tests.yml`, runner do desktop no Brasil) via
 * `npm run test:tools-live`; fora do `npm test`.
 *
 * Leitura de um vermelho: o mesmo caso roda em `tests/tools/tool-replay.test.ts`
 * contra a resposta gravada. Reprodução verde + ao vivo vermelho = a FONTE
 * mudou (regravar com `npm run fixtures:record -- <id>` depois de entender a
 * mudança); reprodução vermelha = nosso código.
 *
 * Tool que responde `isError` chega aqui como `Error` comum (não asserção), e o
 * `aoVivo` lê isso como a fonte falhando — aviso, não vermelho; quem pega erro
 * nosso é a reprodução. Check que falha é asserção: defeito real ou mudança
 * real no dado.
 */

import { afterAll, describe } from "vitest";
import { suiteAoVivo } from "@sbissoli/mcp-live-source/vitest";
import { chamarTool, fecharCliente, pausaEntreCasos } from "../support/chamar-tool.js";
import { TOOL_CASES } from "../support/tool-cases.js";

const { aoVivo } = suiteAoVivo({ retentativa: { tentativas: 1 } });

afterAll(async () => {
  await fecharCliente();
});

describe("Camada 2 — toda tool, ao vivo, com conteúdo conferido", () => {
  for (const c of TOOL_CASES) {
    aoVivo(
      `${c.tool} — ${c.protege}`,
      async () => {
        await pausaEntreCasos();
        const r = await chamarTool(c.tool, c.args);
        c.check(r.structured, r.texto);
      },
      // A CEAPS de um ano (~10 MB) e a folha de um mês (~5,5 MB) vêm inteiras.
      { endpoint: c.id, timeout: 120_000 },
    );
  }
});
