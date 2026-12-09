/**
 * Exportação do D1 `senado-ecidadania` inteiro para um arquivo SQLite (pedido da Strans, 08/12/2026).
 *
 * NÃO usa `wrangler d1 export`: a documentação do D1 avisa que a exportação em curso bloqueia as
 * outras requisições ao banco, e com ~1 GB o MCP de produção ficaria minutos sem responder. Aqui cada
 * tabela é lida em páginas pela chave primária (keyset: `WHERE (pk) > (último) ORDER BY pk LIMIT n`),
 * com SELECTs comuns, e gravada num SQLite local com os MESMOS `CREATE TABLE`/`CREATE INDEX`.
 *
 * Como o banco segue em uso, a leitura não é instantânea: ao fim de cada tabela a contagem é comparada
 * com a do D1. Tabela que diverge (ex.: uma `c3_*` regenerada no meio) se relê com `--tabela`.
 */

import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";

export const BANCO = "senado-ecidadania";
/** Tabelas internas do D1/SQLite que não são dado. */
export const PULAR = new Set(["_cf_KV", "d1_migrations", "sqlite_sequence"]);

export type Valor = string | number | null;
export type Linha = Record<string, Valor>;
export type Consulta = (sql: string) => Linha[];

export interface ContagemDaTabela {
  tabela: string;
  exportadas: number;
  no_d1_ao_fim: number;
}

/** Literal SQL de um valor vindo do D1 (o `--command` do wrangler não aceita parâmetros). */
export function literal(v: Valor): string {
  if (v === null) return "NULL";
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new Error(`número não finito na chave: ${v}`);
    return String(v);
  }
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** Identificador SQL entre aspas duplas. */
export function identificador(nome: string): string {
  return `"${nome.replace(/"/g, '""')}"`;
}

/** SELECT da próxima página: depois de `ultimo` na ordem de `chave` (null = primeira página). */
export function selectDaPagina(tabela: string, chave: readonly string[], ultimo: readonly Valor[] | null, limite: number, comRowid: boolean): string {
  const ordem = chave.map(identificador).join(",");
  const onde = ultimo ? ` WHERE (${ordem}) > (${ultimo.map(literal).join(",")})` : "";
  const cols = comRowid ? "rowid AS __rowid, *" : "*";
  return `SELECT ${cols} FROM ${identificador(tabela)}${onde} ORDER BY ${ordem} LIMIT ${limite}`;
}

/** Consulta ao D1 remoto pelo wrangler do repositório, sem shell (o SQL vai como argumento). */
export function consultaPeloWrangler(repo: string, tentativas = 4): Consulta {
  const wrangler = join(repo, "node_modules/wrangler/bin/wrangler.js");
  return (sql) => {
    let ultimo: unknown;
    for (let i = 0; i < tentativas; i++) {
      if (i) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5000 * i);
      try {
        const out = execFileSync(process.execPath, [wrangler, "d1", "execute", BANCO, "--remote", "--json", "--command", sql], {
          cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 512 * 1024 * 1024,
        });
        const j = JSON.parse(out.slice(out.indexOf("["))) as Array<{ success?: boolean; results?: Linha[] }>;
        if (!j[0]?.success || !j[0].results) throw new Error(out.slice(0, 500));
        return j[0].results;
      } catch (e) {
        ultimo = e;
        const msg = (e as { stdout?: string }).stdout ?? (e instanceof Error ? e.message : String(e));
        process.stderr.write(`  tentativa ${i + 1} falhou: ${msg.slice(0, 300)}\n`);
      }
    }
    throw ultimo;
  };
}

/** Páginas maiores para tabelas de linhas curtas; menores onde há JSON grande. */
function limiteDaTabela(nome: string): number {
  return /history|detalhe|current|comentarios/.test(nome) ? 2500 : 5000;
}

/**
 * Copia o banco para `saida`. Com `so`, relê só essa tabela num arquivo já exportado (apaga as linhas
 * dela e copia de novo); sem `so`, recria o arquivo do zero.
 */
