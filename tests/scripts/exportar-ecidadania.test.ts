import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  exportar,
  identificador,
  literal,
  preencherLeiaMe,
  registrarExportacao,
  selectDaPagina,
  type Consulta,
  type Linha,
} from "../../scripts/exportar-ecidadania/exportar.js";

/** "D1" de mentira: um SQLite em memória que responde às mesmas consultas que o wrangler levaria. */
function origemDeTeste(): { db: DatabaseSync; q: Consulta; consultas: string[] } {
  const db = new DatabaseSync(":memory:");
  db.exec(`
    CREATE TABLE _cf_KV (key TEXT PRIMARY KEY, value BLOB) WITHOUT ROWID;
    CREATE TABLE historia (entidade TEXT NOT NULL, entity_id INTEGER NOT NULL, scraped_at TEXT NOT NULL, payload_json TEXT NOT NULL,
      PRIMARY KEY (entidade, entity_id, scraped_at));
    CREATE TABLE sem_pk (texto TEXT, n INTEGER);
    CREATE TABLE "c3_ideias" ("chave" TEXT PRIMARY KEY, "titulo" TEXT) WITHOUT ROWID;
    CREATE INDEX idx_sem_pk ON sem_pk (n);
  `);
  const ins = db.prepare("INSERT INTO historia VALUES (?, ?, ?, ?)");
  db.exec("BEGIN");
  // 6.001 linhas: o nome não casa com as tabelas de JSON grande, então páginas de 5.000 → duas páginas.
  for (let i = 0; i < 6001; i++) ins.run(i % 2 ? "ideias" : "eventos", Math.floor(i / 3), `2026-06-${String((i % 3) + 14)}T00:00:00Z`, `{"i":${i}}`);
  db.exec("COMMIT");
  db.prepare("INSERT INTO sem_pk VALUES (?, ?)").run("d'água", 1);
  db.prepare("INSERT INTO sem_pk VALUES (?, ?)").run(null, 2);
  db.prepare("INSERT INTO c3_ideias VALUES (?, ?)").run("a'b", "Título com \"aspas\" e 'apóstrofo'");
  db.prepare("INSERT INTO _cf_KV VALUES (?, ?)").run("k", "v");
  const consultas: string[] = [];
  const q: Consulta = (sql) => {
    consultas.push(sql);
    return db.prepare(sql).all() as Linha[];
  };
  return { db, q, consultas };
}

const silencio = () => {};

describe("literal e identificador", () => {
  it("escapa apóstrofo e aspas, e recusa número não finito", () => {
    expect(literal("d'água")).toBe("'d''água'");
    expect(literal(null)).toBe("NULL");
    expect(literal(42)).toBe("42");
    expect(() => literal(Number.NaN)).toThrow();
    expect(identificador('a"b')).toBe('"a""b"');
  });

  it("monta a página seguinte pela chave composta", () => {
    expect(selectDaPagina("t", ["a", "b"], ["x", 1], 10, false)).toBe(`SELECT * FROM "t" WHERE ("a","b") > ('x',1) ORDER BY "a","b" LIMIT 10`);
    expect(selectDaPagina("t", ["rowid"], null, 5, true)).toBe(`SELECT rowid AS __rowid, * FROM "t" ORDER BY "rowid" LIMIT 5`);
  });
});

