/**
 * D1-backed reads for the e-Cidadania tools (P2 step 4).
 *
 * List/analysis tools read the latest snapshot from ecidadania_current (populated by the Cron),
 * degrading gracefully so they NEVER break and NEVER serve stale data silently:
 *   - D1 fresh           -> serve D1            (possivelDesatualizacao: false)
 *   - D1 stale / empty   -> fall back to live   (possivelDesatualizacao: false; fonte: "ao-vivo";
 *                           amostraParcial: true + aviso — the live path is only the portal's
 *                           highlights, never the full set)
 *   - live also fails    -> serve stale D1 if any, flagged (possivelDesatualizacao: true), else rethrow
 *
 * Detail tools (obter_*) stay live for freshness and write their richer payload through to
 * ecidadania_detalhe fire-and-forget (ctx.waitUntil), deduped by content_hash.
 */

import { SITE_URL } from "../institutional.js";
import { logger } from "../utils/logger.js";
import { contentHash, type Entidade } from "./pipeline.js";

/**
 * Registra uma leitura do D1 que falhou e foi contornada. Até a 3.33.0 esses `catch` eram mudos: logo depois
 * do deploy da 3.33.0 (30/11/2026) consultas e ideias responderam com a amostra ao vivo de 5 itens e não houve
 * como saber por quê. Os logs do Worker são persistidos (`[observability.logs]`): procure `d1_leitura_falhou`.
 */
export function avisarFalhaDoD1(leitura: string, erro: unknown): void {
  logger.warn("d1_leitura_falhou", { leitura, erro: erro instanceof Error ? `${erro.name}: ${erro.message}` : String(erro) });
}

/**
 * Erro do D1 que passa sozinho em segundos. O caso medido (30/11/2026, logs do Worker): cada arquivo que as
 * ingestões aplicam com `wrangler d1 execute --file` (o caminho de import) deixa o banco recusando leituras
 * com "D1 DB is overloaded. Too many resources consumed within a 10 second window" por alguns segundos —
 * ~16 janelas por run, 6 ingestões por dia. Os demais são as quedas de conexão/reinício que a Cloudflare
 * documenta como retentáveis.
 */
const ERRO_PASSAGEIRO_DO_D1 =
  /overloaded|unavailable|Network connection lost|connection reset|reset because its code was updated|storage caused object to be reset|internal error|timed? ?out/i;

export function erroPassageiroDoD1(erro: unknown): boolean {
  return ERRO_PASSAGEIRO_DO_D1.test(erro instanceof Error ? erro.message : String(erro));
}

/**
 * Esperas antes de cada nova tentativa, quando o erro é passageiro: somam ~6,5 s, mais que a janela medida de
 * um import (~5 s). Uma tentativa imediata (3.33.1) caía dentro da mesma janela. Erro de outro tipo (SQL
 * errado, tabela ausente) tenta UMA vez mais, sem esperar, e desiste — esperar não o conserta.
 */
export const ESPERAS_D1_MS = [500, 1_000, 2_000, 3_000] as const;

let esperar = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Só para testes: troca a espera real (devolve a função de antes). */
export function _trocarEsperaDoD1(f: (ms: number) => Promise<void>): (ms: number) => Promise<void> {
  const antes = esperar;
  esperar = f;
  return antes;
}

/**
 * Uma leitura do D1 que não desiste na primeira falha: falha passageira não derruba a lista para a amostra
 * ao vivo (nem para a leitura mais pesada do acervo). Toda falha vai ao log com o número da tentativa.
 */
export async function lerD1ComRetentativa<T>(leitura: string, f: () => Promise<T>): Promise<T> {
  for (let tentativa = 1; ; tentativa++) {
    try {
      return await f();
    } catch (e) {
      const passageiro = erroPassageiroDoD1(e);
      const espera = passageiro ? ESPERAS_D1_MS[tentativa - 1] : tentativa === 1 ? 0 : undefined;
      if (espera === undefined) throw e;
      avisarFalhaDoD1(`${leitura} (tentativa ${tentativa}${passageiro ? `, nova em ${espera} ms` : ""})`, e);
      if (espera > 0) await esperar(espera);
    }
  }
}

export interface ReadMeta {
  fonte: "d1" | "ao-vivo" | "d1-stale";
  lastScrapedAt: string | null;
  possivelDesatualizacao: boolean;
  motivo?: string;
  /** true quando a lista é só a amostra ao vivo (destaques do portal), não o conjunto. */
  amostraParcial?: true;
  /** Diz ao leitor, em pt-BR, o que a amostra parcial deixa de fora. */
  aviso?: string;
}

// O servidor do Senado aceita MCP na raiz do endereço público.
export const SERVIDOR_HOSPEDADO_MCP = SITE_URL;

