/**
 * D1 reads for the corpus job (§8 step 5), via `wrangler d1 execute --remote --json`.
 *
 * The job must read TWO things from D1 before generating the load SQL:
 *   1. existing (entity_id -> content_hash) for 'consultas' — to diff append-on-change history
 *      (reusing planEntitySync), so unchanged rows are not re-appended.
 *   2. rows_scraped of the last status='ok' corpus run — the baseline for the catastrophic floor.
 *
 * We shell out to wrangler (same auth as the apply step: CLOUDFLARE_API_TOKEN) rather than the D1
 * HTTP API, to keep one tool and one credential across read and write.
 */

import { execSync, execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const DB_NAME = "senado-ecidadania";

/**
 * O motivo de uma falha do `wrangler d1 execute --json`, numa linha. Com `--json` o wrangler põe o erro
 * no stdout como um objeto em várias linhas (`{"error": {"text", "notes": [{"text"}]}}`): o motivo está
 * nas notas ("no such column…", "D1 DB is overloaded…"), e o `text` só diz qual chamada da API falhou.
 * Até 03/12/2026 o aviso imprimia as duas últimas linhas da mensagem, que eram as chaves que fecham esse
 * objeto ("} | }"). Sem objeto legível, vale a primeira linha com texto (o aviso de config do npm não conta).
 */
export function motivoDaFalhaDoWrangler(stdout: string, stderr: string): string {
  const ini = stdout.indexOf("{");
  if (ini >= 0) {
    try {
      const j = JSON.parse(stdout.slice(ini)) as { error?: { text?: unknown; notes?: Array<{ text?: unknown }> } };
      const notas = (j.error?.notes ?? []).map((n) => n.text).filter((t): t is string => typeof t === "string" && t.trim() !== "");
      if (notas.length) return notas.join(" | ");
      if (typeof j.error?.text === "string" && j.error.text.trim()) return j.error.text;
    } catch {
      // stdout não é um objeto de erro: cai na linha de texto abaixo.
    }
  }
  const linha = `${stderr}\n${stdout}`
    .split("\n")
    .map((l) => l.trim())
    .find((l) => /[\p{L}\p{N}]/u.test(l) && !/^npm warn /i.test(l));
  return linha ?? "wrangler falhou sem mensagem";
}

/** Run a read-only query and return the `results` rows. SQL must be static (no untrusted input). */
export function queryD1<T = Record<string, unknown>>(sql: string, attempts = 3): T[] {
  // --no-install so npx never tries to fetch wrangler; capture stderr AND stdout so a failure surfaces
  // the real Cloudflare/wrangler message instead of a bare "Command failed" (with --json wrangler prints
  // its error object on stdout: the 25/11/2026 observations run died with an empty message). Retries
  // transient API errors with a pause (5 s, then 15 s): the two back-to-back tries of that run both failed,
  // and the same query answered in 9 s minutes later.
  const cmd = `npx --no-install wrangler d1 execute ${DB_NAME} --remote --json --command "${sql}"`;
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    if (i > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, i === 1 ? 5_000 : 15_000);
    try {
      const out = execSync(cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
      // wrangler --json prints an array of query results; tolerate leading non-JSON log lines.
      const start = out.indexOf("[");
      const parsed = JSON.parse(start >= 0 ? out.slice(start) : out) as Array<{ results?: T[] }>;
      const first = Array.isArray(parsed) ? parsed[0] : undefined;
      return first?.results ?? [];
    } catch (e) {
      lastErr = e;
      const texto = (x: Uint8Array | string | undefined) => (x === undefined ? "" : typeof x === "string" ? x : new TextDecoder().decode(x)).trim();
      const { stderr, stdout } = e as { stderr?: Uint8Array | string; stdout?: Uint8Array | string };
      if (texto(stderr)) (e as Error).message += `\nwrangler stderr: ${texto(stderr).slice(0, 1000)}`;
      if (texto(stdout)) (e as Error).message += `\nwrangler stdout: ${texto(stdout).slice(0, 1000)}`;
      const motivo = stdout !== undefined || stderr !== undefined
        ? motivoDaFalhaDoWrangler(texto(stdout), texto(stderr))
        : (e as Error).message.split("\n")[0];
      console.warn(`[d1] tentativa ${i + 1}/${attempts} falhou: ${motivo.slice(0, 300)}`);
    }
  }
  throw lastErr;
}

/**
 * Aplica um arquivo .sql no D1 DURANTE o run (lotes parciais do detalhe), pelo mesmo `apply-d1.sh` do
 * workflow (pela `/query` em pedidos atômicos de ~1 MB, com retentativas; repetir é seguro). Falha
 * esgotada lança: o run para, e o que os lotes anteriores gravaram fica.
 */
export function applyD1File(path: string): void {
  const script = join(dirname(fileURLToPath(import.meta.url)), "..", "apply-d1.sh");
  execFileSync("bash", [script, path], { stdio: "inherit", env: { ...process.env, D1_DATABASE: DB_NAME } });
}

/**
 * Grava os arquivos de um lote em `dir` (nome `<prefixo>NNN.sql`, sequência em `seq.n`, contínua entre
 * lotes) e aplica cada um no D1, na ordem — o último leva a cauda (cursor), então o cursor só avança
 * depois que os anteriores aplicaram. Os arquivos ficam no disco para inspeção; o passo final do
 * workflow não os reaplica (os globs dele não casam com o prefixo de lote).
 */
export function gravarEAplicarLote(dir: string, prefixo: string, arquivos: string[], seq: { n: number }): string[] {
  const paths: string[] = [];
  for (const sql of arquivos) {
    const path = join(dir, `${prefixo}${String(++seq.n).padStart(3, "0")}.sql`);
    writeFileSync(path, sql);
    applyD1File(path);
    paths.push(path);
  }
  return paths;
}

export interface ExistingRow {
  id: number;
  content_hash: string;
  status: string;
}

/**
 * All current consultas rows with id + content_hash + status (NOT payload — that would be ~12 MB).
 * content_hash feeds the history diff (planEntitySync); status feeds the linger re-status (§2).
 */
export function readExistingMeta(entidade: string = "consultas"): ExistingRow[] {
  const rows = queryD1<{ entity_id: number; content_hash: string; status: string | null }>(
    `SELECT entity_id, content_hash, status FROM ecidadania_current WHERE entidade='${entidade}'`,
  );
  return rows.map((r) => ({ id: Number(r.entity_id), content_hash: String(r.content_hash), status: String(r.status ?? "") }));
}

/** payload_json for specific ids (targeted — only the rows being re-statused). */
export function readPayloads(ids: number[], entidade: string = "consultas"): Map<number, string> {
  if (ids.length === 0) return new Map();
  const list = ids.map((n) => String(Math.trunc(n))).join(",");
  const rows = queryD1<{ entity_id: number; payload_json: string }>(
    `SELECT entity_id, payload_json FROM ecidadania_current WHERE entidade='${entidade}' AND entity_id IN (${list})`,
  );
  return new Map(rows.map((r) => [Number(r.entity_id), String(r.payload_json)]));
}

/** rows_scraped of the most recent status='ok' corpus run, or null if there is no baseline yet. */
export function readLastGoodRows(entidade: string = "consultas"): number | null {
  const rows = queryD1<{ rows_scraped: number }>(
    `SELECT rows_scraped FROM ecidadania_scrape_runs WHERE entidade='${entidade}' AND status='ok' ORDER BY id DESC LIMIT 1`,
  );
  return rows.length ? Number(rows[0].rows_scraped) : null;
}

// ── v2: leituras para o enriquecimento por detalhe ──────────────────────────

export interface CurrentPayloadRow {
  id: number;
  payload_json: string;
  content_hash: string;
}

/**
 * Uma faixa de linhas de `ecidadania_current` de uma entidade com entity_id > `afterId`, ordenada por
 * entity_id, com no máximo `limit` linhas — o chunk do backfill de detalhe RESUMÍVEL (ideias ~113,7k
 * não cabe num run). Retorna id + payload_json (para preservar os campos de listagem no merge) +
 * content_hash (para diffar a escrita).
 */
export function readCurrentRange(entidade: string, afterId: number, limit: number): CurrentPayloadRow[] {
  const rows = queryD1<{ entity_id: number; payload_json: string; content_hash: string }>(
    `SELECT entity_id, payload_json, content_hash FROM ecidadania_current ` +
      `WHERE entidade='${entidade}' AND entity_id > ${Math.trunc(afterId)} ORDER BY entity_id LIMIT ${Math.trunc(limit)}`,
  );
  return rows.map((r) => ({ id: Number(r.entity_id), payload_json: String(r.payload_json), content_hash: String(r.content_hash) }));
}

/**
 * Todos os `payload_json` de uma entidade, chaveados por entity_id. Paginado por entity_id. Usado
 * pelos crawls que PRESERVAM campos de detalhe imutáveis (só reenriquecem quem ainda não tem).
 */
export function readAllPayloads(entidade: string, pageSize = 5000): Map<number, string> {
  const map = new Map<number, string>();
  let offset = 0;
  for (;;) {
    const rows = queryD1<{ entity_id: number; payload_json: string }>(
      `SELECT entity_id, payload_json FROM ecidadania_current ` +
        `WHERE entidade='${entidade}' ORDER BY entity_id LIMIT ${pageSize} OFFSET ${offset}`,
    );
    for (const r of rows) map.set(Number(r.entity_id), String(r.payload_json));
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return map;
}

/** Estado do cursor de backfill de detalhe de uma entidade (0/0/"" quando ainda não existe). */
export function readDetalheCursor(entidade: string): { lastEntityId: number; fullPasses: number; updatedAt: string } {
  const rows = queryD1<{ last_entity_id: number; full_passes: number; updated_at: string }>(
    `SELECT last_entity_id, full_passes, updated_at FROM ecidadania_detalhe_cursor WHERE entidade='${entidade}'`,
  );
  return rows.length
    ? { lastEntityId: Number(rows[0].last_entity_id), fullPasses: Number(rows[0].full_passes), updatedAt: String(rows[0].updated_at) }
    : { lastEntityId: 0, fullPasses: 0, updatedAt: "" };
}

/** content_hash de TODOS os comentários já gravados, chaveado por `${eventoId}:${comentarioId}`. Paginado. */
export function readComentarioHashes(pageSize = 20000): Map<string, string> {
  const map = new Map<string, string>();
  let offset = 0;
  for (;;) {
    const rows = queryD1<{ evento_id: number; comentario_id: number; content_hash: string }>(
      `SELECT evento_id, comentario_id, content_hash FROM ecidadania_comentarios ` +
        `ORDER BY evento_id, comentario_id LIMIT ${pageSize} OFFSET ${offset}`,
    );
    for (const r of rows) map.set(`${Number(r.evento_id)}:${Number(r.comentario_id)}`, String(r.content_hash));
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return map;
}
