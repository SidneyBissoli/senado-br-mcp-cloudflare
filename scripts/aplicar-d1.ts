/**
 * Aplica arquivos .sql no D1 pela API de CONSULTA (`/query`), em pedidos de ~1 MB — nunca pela de IMPORT.
 *
 * POR QUE (medido em 30/11/2026, logs do Worker): `wrangler d1 execute --remote --file` usa a API de import,
 * e o próprio wrangler avisa que durante ela "your D1 database will be unavailable to serve queries". Cada
 * arquivo aplicado assim abriu uma janela de alguns segundos em que as leituras do Worker voltavam com
 * "D1 DB is overloaded. Too many resources consumed within a 10 second window" — as listas do e-Cidadania
 * caíam para a amostra ao vivo de 5 itens. São ~16 arquivos por run, 6 ingestões por dia, mais a projeção.
 *
 * Pela `/query`, cada pedido é uma transação comum (medido: um pedido com erro no fim desfaz tudo, DDL
 * inclusive), curta — 5 mil instruções levaram 0,3 s no banco — e as leituras do Worker se intercalam entre
 * os pedidos (e, se pegarem um pedido em andamento, a espera da 3.33.2 as cobre).
 *
 * O que muda de garantia: o arquivo deixa de ser atômico; o PEDIDO é. Os geradores já foram escritos para
 * isso (lotes em vários arquivos não eram atômicos entre si): upserts idempotentes, linha de run / cursor /
 * controle da camada 3 como ÚLTIMA instrução — só grava se tudo antes gravou. Repetir um pedido é seguro.
 *
 * Credenciais: `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID` (as dos workflows). Sem elas (uso local),
 * cai para o `wrangler d1 execute --file` com aviso — o caminho antigo, que bloqueia o banco.
 *
 * Uso: tsx scripts/aplicar-d1.ts <arquivo.sql> [...]   (o `apply-d1.sh` chama isto)
 * Env: D1_DATABASE (nome, default senado-ecidadania) · D1_DATABASE_ID (senão lido do wrangler.toml)
 *      D1_APPLY_ATTEMPTS (default 4) · D1_APPLY_DELAY_S (base da espera linear, default 15)
 */

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Tamanho de cada pedido. Medido: 4,5 MB passou; 1 MB mantém cada transação em fração de segundo. */
export const MAX_BYTES_PEDIDO = 1_000_000;
/** Respiro entre pedidos, para as leituras do Worker passarem. */
export const PAUSA_ENTRE_PEDIDOS_MS = 200;

/**
 * Divide um script SQL em instruções (cada uma terminada por `;`), respeitando strings ('...' com ''),
 * identificadores ("..."), comentários de linha (--) e de bloco. Comentários e espaços entre instruções
 * saem. Gatilho (`CREATE TRIGGER ... BEGIN ...; END;`) tem `;` dentro do corpo: recusado em vez de partido.
 */
export function dividirEmInstrucoes(sql: string): string[] {
  const out: string[] = [];
  let atual = "";
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i]!;
    if (c === "'" || c === '"') {
      let j = i + 1;
      for (;;) {
        if (j >= n) throw new Error(`string não fechada a partir de: ${sql.slice(i, i + 60)}`);
        if (sql[j] === c) {
          if (sql[j + 1] === c) j += 2;
          else break;
        } else j++;
      }
      atual += sql.slice(i, j + 1);
      i = j + 1;
    } else if (c === "-" && sql[i + 1] === "-") {
      const fim = sql.indexOf("\n", i);
      i = fim === -1 ? n : fim + 1;
      atual += " ";
    } else if (c === "/" && sql[i + 1] === "*") {
      const fim = sql.indexOf("*/", i + 2);
      if (fim === -1) throw new Error("comentário /* não fechado");
      i = fim + 2;
      atual += " ";
    } else if (c === ";") {
      const s = atual.trim();
      if (s) out.push(`${s};`);
      atual = "";
      i++;
    } else {
      atual += c;
      i++;
    }
  }
  if (atual.trim()) out.push(`${atual.trim()};`);
  for (const s of out) if (/^\s*CREATE\s+(TEMP\w*\s+)?TRIGGER\b/i.test(s)) throw new Error("CREATE TRIGGER não é suportado pelo divisor (corpo com ';')");
  return out;
}

/** Agrupa instruções em pedidos de até `maxBytes` (uma instrução maior que isso vai sozinha). Mantém a ordem. */
export function agruparEmPedidos(instrucoes: readonly string[], maxBytes = MAX_BYTES_PEDIDO): string[] {
  const pedidos: string[] = [];
  let atual: string[] = [];
  let bytes = 0;
  for (const s of instrucoes) {
    const b = Buffer.byteLength(s, "utf8") + 1;
    if (atual.length && bytes + b > maxBytes) {
      pedidos.push(atual.join("\n"));
      atual = [];
      bytes = 0;
    }
    atual.push(s);
    bytes += b;
  }
  if (atual.length) pedidos.push(atual.join("\n"));
  return pedidos;
}

/** Falha que repetir pode curar (banco ocupado, rede, 5xx, 429). Erro de SQL não: repetir dá o mesmo erro. */
export function falhaPassageira(status: number, mensagem: string): boolean {
  if (/SQLITE_(ERROR|CONSTRAINT|MISMATCH|TOOBIG|RANGE)|syntax error|no such (table|column)/i.test(mensagem)) return false;
  return status === 0 || status === 429 || status >= 500 || /overloaded|unavailable|reset|timeout|timed out|network|connection/i.test(mensagem);
}