/**
 * O aviso da amostra ao vivo. Até a 3.28.0 o caminho ao vivo devolvia os ~5 destaques do
 * portal com `possivelDesatualizacao: false` e nada mais: no canal stdio (pacote npm, sem
 * D1) "consultas abertas" eram 5 de ~7,7 mil, encerradas/convertidas saíam VAZIAS e as
 * análises (consenso, polarização, ranking) corriam sobre essas 5 — tudo com cara de
 * resposta completa (achado da camada 2 do plano de quatro camadas, 30/11/2026). A amostra
 * continua útil (é o que está em destaque agora); o que não pode é passar por conjunto.
 */
export function avisoAmostraParcial(n: number, motivo: string): string {
  const porque =
    motivo === "d1-indisponivel"
      ? "este canal (pacote npm / stdio) não tem o acervo do projeto"
      : "o acervo do projeto está indisponível ou desatualizado neste momento";
  const onde =
    motivo === "d1-indisponivel"
      ? ` Consulte também o acervo disponível no servidor hospedado (${SERVIDOR_HOSPEDADO_MCP}).`
      : motivo === "d1-falhou"
        ? " A leitura do acervo falhou agora (falha passageira do banco): repita a chamada em instantes para consultar o acervo."
        : "";
  return (
    `Lista PARCIAL: ${porque}. ` +
    (n === 0
      ? "O portal e-Cidadania não trouxe destaques para este recorte. A lista vazia NÃO significa que ele não exista. "
      : `A amostra reúne ${n === 1 ? "o item" : `os ${n} itens`} em destaque no portal e-Cidadania antes dos filtros e da paginação. `) +
    `Contagens, rankings e análises valem só para esta amostra. Pode haver outros resultados.${onde}`
  );
}

export function isStale(lastScrapedAt: string | null, maxMin: number, now: Date = new Date()): boolean {
  if (!lastScrapedAt) return true;
  const ageMin = (now.getTime() - new Date(lastScrapedAt).getTime()) / 60000;
  return ageMin > maxMin;
}

/**
 * Latest successful *full-refresh* timestamp for an entity. Only `status='ok'` runs count — this
 * deliberately excludes the 2h `'ok-metrica'` highlight ticks that refresh ~5 hot consultas, so the
 * freshness signal reflects the (weekly) corpus run rather than being inflated by the hot rows while
 * the long tail is days old. Same `status='ok'` filter that protects the classifyRun baseline.
 */
export async function lastGoodRunAt(db: D1Database, entidade: Entidade): Promise<string | null> {
  const r = await db
    .prepare("SELECT run_at FROM ecidadania_scrape_runs WHERE entidade = ? AND status = 'ok' ORDER BY id DESC LIMIT 1")
    .bind(entidade)
    .first<{ run_at: string }>();
  return r?.run_at ?? null;
}

/** Uma única linha do corpus, pela chave primária. Recusa um payload de outra matéria. */
export async function readCurrentItem(db: D1Database, entidade: Entidade, id: number) {
  const linha = await db.prepare("SELECT scraped_at, payload_json FROM ecidadania_current WHERE entidade = ? AND entity_id = ?")
    .bind(entidade, id).first<{ scraped_at: string; payload_json: string }>();
  if (!linha) return null;
  const item = JSON.parse(linha.payload_json);
  if (item?.id !== id) throw new Error("Identificador do corpus divergente");
  return { item, scrapedAt: linha.scraped_at };
}

/** Read all current rows for an entity; items are the parsed normalized payloads. */
export async function readCurrent(
  db: D1Database,
  entidade: Entidade,
  comOrigemResumo = false,
): Promise<{ items: any[]; lastScrapedAt: string | null }> {
  const res = await db
    .prepare("SELECT scraped_at, payload_json FROM ecidadania_current WHERE entidade = ?")
    .bind(entidade)
    .all<{ scraped_at: string; payload_json: string }>();
  const rows = res.results ?? [];
  let lastScrapedAt: string | null = null;
  const items = rows.map((r) => {
    if (!lastScrapedAt || r.scraped_at > lastScrapedAt) lastScrapedAt = r.scraped_at;
    const item = JSON.parse(r.payload_json);
    if (comOrigemResumo || entidade === "eventos") {
      item.origemResumo = "corpus";
      item.coletadoEmResumo = r.scraped_at;
    }
    if (entidade === "eventos" && item.comentarios != null) {
      item.origemComentarios = "corpus";
      item.coletadoEmComentarios = r.scraped_at;
    }
    return item;
  });
  return { items, lastScrapedAt };
}

/**
 * One current row of an entity: its denormalized `status` and when it was scraped, or null when the id
 * is not in the corpus (or D1 is absent/unavailable — the caller then derives what it needs).
 */