export function exportar(q: Consulta, saida: string, so?: string, log: (s: string) => void = (s) => process.stderr.write(s + "\n")): ContagemDaTabela[] {
  if (!so && existsSync(saida)) rmSync(saida);
  if (so && !existsSync(saida)) throw new Error(`--tabela pede um arquivo já exportado: ${saida}`);
  const local = new DatabaseSync(saida);
  local.exec("PRAGMA journal_mode=OFF; PRAGMA synchronous=OFF;");

  const objetos = q("SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type='index', name") as Array<{
    type: string; name: string; tbl_name: string; sql: string;
  }>;
  const tabelas = objetos.filter((o) => o.type === "table" && !PULAR.has(o.name) && (!so || o.name === so));
  if (so && !tabelas.length) throw new Error(`tabela ${so} não existe no D1`);
  for (const t of tabelas) local.exec(so ? `DELETE FROM ${identificador(t.name)}` : t.sql);

  const resumo: ContagemDaTabela[] = [];
  for (const t of tabelas) {
    const cols = q(`PRAGMA table_info(${identificador(t.name)})`) as Array<{ name: string; pk: number }>;
    const pk = cols.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    const comRowid = pk.length === 0;
    const chave = comRowid ? ["rowid"] : pk;
    const nomes = cols.map((c) => c.name);
    const ins = local.prepare(`INSERT INTO ${identificador(t.name)} (${nomes.map(identificador).join(",")}) VALUES (${nomes.map(() => "?").join(",")})`);
    const limite = limiteDaTabela(t.name);
    let ultimo: Valor[] | null = null;
    let n = 0;
    for (;;) {
      const linhas = q(selectDaPagina(t.name, chave, ultimo, limite, comRowid));
      if (!linhas.length) break;
      local.exec("BEGIN");
      for (const r of linhas) ins.run(...nomes.map((c) => r[c]));
      local.exec("COMMIT");
      n += linhas.length;
      const u = linhas[linhas.length - 1];
      ultimo = comRowid ? [u.__rowid] : pk.map((c) => u[c]);
      if (Math.floor(n / 100_000) > Math.floor((n - linhas.length) / 100_000)) log(`  ${t.name}: ${n}`);
      if (linhas.length < limite) break;
    }
    const [{ c }] = q(`SELECT COUNT(*) c FROM ${identificador(t.name)}`);
    resumo.push({ tabela: t.name, exportadas: n, no_d1_ao_fim: Number(c) });
    log(`${t.name}: ${n} (D1 agora: ${c})`);
  }
  if (!so) for (const o of objetos.filter((o) => o.type === "index" && !PULAR.has(o.tbl_name))) local.exec(o.sql);
  local.close();
  return resumo;
}

/** Grava (ou atualiza) a tabela `_exportacao`, que diz de onde e quando veio cada contagem. */
export function registrarExportacao(saida: string, valores: Record<string, string>): void {
  const local = new DatabaseSync(saida);
  local.exec("CREATE TABLE IF NOT EXISTS _exportacao (chave TEXT PRIMARY KEY, valor TEXT)");
  const ins = local.prepare("INSERT INTO _exportacao VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor");
  for (const [k, v] of Object.entries(valores)) ins.run(k, v);
  local.exec("VACUUM");
  local.close();
}

/** Preenche o modelo do LEIA-ME. */
export function preencherLeiaMe(modelo: string, v: { data: string; inicio: string; fim: string; conta: string; contagens: readonly ContagemDaTabela[]; relidas: readonly string[] }): string {
  const linhas = v.contagens.map((c) => `| \`${c.tabela}\` | ${c.exportadas.toLocaleString("pt-BR")} |`).join("\n");
  const relidas = v.relidas.length
    ? `\n\n${v.relidas.map((t) => `\`${t}\``).join(", ")} ${v.relidas.length > 1 ? "foram regeneradas" : "foi regenerada"} pelo MCP durante a leitura e ${v.relidas.length > 1 ? "relidas inteiras" : "relida inteira"} em seguida.`
    : "";
  const bloco = `Linhas por tabela (todas conferidas contra o D1 ao fim da leitura):\n\n| Tabela | Linhas |\n|---|---|\n${linhas}${relidas}`;
  const out = modelo
    .replaceAll("@@DATA@@", v.data)
    .replace("@@INICIO@@", v.inicio)
    .replace("@@FIM@@", v.fim)
    .replace("@@CONTA@@", v.conta)
    .replace("@@CONTAGENS@@", bloco);
  if (out.includes("@@")) throw new Error("modelo do LEIA-ME com marcador não preenchido");
  return out;
}