export interface Destino {
  contaId: string;
  bancoId: string;
  token: string;
}

export interface OpcoesDeAplicacao {
  tentativas?: number;
  esperaBaseMs?: number;
  pausaMs?: number;
  maxBytes?: number;
  fetch?: typeof fetch;
  esperar?: (ms: number) => Promise<void>;
  log?: (msg: string) => void;
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

async function umPedido(d: Destino, sql: string, f: typeof fetch): Promise<{ status: number; ok: boolean; mensagem: string }> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${d.contaId}/d1/database/${d.bancoId}/query`;
  try {
    const r = await f(url, { method: "POST", headers: { authorization: `Bearer ${d.token}`, "content-type": "application/json" }, body: JSON.stringify({ sql }) });
    const j = (await r.json().catch(() => null)) as { success?: boolean; errors?: Array<{ message?: string }> } | null;
    const ok = r.ok && j?.success === true;
    return { status: r.status, ok, mensagem: ok ? "" : (j?.errors?.map((e) => e.message).join("; ") ?? `HTTP ${r.status}`) };
  } catch (e) {
    return { status: 0, ok: false, mensagem: e instanceof Error ? e.message : String(e) };
  }
}

/** Aplica um script SQL em pedidos, na ordem; cada pedido com retentativas. Falha esgotada lança. */
export async function aplicarSql(d: Destino, sql: string, rotulo: string, o: OpcoesDeAplicacao = {}): Promise<{ pedidos: number; instrucoes: number }> {
  const tentativas = o.tentativas ?? 4;
  const base = o.esperaBaseMs ?? 15_000;
  const esperar = o.esperar ?? dormir;
  const log = o.log ?? ((m: string) => console.log(m));
  const f = o.fetch ?? fetch;
  const instrucoes = dividirEmInstrucoes(sql);
  const pedidos = agruparEmPedidos(instrucoes, o.maxBytes ?? MAX_BYTES_PEDIDO);
  for (let p = 0; p < pedidos.length; p++) {
    for (let t = 1; ; t++) {
      const r = await umPedido(d, pedidos[p]!, f);
      if (r.ok) break;
      const passageira = falhaPassageira(r.status, r.mensagem);
      if (!passageira || t >= tentativas) {
        throw new Error(`${rotulo}: pedido ${p + 1}/${pedidos.length} não aplicou (${passageira ? `${t} tentativa(s)` : "erro de SQL, sem repetir"}): ${r.mensagem}`);
      }
      const ms = base * t;
      log(`${rotulo}: pedido ${p + 1}/${pedidos.length} falhou (${r.mensagem}); nova tentativa em ${ms / 1000}s`);
      await esperar(ms);
    }
    if (p < pedidos.length - 1) await esperar(o.pausaMs ?? PAUSA_ENTRE_PEDIDOS_MS);
  }
  log(`${rotulo}: ${instrucoes.length} instruções em ${pedidos.length} pedido(s) pela /query`);
  return { pedidos: pedidos.length, instrucoes: instrucoes.length };
}

/** O `database_id` do banco `nome` no wrangler.toml (bloco [[d1_databases]]). */
export function idDoBanco(toml: string, nome: string): string | undefined {
  for (const bloco of toml.split(/\[\[d1_databases\]\]/).slice(1)) {
    const corpo = bloco.split(/\n\s*\[/)[0]!;
    if (new RegExp(`database_name\\s*=\\s*"${nome}"`).test(corpo)) return /database_id\s*=\s*"([^"]+)"/.exec(corpo)?.[1];
  }
  return undefined;
}

async function main(arquivos: string[]): Promise<void> {
  if (!arquivos.length) {
    console.error("uso: aplicar-d1.ts <arquivo.sql> [...]");
    process.exit(2);
  }
  const nome = process.env.D1_DATABASE || "senado-ecidadania";
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const contaId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const raiz = join(fileURLToPath(import.meta.url), "..", "..");
  const bancoId = process.env.D1_DATABASE_ID || idDoBanco(readFileSync(join(raiz, "wrangler.toml"), "utf8"), nome);
  if (!token || !contaId || !bancoId) {
    console.warn(
      `::warning::sem CLOUDFLARE_API_TOKEN/CLOUDFLARE_ACCOUNT_ID/database_id — aplicando pelo import do wrangler (--file), que deixa o banco ` +
        "indisponível para as leituras durante cada arquivo",
    );
    for (const f of arquivos) execFileSync("npx", ["wrangler", "d1", "execute", nome, "--remote", "--yes", `--file=${f}`], { stdio: "inherit", shell: process.platform === "win32" });
    return;
  }
  const opcoes: OpcoesDeAplicacao = {
    tentativas: Number(process.env.D1_APPLY_ATTEMPTS) || 4,
    esperaBaseMs: (Number(process.env.D1_APPLY_DELAY_S) || 15) * 1000,
  };
  for (const f of arquivos) {
    console.log(`Applying ${f}`);
    await aplicarSql({ contaId, bancoId, token }, readFileSync(f, "utf8"), f, opcoes);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`::error::${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  });
}
