import { expect, it } from "vitest";
import { bancoC3, d1De, linhasDeExemplo } from "../scraper/camada3-fixture.js";
import { COLS_IDEIA, paginaDeIdeiasDaC3 } from "../../src/scraper/camada3.js";

function linha(id: number) {
  return {
    id, titulo: "ideia " + id, status: id % 3 === 0 ? "aberta" : "encerrada",
    apoios: id % 5 === 0 ? null : id % 4, dataProposta: id % 4 === 0 ? null : "2020-01-0" + (1 + id % 3),
  };
}

for (const quantidade of [0, 7]) {
  for (const campo of ["id", "apoios", "dataProposta"] as const) {
    for (const ordem of ["asc", "desc"] as const) {
      it(`P19 — ${campo} ${ordem}, ${quantidade} extras, empates, nulos e página vazia`, async () => {
        const linhas = linhasDeExemplo();
        const base = Array.from({ length: 36 }, (_, i) => linha(2 * (i + 1)));
        const extras = [1, 11, 25, 33, 45, 71, 101].slice(0, quantidade).map(linha);
        linhas["ideias/ideias"] = base;
        const db = bancoC3(linhas, [...extras, { ...linha(2), apoios: 500 }].map(payload => ({
          entidade: "ideias", id: payload.id, payload, scrapedAt: "2026-11-22T11:00:00Z",
        })));
        const d1 = d1De(db);
        const preparar = d1.prepare;
        let linhasRecebidas = 0;
        d1.prepare = sql => {
          const stmt = preparar(sql);
          if (sql.includes(COLS_IDEIA)) {
            const bind = stmt.bind;
            stmt.bind = (...args) => {
              const consulta = bind(...args);
              const all = consulta.all;
              consulta.all = async <T>() => {
                const resposta = await all<T>();
                linhasRecebidas += resposta.results.length;
                return resposta;
              };
              return consulta;
            };
          }
          return stmt;
        };
        try {
          const limite = 4;
          for (const status of [undefined, "aberta", "inexistente"]) {
            const filtro = (x: ReturnType<typeof linha>) => !status || x.status === status;
            const todas = [...base, ...extras].filter(filtro).sort((a, b) => {
              const x = a[campo], y = b[campo];
              if (x === y) return b.id - a.id;
              if (x == null) return 1;
              if (y == null) return -1;
              return (x < y ? -1 : 1) * (ordem === "asc" ? 1 : -1);
            });
            for (let offset = 0; offset < todas.length + 2 * limite; offset += limite) {
              linhasRecebidas = 0;
              const r = await paginaDeIdeiasDaC3(d1, 60, { ordenacao: { campo, ordem }, status, limite, offset });
              expect(r?.total).toBe(todas.length);
              expect(r?.temValor).toBe(todas.some(x => x[campo] != null));
              expect(r?.items.map(x => x.id)).toEqual(todas.slice(offset, offset + limite).map(x => x.id));
              expect(linhasRecebidas).toBeLessThanOrEqual(limite + extras.filter(filtro).length);
              if (offset === 0 && !status) expect(linhasRecebidas).toBe(limite);
            }
          }
        } finally { db.close(); }
      });
    }
  }
}