describe("exportar", () => {
  it("copia todas as tabelas de dado, com esquema, índices e as mesmas linhas", () => {
    const { db, q, consultas } = origemDeTeste();
    const saida = join(mkdtempSync(join(tmpdir(), "exp-")), "x.sqlite");
    const resumo = exportar(q, saida, undefined, silencio);

    expect(resumo.map((r) => r.tabela).sort()).toEqual(["c3_ideias", "historia", "sem_pk"]);
    for (const r of resumo) expect(r.exportadas).toBe(r.no_d1_ao_fim);
    // Paginou por chave, sem OFFSET (que releria tudo a cada página).
    expect(consultas.some((s) => /WHERE \("entidade","entity_id","scraped_at"\) >/.test(s))).toBe(true);
    expect(consultas.some((s) => /OFFSET/i.test(s))).toBe(false);

    const local = new DatabaseSync(saida, { readOnly: true });
    const tudo = (d: DatabaseSync, t: string) => d.prepare(`SELECT * FROM ${t} ORDER BY 1, 2`).all();
    expect(tudo(local, "historia")).toEqual(tudo(db, "historia"));
    expect(tudo(local, "sem_pk")).toEqual(tudo(db, "sem_pk"));
    expect(tudo(local, "c3_ideias")).toEqual(tudo(db, "c3_ideias"));
    const nomes = (local.prepare("SELECT name FROM sqlite_master ORDER BY name").all() as Array<{ name: string }>).map((r) => r.name);
    expect(nomes).toContain("idx_sem_pk");
    expect(nomes).not.toContain("_cf_KV");
    local.close();
  });

  it("com --tabela relê só a tabela pedida e deixa as outras como estavam", () => {
    const { db, q } = origemDeTeste();
    const saida = join(mkdtempSync(join(tmpdir(), "exp-")), "x.sqlite");
    exportar(q, saida, undefined, silencio);
    db.prepare("INSERT INTO c3_ideias VALUES (?, ?)").run("nova", "regenerada");
    db.prepare("INSERT INTO sem_pk VALUES (?, ?)").run("fora", 3);

    const resumo = exportar(q, saida, "c3_ideias", silencio);
    expect(resumo).toEqual([{ tabela: "c3_ideias", exportadas: 2, no_d1_ao_fim: 2 }]);
    const local = new DatabaseSync(saida, { readOnly: true });
    expect((local.prepare("SELECT COUNT(*) c FROM c3_ideias").get() as { c: number }).c).toBe(2);
    expect((local.prepare("SELECT COUNT(*) c FROM sem_pk").get() as { c: number }).c).toBe(2);
    local.close();
  });

  it("registra de onde e quando veio, num arquivo que a releitura atualiza", () => {
    const { q } = origemDeTeste();
    const saida = join(mkdtempSync(join(tmpdir(), "exp-")), "x.sqlite");
    exportar(q, saida, undefined, silencio);
    registrarExportacao(saida, { leitura_fim_utc: "a" });
    registrarExportacao(saida, { leitura_fim_utc: "b", nota: "n" });
    const local = new DatabaseSync(saida, { readOnly: true });
    expect(local.prepare("SELECT * FROM _exportacao ORDER BY chave").all()).toEqual([
      { chave: "leitura_fim_utc", valor: "b" },
      { chave: "nota", valor: "n" },
    ]);
    local.close();
  });
});

describe("LEIA-ME", () => {
  const modelo = readFileSync(join(__dirname, "../../scripts/exportar-ecidadania/LEIA-ME.modelo.md"), "utf8");

  it("o modelo do repositório se preenche inteiro", () => {
    const md = preencherLeiaMe(modelo, {
      data: "2026-12-08", inicio: "09/12/2026, 00:50", fim: "09/12/2026, 01:29", conta: "conta",
      contagens: [{ tabela: "ecidadania_history", exportadas: 653330, no_d1_ao_fim: 653330 }], relidas: ["c3_x"],
    });
    expect(md).toContain("exportacoes/2026-12-08/ecidadania-d1.sqlite.zst");
    expect(md).toContain("| `ecidadania_history` | 653.330 |");
    expect(md).toContain("`c3_x` foi regenerada");
    expect(md).not.toContain("@@");
  });

  it("recusa modelo com marcador que ninguém preenche", () => {
    expect(() => preencherLeiaMe("@@OUTRO@@", { data: "", inicio: "", fim: "", conta: "", contagens: [], relidas: [] })).toThrow();
  });
});
