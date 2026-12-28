import { describe, expect, it } from "vitest";
import { rankingConsultasDaC3 } from "../../src/scraper/camada3.js";
import { bancoC3, d1De, GERADO_EM } from "./camada3-fixture.js";

const linha = (id: number, totalVotos: number, sim: number, status = "aberta") => ({
  id, totalVotos, votosSim: totalVotos * sim / 100, votosNao: totalVotos * (100 - sim) / 100,
  percentualSim: sim, percentualNao: 100 - sim, status,
});
const opcoes = { status: "aberta", minimo: 1, margem: 10, percentual: 85, limite: 2, pagina: 1 };

describe("classificação e paginação no D1", () => {
  it.each([
    ["volume", [6, 1, 3, 5, 2]],
    ["consenso", [6, 5, 2]],
    ["polarizada", [1, 3]],
  ] as const)("preserva totais e precedência da projeção em %s", async (modo, ids) => {
    const db = bancoC3({ "consultas/consultas": [
      linha(1, 20, 50), linha(2, 8, 87.5), linha(3, 20, 55), linha(4, 100, 99, "encerrada"),
      linha(5, 10, 90), linha(7, 0, 50),
    ] }, [linha(1, 300, 100), linha(6, 80, 100)].map(payload => ({
      entidade: "consultas", id: payload.id, scrapedAt: GERADO_EM, payload,
    })));
    try {
      for (const pagina of [1, 2, 3, 4]) {
        const r = await rankingConsultasDaC3(d1De(db), 120, { ...opcoes, modo, pagina });
        expect(r).toMatchObject({ total: ids.length, universo: 7, meta: { itensDoCorpus: 1 } });
        expect(r?.items.map(x => x.id)).toEqual(ids.slice(2 * (pagina - 1), 2 * pagina));
      }
      const zero = await rankingConsultasDaC3(d1De(db), 120, { ...opcoes, modo, minimo: 501 });
      expect(zero).toMatchObject({ total: 0, universo: 7, items: [] });
    } finally { db.close(); }
  });
});