export async function readCurrentStatus(
  db: D1Database | undefined,
  entidade: Entidade,
  entityId: number,
): Promise<{ status: string; scrapedAt: string } | null> {
  if (!db) return null;
  try {
    const row = await lerD1ComRetentativa("readCurrentStatus", () =>
      db
        .prepare("SELECT status, scraped_at FROM ecidadania_current WHERE entidade = ? AND entity_id = ?")
        .bind(entidade, entityId)
        .first<{ status: string | null; scraped_at: string }>(),
    );
    return row && row.status ? { status: row.status, scrapedAt: row.scraped_at } : null;
  } catch (e) {
    avisarFalhaDoD1("readCurrentStatus", e);
    return null;
  }
}

/**
 * Resolve a list with the D1-first / live-fallback policy above.
 * `liveScrape` is the existing live path (e.g. listarConsultasInternal).
 *
 * `opts.fallbackOnStale` (default true) controls what happens when D1 has rows but is stale:
 *   - true  (ideias/eventos): try the live scrape, which returns the same full set the Cron uses —
 *     no coverage loss; on live failure serve the stale D1 flagged.
 *   - false (consultas full corpus): NEVER fall back to the live highlight scrape on mere staleness,
 *     because that would collapse the full corpus back to the ~5-item highlight set (the original
 *     coverage bug). Serve the corpus from D1 flagged (possivelDesatualizacao=true); the live path
 *     is reserved for an empty/unavailable D1 (cold start).
 *
 * Freshness is taken from the latest `status='ok'` run (`lastGoodRunAt`) so the 2h `'ok-metrica'`
 * highlight ticks can't mask a stale corpus; it falls back to the max row `scraped_at` only when no
 * run row exists yet.
 */
export async function resolveList(
  db: D1Database | undefined,
  entidade: Entidade,
  staleMaxMin: number,
  liveScrape: () => Promise<any[]>,
  now: Date = new Date(),
  opts: { fallbackOnStale?: boolean; entityId?: number; comOrigemResumo?: boolean } = {},
): Promise<{ items: any[]; meta: ReadMeta }> {
  const fallbackOnStale = opts.fallbackOnStale ?? true;
  let d1Items: any[] = [];
  let lastScrapedAt: string | null = null;
  let d1Falhou = false;

  if (db) {
    try {
      // A busca histórica exata deve continuar indexada mesmo sem a projeção diária.
      const cur = await lerD1ComRetentativa(`readCurrent:${entidade}`, async () => {
        if (opts.entityId === undefined) return { ...await readCurrent(db, entidade, opts.comOrigemResumo), semCorrespondencia: false };
        const linha = await readCurrentItem(db, entidade, opts.entityId);
        // Ausência do código num acervo existente e acervo vazio têm avisos diferentes.
        const semCorrespondencia = !linha && !!await db.prepare("SELECT 1 FROM ecidadania_current WHERE entidade = ? LIMIT 1")
          .bind(entidade).first();
        return { items: linha ? [linha.item] : [], lastScrapedAt: linha?.scrapedAt ?? null, semCorrespondencia };
      });
      d1Items = cur.items;
      const goodRunAt = await lerD1ComRetentativa(`lastGoodRunAt:${entidade}`, () => lastGoodRunAt(db, entidade));
      // Corpus entities (fallbackOnStale:false) take freshness from the corpus 'ok' run ONLY: with no
      // such run yet (cold start, lastGoodRunAt=NULL) we must NOT trust the row-max scraped_at — the 2h
      // metric splice could have inserted fresh hot rows without a corpus run, which would falsely read
      // as fresh. NULL → stale → the corpus is served flagged below. Other entities keep the row-max
      // fallback (their 'ok' runs and rows advance together every 2h).
      lastScrapedAt = fallbackOnStale ? (goodRunAt ?? cur.lastScrapedAt) : goodRunAt;
      if (cur.semCorrespondencia) {
        const velha = isStale(lastScrapedAt, staleMaxMin, now);
        return { items: [], meta: { fonte: velha ? "d1-stale" : "d1", lastScrapedAt, possivelDesatualizacao: velha,
          ...(velha && { motivo: "corpus-desatualizado" }) } };
      }
      if (d1Items.length > 0 && !isStale(lastScrapedAt, staleMaxMin, now)) {
        return { items: d1Items, meta: { fonte: "d1", lastScrapedAt, possivelDesatualizacao: false } };
      }
    } catch (e) {
      // D1 read failed twice — fall back to live, saying so (motivo "d1-falhou", not "d1-vazio").
      avisarFalhaDoD1(`resolveList:${entidade}`, e);
      d1Falhou = true; // itens já lidos (só lastGoodRunAt falhou) seguem valendo abaixo
    }
  }

  // D1 has the corpus but is stale, and this entity must not collapse to the live highlight set:
  // serve the (flagged) corpus rather than a tiny live sample.
  if (!fallbackOnStale && d1Items.length > 0) {
    return {
      items: d1Items,
      meta: { fonte: "d1-stale", lastScrapedAt, possivelDesatualizacao: true, motivo: "corpus-desatualizado" },
    };
  }

  // D1 stale, empty, or unavailable → fall back to live (fresh).
  try {
    const live = await liveScrape();
    const motivo = !db ? "d1-indisponivel" : d1Falhou ? "d1-falhou" : d1Items.length === 0 ? "d1-vazio" : "d1-desatualizado";
    return {
      items: live,
      meta: {
        fonte: "ao-vivo",
        // The items were scraped NOW, so this is their age — not the stale D1's `lastScrapedAt`
        // read above (until 3.18.2 it leaked here, and the tools' provenance said the live data
        // was as old as the corpus, or carried no instant at all). An empty live list extracted
        // nothing (consultas_votos' live path is a no-op `[]`), so it claims no instant.
        lastScrapedAt: live.length > 0 ? new Date().toISOString() : null,
        possivelDesatualizacao: false,
        motivo,
        amostraParcial: true,
        aviso: avisoAmostraParcial(live.length, motivo),
      },
    };
  } catch (liveErr) {
    // Live failed too. Better to serve stale D1 (flagged) than nothing; only error if D1 is empty.
    if (d1Items.length > 0) {
      return {
        items: d1Items,
        meta: { fonte: "d1-stale", lastScrapedAt, possivelDesatualizacao: true, motivo: "raspagem-ao-vivo-falhou" },
      };
    }
    throw liveErr;
  }
}

