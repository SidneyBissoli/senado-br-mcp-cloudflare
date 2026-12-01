/**
 * O aplicador do D1 pela API de consulta (`scripts/aplicar-d1.ts`), que substituiu o import do
 * `wrangler d1 execute --file` — o import deixava o banco recusando as leituras do Worker (30/11/2026).
 */

import { describe, expect, it } from "vitest";
import { agruparEmPedidos, aplicarSql, dividirEmInstrucoes, falhaPassageira, idDoBanco } from "../../scripts/aplicar-d1.js";
import { generateLoadSqlBatches } from "../../scripts/ingest-ecidadania/sql.js";

const D = { contaId: "c", bancoId: "b", token: "t" };

function fetchFalso(respostas: Array<{ status: number; success: boolean; msg?: string }>) {
  const corpos: string[] = [];
  const f = (async (_url: string, init: { body: string }) => {
    corpos.push((JSON.parse(init.body) as { sql: string }).sql);
    const r = respostas.shift() ?? { status: 200, success: true };
    return new Response(JSON.stringify({ success: r.success, errors: r.msg ? [{ message: r.msg }] : [], result: [] }), { status: r.status });
  }) as unknown as typeof fetch;
  return { f, corpos };
}

describe("dividirEmInstrucoes", () => {
  it("respeita ; e '' dentro de strings, aspas duplas e comentários", () => {
    const sql = `-- cabeçalho; com ponto e vírgula\nCREATE TABLE IF NOT EXISTS "a;b" (x TEXT); /* bloco; */\nINSERT INTO t VALUES ('it''s; ok', '{"k":"v;"}');\n\nINSERT INTO t VALUES (2)`;
    expect(dividirEmInstrucoes(sql)).toEqual([
      `CREATE TABLE IF NOT EXISTS "a;b" (x TEXT);`,
      `INSERT INTO t VALUES ('it''s; ok', '{"k":"v;"}');`,
      "INSERT INTO t VALUES (2);",
    ]);
  });

  it("recusa gatilho (corpo com ';') em vez de parti-lo errado", () => {
    expect(() => dividirEmInstrucoes("CREATE TRIGGER g AFTER INSERT ON t BEGIN SELECT 1; END;")).toThrow(/TRIGGER/);
  });

  it("devolve exatamente as instruções que a ingestão gera, na ordem, com a linha de run por último", () => {
    const rec = (id: number) => ({
      rec: { entityId: id, contentHash: `h${id}`, sourceUrl: `u;${id}`, payloadJson: JSON.stringify({ t: `a'b;${id}` }), status: "aberta", metrica: 1, comissao: null },
      changed: true,
    });
    const [arquivo] = generateLoadSqlBatches([rec(1), rec(2)], "2026-11-30T00:00:00Z", 2, 2, "consultas");
    const s = dividirEmInstrucoes(arquivo!);
    expect(s).toHaveLength(5);
    expect(s.join("\n") + "\n").toBe(arquivo);
    expect(s.at(-1)).toMatch(/^INSERT INTO ecidadania_scrape_runs/);
  });
});

describe("agruparEmPedidos", () => {
  it("corta por bytes sem partir instrução nem mudar a ordem", () => {
    const s = Array.from({ length: 10 }, (_, i) => `INSERT INTO t VALUES (${i}, '${"x".repeat(80)}');`);
    const p = agruparEmPedidos(s, 300);
    expect(p.length).toBeGreaterThan(1);
    expect(p.join("\n").split("\n")).toEqual(s);
    for (const x of p) expect(Buffer.byteLength(x)).toBeLessThanOrEqual(300);
  });
});

describe("falhaPassageira", () => {
  it("banco ocupado, 5xx, 429 e rede repetem; erro de SQL não", () => {
    expect(falhaPassageira(500, "D1 DB is overloaded. Too many resources consumed within a 10 second window.")).toBe(true);
    expect(falhaPassageira(400, "D1 DB storage operation exceeded timeout which caused object to be reset.")).toBe(true);
    expect(falhaPassageira(429, "")).toBe(true);
    expect(falhaPassageira(0, "fetch failed")).toBe(true);
    expect(falhaPassageira(400, "no such table: x: SQLITE_ERROR")).toBe(false);
  });
});

describe("aplicarSql", () => {
  const sql = Array.from({ length: 6 }, (_, i) => `INSERT INTO t VALUES (${i}, '${"y".repeat(100)}');`).join("\n");

  it("manda os pedidos à /query na ordem, com pausa entre eles", async () => {
    const { f, corpos } = fetchFalso([]);
    const esperas: number[] = [];
    const r = await aplicarSql(D, sql, "x.sql", { fetch: f, maxBytes: 300, esperar: async (ms) => void esperas.push(ms), log: () => {} });
    expect(r.instrucoes).toBe(6);
    expect(corpos).toHaveLength(r.pedidos);
    expect(corpos.join("\n")).toBe(sql);
    expect(esperas).toEqual(Array(r.pedidos - 1).fill(200));
  });

  it("banco ocupado: espera linear e repete o MESMO pedido", async () => {
    const { f, corpos } = fetchFalso([{ status: 500, success: false, msg: "D1 DB is overloaded." }]);
    const esperas: number[] = [];
    await aplicarSql(D, sql, "x.sql", { fetch: f, esperaBaseMs: 15_000, esperar: async (ms) => void esperas.push(ms), log: () => {} });
    expect(corpos).toHaveLength(2);
    expect(corpos[0]).toBe(corpos[1]);
    expect(esperas).toEqual([15_000]);
  });

  it("erro de SQL: para no primeiro, sem repetir, e diz qual pedido", async () => {
    const { f, corpos } = fetchFalso([{ status: 400, success: false, msg: "no such table: t: SQLITE_ERROR" }]);
    await expect(aplicarSql(D, sql, "x.sql", { fetch: f, esperar: async () => {}, log: () => {} })).rejects.toThrow(/pedido 1\/1.*sem repetir.*no such table/);
    expect(corpos).toHaveLength(1);
  });

  it("falha passageira que não passa: esgota as tentativas e lança", async () => {
    const { f } = fetchFalso(Array(9).fill({ status: 503, success: false, msg: "unavailable" }));
    await expect(aplicarSql(D, sql, "x.sql", { fetch: f, tentativas: 3, esperar: async () => {}, log: () => {} })).rejects.toThrow(/3 tentativa/);
  });
});

describe("idDoBanco", () => {
  it("acha o database_id pelo nome no wrangler.toml", () => {
    const toml = `[[kv_namespaces]]\nbinding = "K"\n\n[[d1_databases]]\nbinding = "ECIDADANIA_DB"\ndatabase_name = "senado-ecidadania"\ndatabase_id = "abc-123"\n\n[vars]\nX = "1"\n`;
    expect(idDoBanco(toml, "senado-ecidadania")).toBe("abc-123");
    expect(idDoBanco(toml, "outro")).toBeUndefined();
  });
});
