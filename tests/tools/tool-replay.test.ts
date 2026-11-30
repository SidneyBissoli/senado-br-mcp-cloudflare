/**
 * Camada 3 das quatro: cada caso de `tests/support/tool-cases.ts` roda dentro
 * do `npm test`, sem rede, contra a resposta GRAVADA da fonte
 * (`tests/fixtures/tools/<id>.json[.gz]`, escrita por
 * `scripts/record-tool-fixtures.ts` — nunca à mão).
 *
 * Vermelho aqui = o NOSSO código mudou o que a tool responde aos mesmos bytes
 * da fonte. A camada ao vivo (`tests/live/tools-live.live.test.ts`) roda os
 * mesmos checks contra as fontes reais.
 *
 * Toda ida gravada tem de ser consumida, e nenhuma ida nova pode acontecer:
 * sobra = a tool deixou de perguntar algo que perguntava; pedido sem gravação
 * = passou a perguntar outra coisa. Nos dois casos a gravação não descreve
 * mais o código (regravar).
 *
 * O relógio NÃO é atrasado para o instante da gravação: o balde de tokens
 * (`src/throttle/token-bucket.ts`) nasce no horário real, e o tempo negativo
 * o esvazia — a própria tool recusa por "taxa excedida". Por isso os casos
 * usam datas explícitas; um caso que derive URL de "hoje" aparece aqui como
 * pedido sem gravação.
 *
 * Lista cortada diz quantas há (varredura de lacunas de 30/11/2026): tool que
 * anuncia `limite` e responde `count` responde também `total`. Sem ele, "quantos
 * eventos teve a CCJ" saía com o tamanho da página — cinco tools do e-Cidadania e
 * dos agregados respondiam assim até a 3.32.0. Exceção: na amostra ao vivo do
 * e-Cidadania (`meta.amostraParcial`) o `total` vai `null` e o aviso sobe ao topo.
 */

import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as tokenBucket from "../../src/throttle/token-bucket.js";
import { chamarTool, fecharCliente, limitesDasTools, type LimiteDaTool } from "../support/chamar-tool.js";
import { lerGravacao, reproduzirFetch } from "../support/gravacao.js";
import { TOOL_CASES } from "../support/tool-cases.js";
import { LIMITE_RESPOSTA_CARACTERES } from "../support/casos-amplos.js";

const DIR = join(process.cwd(), "tests", "fixtures", "tools");

// A CEAPS de um ano e a folha de um mês são lidas inteiras e agregadas.
vi.setConfig({ testTimeout: 30_000 });

let limites = new Map<string, LimiteDaTool>();

beforeAll(async () => {
  limites = await limitesDasTools();
  // As idas reproduzidas são instantâneas: o balde global (12 de rajada, 8/s)
  // esvazia em poucos casos e a tool recusa por "taxa excedida" — na gravação,
  // a latência da rede fazia esse compasso. O balde tem testes próprios
  // (tests/throttle/upstream.test.ts); aqui o que se mede é a resposta.
  vi.spyOn(tokenBucket.globalBucket, "tryConsume").mockReturnValue(true);
});

afterAll(async () => {
  vi.restoreAllMocks();
  await fecharCliente();
});

describe("Camada 3 — toda tool reproduzida contra a resposta gravada da fonte", () => {
  for (const c of TOOL_CASES) {
    it(`${c.tool} — ${c.protege}`, async () => {
      const g = lerGravacao(join(DIR, c.id));
      expect(g, `sem gravação — npm run fixtures:record -- ${c.id}`).toBeDefined();
      expect(g!.args, "os args do caso mudaram desde a gravação — regravar").toEqual(c.args);

      const r = reproduzirFetch(g!.interacoes);
      try {
        const res = await chamarTool(c.tool, c.args);
        c.check(res.structured, res.texto);
        // Portão de tamanho no PR: nenhuma resposta reproduzida passa do que o cliente recebe.
        expect(res.texto.length, "resposta maior do que o cliente recebe — pagine, filtre ou pode").toBeLessThan(LIMITE_RESPOSTA_CARACTERES);
        const s = res.structured as Record<string, unknown> | undefined;
        if (limites.has(c.tool) && typeof s?.count === "number") {
          const meta = s.meta as { amostraParcial?: boolean } | undefined;
          if (meta?.amostraParcial) {
            // Amostra ao vivo: o total da amostra não é o do conjunto — `null`, com o aviso no TOPO.
            expect(s.total, "amostra parcial com `total` numérico: passa por universo").toBeNull();
            expect(typeof s.aviso === "string" && s.aviso.length > 0, "amostra parcial sem `aviso` no topo da resposta").toBe(true);
          } else {
            expect(typeof s.total, "lista cortada por `limite` sem `total`: o modelo lê o tamanho da página como a contagem").toBe("number");
          }
        }
      } finally {
        r.parar();
      }
      expect(r.naoGravados, "pedidos sem gravação — a tool pergunta outra coisa à fonte; regravar").toEqual([]);
      expect(r.pendentes(), "idas gravadas que a tool não faz mais — regravar").toEqual([]);
    });
  }
});