/**
 * Fire-and-forget write-through of an obter_* detail payload into ecidadania_detalhe.
 * Never affects the tool response: scheduled on ctx.waitUntil, deduped by content_hash, errors swallowed.
 */
export function writeDetalheThrough(
  db: D1Database | undefined,
  ctx: { waitUntil(p: Promise<unknown>): void } | undefined,
  entidade: Entidade,
  entityId: number,
  payloadObj: Record<string, unknown>,
): void {
  if (!db || !ctx) return;
  ctx.waitUntil(
    (async () => {
      try {
        const payloadJson = JSON.stringify(payloadObj);
        const hash = contentHash(payloadJson);
        const existing = await db
          .prepare("SELECT content_hash FROM ecidadania_detalhe WHERE entidade = ? AND entity_id = ?")
          .bind(entidade, entityId)
          .first<{ content_hash: string }>();
        if (existing && existing.content_hash === hash) return; // unchanged — skip
        await db
          .prepare(
            "INSERT INTO ecidadania_detalhe (entidade, entity_id, scraped_at, content_hash, source_url, payload_json) " +
              "VALUES (?,?,?,?,?,?) ON CONFLICT(entidade, entity_id) DO UPDATE SET " +
              "scraped_at=excluded.scraped_at, content_hash=excluded.content_hash, source_url=excluded.source_url, payload_json=excluded.payload_json",
          )
          .bind(entidade, entityId, new Date().toISOString(), hash, String(payloadObj.url ?? ""), payloadJson)
          .run();
      } catch {
        // Write-through is best-effort observability of detail; never surface failures.
      }
    })(),
  );
}

/** Mesmo critério do monitor do acervo. Um pulo da volta anterior continua
 * pendente até o cursor passar pela posição. A página não identifica uma ideia. */
export async function coberturaDoArquivo(db: D1Database) {
  try {
    const linha = await lerD1ComRetentativa("arquivoIdeias", () =>
      db.prepare(`SELECT c.last_entity_id AS pagina, c.full_passes AS volta,
        (SELECT last_entity_id FROM ecidadania_detalhe_cursor WHERE entidade='ideias-s7-falha') AS falha,
        (SELECT count(*) FROM ecidadania_detalhe_cursor p
          WHERE p.entidade GLOB 'ideias-s7-pulo-p[0-9]*' AND
          (p.full_passes=c.full_passes OR
          (p.full_passes=c.full_passes-1 AND p.last_entity_id>c.last_entity_id))) AS pendentes
        FROM ecidadania_detalhe_cursor c WHERE c.entidade='ideias-s7'`)
        .first<{ pagina: number; volta: number; falha: number | null; pendentes: number }>());
    if (!linha || !Number.isSafeInteger(linha.pagina) || !Number.isSafeInteger(linha.volta)) return null;
    return { paginaComFalha: linha.falha && linha.falha > 0 ? linha.falha : null,
      paginasARevisitar: linha.pendentes };
  } catch (e) {
    avisarFalhaDoD1("arquivoIdeias", e);
    return null;
  }
}
