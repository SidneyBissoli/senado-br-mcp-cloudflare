/**
 * Portão de TAMANHO, ao vivo (varredura de lacunas de 30/11/2026, padrão (b)): cada tool com o seu pior
 * caso plausível (`tests/support/casos-amplos.ts`) tem de responder abaixo de `LIMITE_RESPOSTA_CARACTERES`
 * — acima disso o cliente não recebe a resposta, e o modelo não consegue dizer nem quantos itens havia
 * (foi o que a avaliação de respostas pegou em `senado_discursos_plenario`). Roda no cron semanal com a
 * camada 2 (`npm run test:tools-live`), sem gravação: o tamanho é da fonte, que cresce.
 *
 * Tool que responde `isError` lança `Error` comum, e o `aoVivo` lê como fonte falhando (aviso). Passar
 * do limite é asserção: o remédio é página, filtro ou poda na tool.
 *
 * Portão de TETO (desde 3.33.0): o mesmo caso pedido com o `limite` MÁXIMO que a tool anuncia em
 * `tools/list` — o modelo pede o máximo quando quer "todos". Em 30/11/2026 vinte e duas tools passavam
 * de 80 mil assim (`senado_pessoal_tabelas` com 2000: 1,1 milhão de caracteres). Derivado do schema:
 * tool nova com `limite` entra sozinha, e teto subido sem medir reprova na semana.
 */

import assert from "node:assert/strict";
import { afterAll, describe } from "vitest";
import { suiteAoVivo } from "@sbissoli/mcp-live-source/vitest";
import { CASOS_AMPLOS, LIMITE_RESPOSTA_CARACTERES } from "../support/casos-amplos.js";
import { chamarTool, fecharCliente, limitesDasTools, pausaEntreCasos } from "../support/chamar-tool.js";

const { aoVivo } = suiteAoVivo({ retentativa: { tentativas: 1 } });

// Lido do `tools/list` antes de registrar os testes (sem rede: o servidor responde em memória).
const LIMITES = await limitesDasTools();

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

describe("Portão de teto — o pior caso pedido com o `limite` máximo também cabe no cliente", () => {
  for (const c of CASOS_AMPLOS) {
    const lim = LIMITES.get(c.tool);
    if (!lim) continue;
    const args = { ...(c.teto ?? c.args), limite: lim.maximo };
    aoVivo(
      `${c.tool} ${JSON.stringify(args)}`,
      async () => {
        await pausaEntreCasos();
        const r = await chamarTool(c.tool, args);
        assert.ok(
          r.texto.length < LIMITE_RESPOSTA_CARACTERES,
          `${c.tool} com limite=${lim.maximo}: ${r.texto.length} caracteres (limite ${LIMITE_RESPOSTA_CARACTERES}) — baixe o teto pelo tamanho por item`,
        );
      },
      { endpoint: `teto:${c.tool}`, timeout: 120_000 },
    );
  }
});
