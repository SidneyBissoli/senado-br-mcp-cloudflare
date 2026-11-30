/**
 * Portão de TAMANHO, ao vivo (varredura de lacunas de 30/11/2026, padrão (b)): cada tool com o seu pior
 * caso plausível (`tests/support/casos-amplos.ts`) tem de responder abaixo de `LIMITE_RESPOSTA_CARACTERES`
 * — acima disso o cliente não recebe a resposta, e o modelo não consegue dizer nem quantos itens havia
 * (foi o que a avaliação de respostas pegou em `senado_discursos_plenario`). Roda no cron semanal com a
 * camada 2 (`npm run test:tools-live`), sem gravação: o tamanho é da fonte, que cresce.
 *
 * Tool que responde `isError` lança `Error` comum, e o `aoVivo` lê como fonte falhando (aviso). Passar
 * do limite é asserção: o remédio é página, filtro ou poda na tool.
 */

import assert from "node:assert/strict";
import { afterAll, describe } from "vitest";
import { suiteAoVivo } from "@sbissoli/mcp-live-source/vitest";
import { CASOS_AMPLOS, LIMITE_RESPOSTA_CARACTERES } from "../support/casos-amplos.js";
import { chamarTool, fecharCliente, pausaEntreCasos } from "../support/chamar-tool.js";

const { aoVivo } = suiteAoVivo({ retentativa: { tentativas: 1 } });

afterAll(async () => {
  await fecharCliente();
});

describe("Portão de tamanho — o pior caso plausível de cada tool cabe no cliente", () => {
  for (const c of CASOS_AMPLOS) {
    aoVivo(
      `${c.tool} ${JSON.stringify(c.args)}`,
      async () => {
        await pausaEntreCasos();
        const r = await chamarTool(c.tool, c.args);
        assert.ok(
          r.texto.length < LIMITE_RESPOSTA_CARACTERES,
          `${c.tool}: ${r.texto.length} caracteres (limite ${LIMITE_RESPOSTA_CARACTERES}${c.antes ? `; ${c.antes} antes da paginação` : ""})`,
        );
      },
      { endpoint: `tamanho:${c.tool}`, timeout: 120_000 },
    );
  }
});
