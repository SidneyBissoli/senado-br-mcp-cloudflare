/**
 * e-Cidadania scraper — isolated data-acquisition + normalization boundary (P2).
 *
 * Two acquisition modes:
 *   - REST JSON (lists): /restcolecaomais{materia,ideia,audiencia} — clean JSON, low fragility.
 *   - HTML scrape (detail): /visualizacao{materia,ideia,audiencia} — regex over the HTML string
 *     (no cheerio — Workers compatible; no HTMLRewriter — the regex parsers are tested and work).
 *
 * Everything here is pure parsing + fetch, with no MCP/tool/cache dependency, so it can be
 * driven by the Cron pipeline (step 3) and covered by fixture-based contract tests.
 */

import { UpstreamError as PkgUpstreamError } from "@sbissoli/mcp-upstream";
import { UPSTREAM_TIMEOUT_MS } from "../types.js";
import { USER_AGENT } from "../version.js";
import { CorpoForaDoPrazoError, PrazoDoCorpo, upstreamResponse, upstreamIo } from "../throttle/upstream.js";
import type { ErrorClass } from "../call-shape.js";
import { eventoEmAberto, situacaoDaClasse, situacaoDoId } from "./evento-situacao.js";
import { apagarComMotivo, lerBrNum, mesclarCampo } from "./mesclar.js";
import { lerIdeiaDetalhe, type IdeiaDetalhe, type ProposicaoDaIdeia } from "./ideia-detalhe.js";

export const ECIDADANIA_BASE = "https://www12.senado.leg.br/ecidadania";

/**
 * Error carrying a `retryable` flag, mirroring UpstreamError so the tool layer
 * (`errorFrom` / `ecidadaniaError`) can surface it. e-Cidadania has its own fetch
 * (not `upstreamFetch`), so transient conditions are classified here: 5xx / 429 /
 * timeout / network → retryable; 4xx → not.
 */
/**
 * `classe`, quando dada, é a classe de telemetria decidida pelo TIPO da falha
 * (ver `CLASSE_DO_ERRO` em src/call-shape.ts). Medido em 30/09/2026: pela
 * frase, "falha de rede ao acessar" e "retornou HTTP 429/400/403" caíam em
 * `outro`. Sem ela, vale a frase, como sempre.
 */
export function ecidadaniaFetchError(message: string, retryable: boolean, classe?: ErrorClass, hint?: string): Error {
  return Object.assign(new Error(message), classe ? { retryable, classe } : { retryable }, hint ? { hint } : {});
}
/** A página pedida não existe no portal (404) ou foi retirada (410): resposta da fonte, não falha de ida. */
export function ehPaginaRemovida(e: unknown): boolean {
  return (e as { classe?: unknown } | null)?.classe === "nao_encontrado";
}

const isTransientStatus = (status: number) => status >= 500 || status === 429;

/**
 * Fetch an HTML page from e-Cidadania with descriptive errors.
 * `opts.ajax` sends the XHR headers the internal `ajax*` fragment endpoints expect
 * (`X-Requested-With: XMLHttpRequest`, wider `Accept`).
 * `opts.prazoMs`: teto curto por tentativa (cabeçalhos + corpo), com UMA repetição se a falha for
 * transitória, timeout incluído (ver `PRAZO_LEITURA_DE_AGORA_MS`).
 */
export async function fetchPage(
  path: string,
  opts: { ajax?: boolean; allowEmpty?: boolean; prazoMs?: number } = {},
): Promise<string> {
  const ida = () => idaEcidadania(
    path,
    opts.ajax
      ? { Accept: "text/html,*/*", "User-Agent": USER_AGENT, "X-Requested-With": "XMLHttpRequest" }
      : { Accept: "text/html", "User-Agent": USER_AGENT },
    "e-Cidadania",
    opts.prazoMs,
  );
  let text: string;
  try {
    text = await ida();
  } catch (e) {
    if (opts.prazoMs === undefined || !(e as { retryable?: boolean }).retryable) throw e;
    await upstreamIo.sleep(ESPERA_DA_REPETICAO_MS);
    text = await ida();
  }
  // AJAX comment fragments are legitimately empty for events with zero comments — allowEmpty
  // lets the caller treat "" as a valid (empty) result instead of a transient failure.
  if (!opts.allowEmpty && !text.trim()) {
    throw ecidadaniaFetchError(`e-Cidadania retornou página vazia para ${path}`, true);
  }
  return text;
}

/**
 * Fetch JSON from an e-Cidadania REST endpoint with validation.
 * Ensures the response is valid JSON and an array.
 */
export async function fetchEcidadaniaJson(endpoint: string): Promise<any[]> {
  const corpo = await idaEcidadania(
    endpoint,
    { Accept: "application/json", "User-Agent": USER_AGENT },
    "e-Cidadania REST API",
  );

  let data: unknown;
  try {
    data = JSON.parse(corpo);
  } catch {
    throw ecidadaniaFetchError(`e-Cidadania REST API retornou JSON inválido para ${endpoint}`, true);
  }

  if (!Array.isArray(data)) {
    // API returned an object or other non-array — wrap or return empty
    if (data && typeof data === "object") return [data];
    return [];
  }
  return data;
}

/**
 * Teto por tentativa das leituras AO VIVO de eventos, que têm a cópia do banco como reserva. Medido em
 * 15/12/2026: 3 de 28 idas do Worker travaram os 10 s inteiros e a resposta saiu com a situação velha,
 * enquanto as boas levam até 1,7 s. Esperar 10 s por uma ida travada e não repetir trocava uma segunda
 * tentativa barata por dado velho. A coleta fora do Worker segue com os 10 s e a repetição dela.
 */
export const PRAZO_LEITURA_DE_AGORA_MS = 4_000;
const ESPERA_DA_REPETICAO_MS = 300;

/**
 * A ida ao portal, pelo fetch comum do portfólio (desde a 3.11.0; antes um
 * `fetch` cru com timeout de 10 s e sem retry). Mesma política da API do Senado
 * (`upstreamSenado`: teto 10 s, 5xx/429/rede repetem, timeout não) e mesmo
 * coletor da chamada de tool — o detalhe raspado ao vivo entra no `retrieval`
 * do bloco e-Cidadania. No cron (`scheduled`, fora de uma chamada) o coletor é
 * descartável e a política vale igual. O token bucket NÃO se aplica: é outro
 * host, e o portal nunca passou por ele. As mensagens e o `retryable` são os
 * de antes — `ecidadaniaError` (tools) e o pipeline os leem.
 *
 * Devolve o CORPO, lido aqui sob o que sobra dos 10 s (`PrazoDoCorpo`): no modo
 * `response` o pacote só cobre até os cabeçalhos, e um portal que trava no
 * corpo pendurava a chamada (e o cron) sem prazo.
 */
async function idaEcidadania(path: string, headers: Record<string, string>, rotulo: string, prazoMs?: number): Promise<string> {
  const url = `${ECIDADANIA_BASE}${path}`;
  const prazo = new PrazoDoCorpo(prazoMs);
  const foraDoPrazo = () =>
    ecidadaniaFetchError(`${rotulo}: timeout (${(prazoMs ?? UPSTREAM_TIMEOUT_MS) / 1000}s) ao acessar ${path}`, true, "fonte");
  let resp: Response;
  try {
    resp = await upstreamResponse(url, {
      headers, signal: prazo.signal,
      // Com prazo curto, uma tentativa por ida: quem repete é `fetchPage`, e o corpo ainda cabe no prazo.
      ...(prazoMs === undefined ? {} : { timeoutMs: prazoMs, retries: 0 }),
    });
  } catch (e) {
    if (!(e instanceof PkgUpstreamError)) throw e;
    switch (e.kind) {
      case "timeout":
      case "aborted":
        throw foraDoPrazo();
      case "network": {
        const causa = e.cause instanceof Error ? e.cause.message : String(e.cause ?? "desconhecido");
        throw ecidadaniaFetchError(`${rotulo}: falha de rede ao acessar ${path} (${causa})`, true, "fonte");
      }
      default: {
        const status = e.status ?? 502;
        if (status === 410) {
          // 410 Gone = o portal REMOVEU o recurso (medido 06/10/2026: ideias retiradas respondem 410
          // com "Ideia Legislativa não encontrada!", de forma estável). Não é parâmetro errado nem
          // fonte fora do ar — a mensagem genérica abaixo dizia as duas coisas.
          throw ecidadaniaFetchError(
            // Sem ponto final: `ecidadaniaError` acrescenta ". As demais funcionalidades…".
            `${rotulo}: o recurso ${path} foi removido do portal (HTTP 410). O identificador existiu, mas não está mais publicado; não é erro de parâmetro nem indisponibilidade da fonte`,
            false,
            "nao_encontrado",
            "Não repita a chamada nem corrija o identificador: o portal retirou o recurso. Se for uma ideia legislativa, o último estado conhecido segue no corpus: `senado_ecidadania_listar_ideias` com `status: \"removida\"`.",
          );
        }
        throw ecidadaniaFetchError(
          `${rotulo} retornou HTTP ${status} para ${path}`,
          isTransientStatus(status),
          status === 404 ? "nao_encontrado" : "fonte",
        );
      }
    }
  }
  try {
    return await prazo.texto(resp);
  } catch (e) {
    if (e instanceof CorpoForaDoPrazoError) throw foraDoPrazo();
    throw e;
  }
}

/** Parse Brazilian number: 1.234.567 -> 1234567. Ausente/lixo → 0: NÃO use em escritor do corpus (ver `lerBrNum`). */
export function parseBrNum(s: string): number {
  return parseInt(s.replace(/\./g, ""), 10) || 0;
}

/** Extract ID from href like visualizacaomateria?id=1234 */
export function extractId(href: string): number | null {
  const m = href.match(/id=(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

/** Normalize href from e-Cidadania pages (handles leading spaces and duplicate /ecidadania/ prefix). */
export function normalizeEcidadaniaUrl(href: string, type: "visualizacaomateria" | "visualizacaoideia" | "visualizacaoaudiencia"): string {
  const idMatch = href.match(/id=(\d+)/);
  if (idMatch) return `${ECIDADANIA_BASE}/${type}?id=${idMatch[1]}`;
  return `${ECIDADANIA_BASE}/${href.trim().replace(/^\/?ecidadania\//, "").replace(/^\//, "")}`;
}

/** Strip HTML tags from a string. */
export function stripHtml(html: string): string {
  return html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

/** Extract date DD/MM/YY or DD/MM/YYYY -> YYYY-MM-DD */
export function extractDate(text: string): string | null {
  const m = text.match(/(\d{2})\/(\d{2})\/(\d{2,4})/);
  if (!m) return null;
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${year}-${m[2]}-${m[1]}`;
}

export function extractTime(text: string): string | null {
  const m = text.match(/(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : null;
}

// ── Consultas ─────────────────────────────────────────────────────────────

export interface ConsultaResumo {
  id: number; materia: string; ementa: string;
  votosSim: number | null; votosNao: number | null; totalVotos: number | null;
  percentualSim: number | null; percentualNao: number | null;
  /** Detail-enriched fields (v2). Public agents — name kept. Null until the detail crawl fills them. */
  autoria: string | null;
  relator: string | null;
  status: string | null; url: string;
}

/**
 * Canonical `ConsultaResumo` builder — the single source of the object's field order and the
 * percentual rounding. Both writers into `ecidadania_current` go through this so the JSON payload
 * (and therefore `contentHash`) is byte-identical for identical inputs: the 2h highlight Cron
 * (`listarConsultasInternal`, REST source) and the weekly full-corpus ingestion job (HTML listing
 * source). Diverging field order or rounding here would make every row read as "changed" forever,
 * bloating `ecidadania_history` and defeating change detection.
 *
 * `totalVotos` is taken from the caller when provided (the REST endpoint reports its own total,
 * which may differ slightly from votosSim+votosNao) and otherwise derived as votosSim+votosNao.
 * Percentuais are always derived here with `Math.round` (inteiro) — é o que fica GRAVADO, e mudar o
 * arredondamento aqui mudaria o `contentHash` de toda linha. A RESPOSTA das tools recalcula com uma casa
 * (`comPercentuaisDeUmaCasa`), como o dataset publica: o ao vivo dava 67 onde a camada 3 dá 66,7.
 */
/** Percentual de votos com uma casa decimal — a mesma conta do dataset (`scripts/publicacao/comum.ts`); 0 sem votos. */
export function percentualDeVotos(parte: number, total: number): number {
  return total > 0 ? Math.round((parte / total) * 1000) / 10 : 0;
}

/**
 * A consulta com `percentualSim`/`percentualNao` recalculados com uma casa, a partir dos votos que ela traz.
 * Para o que vem do corpus ou da leitura ao vivo (gravados inteiros); a camada 3 já vem com uma casa.
 */
export function comPercentuaisDeUmaCasa<T extends { votosSim?: unknown; votosNao?: unknown; totalVotos?: unknown }>(c: T): T {
  const { votosSim, votosNao, totalVotos } = c;
  if (typeof votosSim !== "number" || typeof votosNao !== "number" || typeof totalVotos !== "number" ||
      votosSim < 0 || votosNao < 0 || totalVotos <= 0 || votosSim + votosNao !== totalVotos)
    return { ...c, percentualSim: null, percentualNao: null };
  return { ...c, percentualSim: percentualDeVotos(votosSim, totalVotos), percentualNao: percentualDeVotos(votosNao, totalVotos) };
}

export function buildConsultaResumo(fields: {
  id: number; materia?: string; ementa?: string;
  votosSim: number | null; votosNao: number | null; totalVotos?: number | null;
  autoria?: string | null; relator?: string | null;
  status?: string | null; url?: string;
}): ConsultaResumo {
  const votosSim = fields.votosSim;
  const votosNao = fields.votosNao;
  const totalVotos = fields.totalVotos === undefined ? somaPublicada(votosSim, votosNao) : fields.totalVotos;
  const { percentualSim, percentualNao } = percentuaisInteiros(votosSim, votosNao, totalVotos);
  return {
    id: fields.id,
    materia: fields.materia || "",
    ementa: fields.ementa || "",
    votosSim,
    votosNao,
    totalVotos,
    percentualSim,
    percentualNao,
    autoria: fields.autoria ?? null,
    relator: fields.relator ?? null,
    status: fields.status ?? null,
    url: fields.url || `${ECIDADANIA_BASE}/visualizacaomateria?id=${fields.id}`,
  };
}

/** Campos detail-only da consulta para o corpus (v2). Agentes públicos — nome mantido. */
export interface ConsultaDetalheCorpus {
  autoria: string | null;
  relator: string | null;
}

/**
 * Pure parser of a consulta detail page (`visualizacaomateria?id=`) for the CORPUS — extracts the
 * public agents `autoria`/`relator` (name kept, per the privacy posture). Shares the anchors of
 * `obterConsultaInternal`.
 */
export function parseConsultaDetalheCorpus(html: string): ConsultaDetalheCorpus {
  const autorMatch = html.match(/<b>\s*Autoria:?\s*<\/b>\s*<span>([^<]+)<\/span>/i);
  const relatorMatch = html.match(/<b>\s*Relator(?:a)?:?\s*<\/b>\s*<span>([^<]+)<\/span>/i);
  return {
    autoria: autorMatch ? stripHtml(autorMatch[1]) || null : null,
    relator: relatorMatch ? stripHtml(relatorMatch[1]) || null : null,
  };
}

/** Fetch + parse the corpus-facing consulta detail (autoria/relator). */
export async function obterConsultaDetalheCorpus(id: number): Promise<ConsultaDetalheCorpus> {
  const html = await fetchPage(`/visualizacaomateria?id=${id}`);
  return parseConsultaDetalheCorpus(html);
}

/**
 * Leitura crua de um destaque REST de consulta, para o splice de 2 h: contagem que não veio fica
 * `null` (`lerBrNum`), nunca 0 — o splice mantém a guardada em vez de gravar o 0 inventado.
 */
export interface ConsultaDestaque {
  id: number; materia: string; ementa: string;
  votosSim: number | null; votosNao: number | null; totalVotos: number | null;
}

function idDoDestaque(id: unknown): number {
  if (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0)
    throw ecidadaniaFetchError("Destaque do e-Cidadania sem identificador válido.", false, "fonte");
  return id;
}

export async function lerDestaquesConsultas(): Promise<ConsultaDestaque[]> {
  const data = await fetchEcidadaniaJson("/restcolecaomaismateria");
  return data.map((item: any) => ({
    id: idDoDestaque(item.id),
    materia: item.identificacaoBasica || "",
    ementa: item.ementa || "",
    votosSim: lerBrNum(item.votosFavor),
    votosNao: lerBrNum(item.votosContra),
    totalVotos: lerBrNum(item.totalVotos),
  }));
}

export async function listarConsultasInternal(params: { pagina?: number; limite?: number }): Promise<ConsultaResumo[]> {
  const { limite = 20 } = params;
  const data = await lerDestaquesConsultas();

  // O REST de consultas não informa a situação individual. A presença na coleção de
  // destaques é indício de atividade, nunca confirmação de que a votação segue aberta.
  return data.slice(0, limite).map(item => {
    const { votosSim, votosNao } = item;
    const totalVotos = item.totalVotos ?? somaPublicada(votosSim, votosNao);
    return { ...item, totalVotos, ...percentuaisInteiros(votosSim, votosNao, totalVotos),
      status: null, autoria: null, relator: null, url: ECIDADANIA_BASE + "/visualizacaomateria?id=" + item.id };
  });
}

function somaPublicada(sim: number | null, nao: number | null) {
  return sim !== null && nao !== null ? sim + nao : null;
}

function percentuaisInteiros(sim: number | null, nao: number | null, total: number | null) {
  if (sim === null || nao === null || !total) return { percentualSim: null, percentualNao: null };
  return { percentualSim: Math.round(100 * sim / total), percentualNao: Math.round(100 * nao / total) };
}

export async function obterConsultaInternal(id: number) {
  const html = (await fetchPage("/visualizacaomateria?id=" + id)).replace(/<!--[\s\S]*?-->/g, "");
  const text = stripHtml(html);
  const campo = html.match(/<input\b[^>]*\bid=["']materiaId["'][^>]*>/i)?.[0];
  const codigo = campo?.match(/\bvalue=["'](\d+)["']/i)?.[1];

  // Materia short code: <span> inside section.materia-identificacao, e.g. "PLP 183/2019"
  const materiaShortMatch = html.match(/class="materia-identificacao"[\s\S]*?<span>([^<]+)<\/span>/);
  const materia = materiaShortMatch ? stripHtml(materiaShortMatch[1]) : "";

  // Ementa: <b>Ementa: </b><span>...</span>
  const ementaMatch = html.match(/<b>\s*Ementa:?\s*<\/b>\s*<span>([^<]+)<\/span>/i);
  const ementa = ementaMatch ? stripHtml(ementaMatch[1]) : "";

  // Vote counts: inside <figure class="grafico-consulta-publica"><footer>
  // Note: the same classes appear in HTML comments (<!-- -->) with placeholder "10+" values.
  // We must match inside <figure>...</figure> to get the real counts.
  const figureMatch = html.match(/<figure[^>]*class="grafico-consulta-publica"[\s\S]*?<\/figure>/);
  if (!campo || Number(codigo) !== id)
    throw ecidadaniaFetchError("O portal não identificou a consulta solicitada.", false, "fonte");
  const votosSim = lerBrNum(figureMatch?.[0].match(/class="contabilizacao-favor"[^>]*>([^<]+)</)?.[1]);
  const votosNao = lerBrNum(figureMatch?.[0].match(/class="contabilizacao-contra"[^>]*>([^<]+)</)?.[1]);
  const totalVotos = somaPublicada(votosSim, votosNao);

  // Author: <b>Autoria:</b><span>...</span>
  const autorMatch = html.match(/<b>\s*Autoria:?\s*<\/b>\s*<span>([^<]+)<\/span>/i);
  // Relator
  const relatorMatch = html.match(/<b>\s*Relator(?:a)?:?\s*<\/b>\s*<span>([^<]+)<\/span>/i);
  const comentarioMatch = text.match(/(\d+)\s*coment[aá]rio/i);
  const encerrada = /class="[^"]*\btramitacao-encerrada\b[^"]*"/i.test(html);
  const barra = html.match(/<div\b[^>]*id="barra-voto"[^>]*>[\s\S]*?<\/div>/i)?.[0] ?? "";
  const aberta = barra.includes('data-voto="favor"') && barra.includes('data-voto="contra"');
  const status = encerrada === aberta ? null : encerrada ? "encerrada" : "aberta";

  return {
    id, materia, ementa, votosSim, votosNao, totalVotos,
    ...percentuaisInteiros(votosSim, votosNao, totalVotos),
    status,
    url: `${ECIDADANIA_BASE}/visualizacaomateria?id=${id}`,
    autor: autorMatch ? stripHtml(autorMatch[1]) : null,
    relator: relatorMatch ? stripHtml(relatorMatch[1]) : null,
    comissao: null, dataAbertura: null, dataEncerramento: null,
    comentarios: comentarioMatch ? parseInt(comentarioMatch[1]) : null,
    linkMateria: null,
  };
}

// ── Ideias ─────────────────────────────────────────────────────────────

/**
 * Prazo de apoios de uma ideia, em dias. O portal diz que "as ideias ficam abertas por 4 meses"
 * (`/comofuncionaideia`) e publica UMA data só, a "Data limite para receber 20.000 apoios" — é ela
 * que o campo `dataPublicacao` guarda (nome histórico; ver `AVISO_DATAS_IDEIA`). Medido em
 * 09/10/2026 contra a data de proposição de 4 ideias convertidas (base de Pereira, UFPE 2024,
 * github.com/theus0307/dissertacao): a data limite é SEMPRE a proposição + 120 dias exatos —
 * SUG 49/2017 12/09/2017 → 10/01/2018; SUG 43/2019 14/10/2019 → 11/02/2020; SUG 49/2019
 * 31/07/2019 → 28/11/2019; SUG 21/2020 02/06/2020 → 30/09/2020. "4 meses" de calendário erraria
 * em 2 a 3 dias em todas.
 */
export const IDEIA_PRAZO_APOIOS_DIAS = 120;

/**
 * Aviso que acompanha as datas de ideia na saída das tools. Vai JUNTO do dado, não só na descrição
 * da tool: a descrição é lida uma vez, o dado é lido a cada resposta, e a data limite de uma ideia
 * aberta cai no futuro — sem o aviso o leitor conclui que o servidor errou.
 */
export const AVISO_DATAS_IDEIA =
  "dataPublicacao é a data limite para receber os 20.000 apoios, com nome histórico. " +
  "Pode cair no futuro em ideia aberta. dataCriacaoEstimada = data limite menos 120 dias, calculada pelo servidor " +
  "(regra dos 4 meses do portal, medida em 4 ideias de 2017-2020): é estimativa, não dado da fonte. " +
  "dataProposta é a data real quando disponível. Para conferir, use senado_ecidadania_obter_ideia.";

/**
 * Aviso de datas do DETALHE: desde o redesenho de 12/10/2026 a página publica a data de proposição
 * na linha do tempo. `dataCriacaoEstimada` fica por compatibilidade.
 */
export const AVISO_DATAS_IDEIA_DETALHE =
  "dataProposta é a data em que a ideia foi proposta, publicada pela fonte — use esta. dataPublicacao (= prazoApoios) é a " +
  "data limite para receber os 20.000 apoios (o nome do campo é histórico). dataCriacaoEstimada (data limite menos 120 dias, " +
  "calculada pelo servidor) é estimativa mantida por compatibilidade.";

/**
 * Data provável de criação da ideia: data limite (ISO) − `IDEIA_PRAZO_APOIOS_DIAS`. Aritmética em UTC
 * sobre o dia civil (sem fuso, sem horário de verão). Data ausente ou inválida → null, nunca uma data
 * inventada (o `Date` "corrige" 31/02 para 03/03; aqui isso é rejeitado).
 */
export function estimarCriacaoIdeia(dataLimite: string | null | undefined): string | null {
  if (!dataLimite) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataLimite);
  if (!m) return null;
  const [ano, mes, dia] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(ano, mes - 1, dia);
  const d = new Date(t);
  if (Number.isNaN(t) || d.getUTCFullYear() !== ano || d.getUTCMonth() !== mes - 1 || d.getUTCDate() !== dia) return null;
  return new Date(t - IDEIA_PRAZO_APOIOS_DIAS * 86_400_000).toISOString().slice(0, 10);
}

export interface IdeiaResumo {
  id: number; titulo: string; apoios: number | null;
  /**
   * Detail-enriched fields (v2). Null until the detail crawl fills them.
   * `dataPublicacao` is the "Data limite para receber 20.000 apoios" — the only date the portal
   * publishes — NOT the creation date; the name is historical and kept for byte-compatibility of the
   * persisted payload (and of dataset v2). The tools derive `dataCriacaoEstimada` from it at output
   * time (`estimarCriacaoIdeia`); never add it here, or every row would read as "changed".
   */
  dataPublicacao: string | null;
  /** UF do cidadão autor (SEM nome — conteúdo de cidadão). */
  autorUf: string | null;
  descricao: string | null;
  /** Nome histórico: desde a 3.20.0 guarda a Sugestão gerada ("SUG 6/2025"), não um projeto de lei. */
  plConvertido: string | null;
  /**
   * Proposições em que a ideia foi transformada (pela CDH ou adotada por parlamentar), copiadas da
   * linha do tempo, na ordem dela (3.21.0, fase A6). AUSENTE = a página ainda não foi lida pelo leitor
   * de 3.21; `[]` = lida, sem proposição. Ausente, e não null, para as linhas não lidas manterem o hash.
   */
  proposicoes?: ProposicaoDaIdeia[];
  status: string | null; url: string;
}

/**
 * Canonical `IdeiaResumo` builder — single source of the object's field order, so the JSON payload
 * (and `contentHash`) is byte-identical across the writers into `ecidadania_current`: the 2h highlight
 * Cron (`listarIdeiasInternal`, REST source), the daily full-corpus listing job (`pesquisaideia`,
 * per-situacao status), the resumable detail backfill, and the metric splice. Diverging field order
 * would make every row read as "changed" forever, bloating `ecidadania_history`.
 *
 * v2: the four detail fields (dataPublicacao/autorUf/descricao/plConvertido) are populated by the
 * detail crawl and default to `null` so a listing-only writer stays byte-compatible. PRIVACIDADE:
 * `autorUf` is UF-only — the citizen author's name is discarded at source, never carried here.
 */
export function buildIdeiaResumo(fields: {
  id: number; titulo?: string; apoios?: number | null;
  dataPublicacao?: string | null; autorUf?: string | null;
  descricao?: string | null; plConvertido?: string | null;
  proposicoes?: ProposicaoDaIdeia[];
  status?: string | null; url?: string;
}): IdeiaResumo {
  return {
    id: fields.id,
    titulo: fields.titulo || "",
    apoios: fields.apoios ?? null,
    dataPublicacao: fields.dataPublicacao ?? null,
    autorUf: fields.autorUf ?? null,
    descricao: fields.descricao ?? null,
    plConvertido: fields.plConvertido ?? null,
    // Só entra quando lida: a chave ausente deixa o payload das linhas antigas byte-idêntico.
    ...(fields.proposicoes !== undefined ? { proposicoes: fields.proposicoes } : {}),
    status: fields.status ?? null,
    url: fields.url || `${ECIDADANIA_BASE}/visualizacaoideia?id=${fields.id}`,
  };
}

/**
 * Status de corpus de uma ideia que o portal REMOVEU (detalhe responde HTTP 410). Não vem de texto de
 * situação — o portal não publica nada sobre ela —, só da resposta 410. Decisão do dono (06/10/2026):
 * manter o registro e o histórico no banco com este status, em vez de apagar ou deixar "aberta".
 */
export const STATUS_IDEIA_REMOVIDA = "removida";

/** Leitura crua de um destaque REST de ideia (ver `ConsultaDestaque`): apoios ausente = null. */
export interface IdeiaDestaque {
  id: number; titulo: string; apoios: number | null; habilitada?: boolean;
}

export async function lerDestaquesIdeias(): Promise<IdeiaDestaque[]> {
  const data = await fetchEcidadaniaJson("/restcolecaomaisideia");
  return data.map((item: any) => ({ id: idDoDestaque(item.id), titulo: item.titulo || "", apoios: lerBrNum(item.apoiamentos), habilitada: item.habilitadaVotacao === true }));
}

/** Desconhecidos vêm depois dos valores publicados, inclusive na ordem crescente. */
export function compararContagem(a: number | null, b: number | null, asc: boolean) {
  if (a == null || b == null) return Number(a == null) - Number(b == null);
  return asc ? a - b : b - a;
}

export async function listarIdeiasInternal(params: { status?: string; limite?: number; pagina?: number; ordenarPor?: string; ordem?: string }): Promise<IdeiaResumo[]> {
  const { limite = 20 } = params;
  const data = await lerDestaquesIdeias();

  const ideias = data.map(item => buildIdeiaResumo({
    id: item.id, titulo: item.titulo, apoios: item.apoios, status: item.habilitada ? "aberta" : null,
  }));
  if (params.ordenarPor === "apoios") {
    ideias.sort((a, b) => compararContagem(a.apoios, b.apoios, params.ordem === "asc"));
  }
  return ideias.slice(0, limite);
}

/**
 * Detalhe de uma ideia ao vivo (`senado_ecidadania_obter_ideia`), pelo leitor da página redesenhada
 * em 12/10/2026 (`lerIdeiaDetalhe`). Devolve a leitura como o portal publica; a situação NÃO sai daqui
 * (a página não a publica) — a tool a toma do corpus ou a deriva da linha do tempo. Página fora do
 * molde lança `IdeiaDetalheForaDoMoldeError` (não retentável); 410 lança antes, em `fetchPage`.
 */
export async function obterIdeiaInternal(id: number): Promise<IdeiaDetalhe> {
  return lerIdeiaDetalhe(await fetchPage(`/visualizacaoideia?id=${id}`));
}

// ── Eventos ─────────────────────────────────────────────────────────────

export interface EventoResumo {
  id: number; titulo: string; data: string | null; hora: string | null;
  comissao: string | null;
  /** Detail-enriched fields (v2). Null/[] until the detail crawl fills them. */
  comissaoNomeCompleto: string | null;
  local: string | null;
  descricao: string | null;
  pauta: string[];
  convidados: string[];
  videoUrl: string | null;
  /** Canonical AJAX comment count (v2). Volatile — recounted every crawl cycle. */
  comentarios: number | null;
  status: string | null; url: string;
}

/**
 * Canonical `EventoResumo` builder — single source of the object's field order, so the JSON payload
 * (and `contentHash`) is byte-identical across the writers into `ecidadania_current`: the 2h
 * highlight Cron (`listarEventosInternal`, REST source), the daily full-corpus ingestion job (HTML
 * listing + detail + AJAX comments), and the metric splice. Diverging field order would make every
 * row read as "changed" forever, bloating `ecidadania_history`.
 *
 * v2: `data`/`hora` are the DETAIL-canonical values (estudo A3); `comentarios` is the canonical AJAX
 * count. The six detail fields (comissaoNomeCompleto/local/descricao/pauta/convidados/videoUrl) are
 * populated by the detail crawl and default to null/[] so a listing-only writer stays byte-compatible.
 */
export function buildEventoResumo(fields: {
  id: number; titulo?: string; data?: string | null; hora?: string | null;
  comissao?: string | null;
  comissaoNomeCompleto?: string | null; local?: string | null; descricao?: string | null;
  pauta?: string[]; convidados?: string[]; videoUrl?: string | null;
  comentarios?: number | null; status?: string | null; url?: string;
}): EventoResumo {
  return {
    id: fields.id,
    titulo: fields.titulo || "",
    data: fields.data ?? null,
    hora: fields.hora ?? null,
    comissao: fields.comissao ?? null,
    comissaoNomeCompleto: fields.comissaoNomeCompleto ?? null,
    local: fields.local ?? null,
    descricao: fields.descricao ?? null,
    pauta: fields.pauta ?? [],
    convidados: fields.convidados ?? [],
    videoUrl: fields.videoUrl ?? null,
    comentarios: fields.comentarios ?? null,
    status: fields.status ?? null,
    url: fields.url || `${ECIDADANIA_BASE}/visualizacaoaudiencia?id=${fields.id}`,
  };
}

/** Compara a sigla inteira ou um membro de lista explícita. Hífens pertencem à sigla. */
export function daComissao(publicada: string | null, pedida: string): boolean {
  const alvo = pedida.trim().toUpperCase();
  const siglas = publicada?.trim().toUpperCase();
  return !!alvo && !!siglas && (siglas === alvo ||
    siglas.split(/[,;/|&]|\s+E\s+/).some(s => s.trim() === alvo));
}

export async function listarEventosInternal(params: { status?: string; comissao?: string; limite?: number }): Promise<EventoResumo[]> {
  const { limite = 20 } = params;
  const data = await fetchEcidadaniaJson("/restcolecaomaisaudiencia");

  // Parse date from "DD/MM/YY HH:MM" format
  let eventos: EventoResumo[] = data.map((item: any) => {
    const dp = item.dataPublicacao || "";
    const dateMatch = dp.match(/(\d{2})\/(\d{2})\/(\d{2,4})/);
    const timeMatch = dp.match(/(\d{2}):(\d{2})/);
    const year = dateMatch ? (dateMatch[3].length === 2 ? `20${dateMatch[3]}` : dateMatch[3]) : null;
    const dataStr = dateMatch ? `${year}-${dateMatch[2]}-${dateMatch[1]}` : null;
    const horaStr = timeMatch ? `${timeMatch[1]}:${timeMatch[2]}` : null;

    return buildEventoResumo({
      id: idDoDestaque(item.id),
      titulo: item.titulo || item.tituloAbreviado || "",
      data: dataStr,
      hora: horaStr,
      comissao: item.sigla || null,
      comentarios: lerBrNum(item.qtdComentario),
      status: situacaoDoId(item.situacaoAudienciaId),
    });
  });

  if (params.status && params.status !== "todos") eventos = eventos.filter((e) => e.status === params.status);
  const sigla = params.comissao;
  if (sigla !== undefined) eventos = eventos.filter(e => daComissao(e.comissao, sigla));
  return eventos.slice(0, limite);
}

// ── Consultas (votos históricos / acervo Arquimedes) ────────────────────────

/** Votos por UF de uma matéria (diferencial regional do acervo histórico). */
export type VotosPorUf = Record<string, { sim: number; nao: number }>;

export interface ConsultaVotoResumo {
  id: number; materia: string; ementa: string; autoria: string; status: string;
  votosSim: number | null; votosNao: number | null; totalVotos: number | null;
  votosPorUf: VotosPorUf; url: string;
  /** Carimbo "dados atualizados até" do CSV (vintage). EXCLUÍDO do contentHash — ver consultaVotoCore. */
  referencePeriod: string | null;
}

/**
 * Canonical `ConsultaVotoResumo` builder — único writer é o job semanal do CSV Arquimedes (não há
 * fonte REST nem splice de 2h para esta entidade), mas o builder fixa a ordem dos campos para que o
 * `contentHash` seja estável entre execuções (history-on-change). `votosPorUf` deve chegar com chaves
 * já ordenadas (o agregador ordena) para o JSON ser determinístico.
 *
 * `totalVotos` é sempre derivado de `votosSim + votosNao`. `referencePeriod` é o vintage do CSV e fica
 * por ÚLTIMO de propósito: `consultaVotoCore` o remove antes do hash, de modo que um bump semanal do
 * carimbo sobre votos arquivados (congelados) NÃO gere ruído em `ecidadania_history`.
 */
export function buildConsultaVotoResumo(fields: {
  id: number; materia?: string; ementa?: string; autoria?: string; status?: string;
  votosSim: number; votosNao: number;
  votosPorUf?: VotosPorUf; url?: string; referencePeriod?: string | null;
}): ConsultaVotoResumo {
  const votosSim = fields.votosSim;
  const votosNao = fields.votosNao;
  return {
    id: fields.id,
    materia: fields.materia || "",
    ementa: fields.ementa || "",
    autoria: fields.autoria || "",
    status: fields.status || "Descontinuado",
    votosSim,
    votosNao,
    totalVotos: votosSim + votosNao,
    votosPorUf: fields.votosPorUf ?? {},
    url: fields.url || `${ECIDADANIA_BASE}/visualizacaomateria?id=${fields.id}`,
    referencePeriod: fields.referencePeriod ?? null,
  };
}

/**
 * Vote-relevant core of a `ConsultaVotoResumo` — everything EXCEPT `referencePeriod` (the CSV vintage
 * stamp). The corpus job hashes THIS (not the full payload), so a weekly stamp change on otherwise
 * unchanged archival votes does not append a junk `ecidadania_history` row. The stored `payload_json`
 * still carries `referencePeriod` (the tool reports it as the provenance vintage).
 */
export function consultaVotoCore(v: ConsultaVotoResumo): Omit<ConsultaVotoResumo, "referencePeriod"> {
  const { referencePeriod: _omit, ...core } = v;
  return core;
}

/** Campos extraídos da página de detalhe de uma audiência (`visualizacaoaudiencia`). Puro. */
export interface EventoDetalhe {
  titulo: string;
  descricao: string | null;
  data: string | null;
  hora: string | null;
  comissao: string | null;
  comissaoNomeCompleto: string | null;
  local: string | null;
  status: string | null;
  pauta: string[];
  convidados: string[];
  videoUrl: string | null;
}

/**
 * Pure parser of an event detail page (`visualizacaoaudiencia?id=`). Extracted from
 * `obterEventoInternal` so both the live detail tool and the corpus detail crawl (v2) share one
 * tested parser. `data`/`hora` here are the CANONICAL values (estudo A3). NOTE: the comment count is
 * NOT in this HTML (the `#comentarios` container is populated by AJAX) — use
 * `parseComentariosAudiencia` / `contarComentariosAudiencia` for the canonical count.
 */
export function parseEventoDetalhe(html: string): EventoDetalhe {
  // Title: <div class="audiencia-titulo">...</div>
  const tituloMatch = html.match(/class="audiencia-titulo"[^>]*>([^<]+)</);
  const titulo = tituloMatch ? stripHtml(tituloMatch[1]) : "";

  // Description/Finalidade: <div class="audiencia-finalidade">...</div>
  const descMatch = html.match(/class="audiencia-finalidade"[^>]*>([^<]+)</);
  const descricao = descMatch ? stripHtml(descMatch[1]) || null : null;

  // Date/time from <span class="audiencia-data">23/02/2026 - 10:00</span>
  const dataTagMatch = html.match(/class="audiencia-data"[^>]*>([^<]+)</);
  const dataTimeStr = dataTagMatch ? dataTagMatch[1] : "";
  const data = extractDate(dataTimeStr);
  const hora = extractTime(dataTimeStr);

  // Committee abbreviation: second <span class="audiencia-tag">
  const tagRegex = /class="audiencia-tag"[^>]*>([^<]+)</g;
  const tags: string[] = [];
  let tagMatch;
  while ((tagMatch = tagRegex.exec(html)) !== null) tags.push(tagMatch[1].trim());
  const comissaoAbrev = tags.length >= 2 ? tags[1] : null; // second tag is committee

  // Committee full name from <div class="audiencia-comissao">
  const comissaoFullMatch = html.match(/class="audiencia-comissao"[^>]*>([^<]+)</);
  const comissaoFull = comissaoFullMatch ? stripHtml(comissaoFullMatch[1]) || null : null;

  // Local
  const localMatch = html.match(/class="audiencia-local"[^>]*>([^<]+)</);
  const local = localMatch ? stripHtml(localMatch[1]) || null : null;

  // Status from class on #audiencia div: situacao-audiencia-AGENDADO / EM_ANDAMENTO / ENCERRADO / CANCELADO.
  // Without the class, the visible tag says the same thing in words ("Em andamento").
  const statusClassMatch = html.match(/class="[^"]*\bsituacao-audiencia-([A-Z_]+)\b[^"]*"/i);
  const status = situacaoDaClasse(statusClassMatch?.[1])
    ?? tags.map(t => situacaoDaClasse(t.replace(/\s+/g, "_"))).find(s => s !== null) ?? null;

  // Convidados: <p class="titulo-convidados"><span>NAME</span></p> (nomes públicos — mantidos)
  const convidados: string[] = [];
  const convRegex = /class="titulo-convidados"[^>]*>\s*<span>([^<]+)<\/span>/g;
  let convMatch;
  while ((convMatch = convRegex.exec(html)) !== null) convidados.push(convMatch[1].trim());

  // Video URL from YouTube embed
  const videoMatch = html.match(/src="(https?:\/\/www\.youtube\.com\/embed\/[^"?]+)/);
  const videoUrl = videoMatch ? videoMatch[1] : null;

  // Pauta: <div class="audiencia-pauta">...</div>
  const pautaMatch = html.match(/class="audiencia-pauta"[^>]*>([\s\S]*?)<\/div>/);
  const pauta = pautaMatch
    ? stripHtml(pautaMatch[1]).split(/[;\n]/).map((s) => s.trim()).filter((s) => s.length > 5).slice(0, 15)
    : [];

  return {
    titulo, descricao, data, hora,
    comissao: comissaoAbrev || comissaoFull,
    comissaoNomeCompleto: comissaoFull,
    local, status, pauta, convidados, videoUrl,
  };
}

function eventoIdentificado(html: string, id: number) {
  const pagina = html.replace(/<!--[\s\S]*?-->/g, "");
  const campo = pagina.match(/<input\b[^>]*\bid=["']audienciaId["'][^>]*>/i)?.[0];
  const d = parseEventoDetalhe(pagina);
  if (!d.titulo || (campo && Number(campo.match(/\bvalue=["'](\d+)["']/i)?.[1]) !== id))
    throw ecidadaniaFetchError("O portal não identificou o evento solicitado.", false, "fonte");
  return d;
}

export async function obterEventoInternal(id: number) {
  const html = await fetchPage(`/visualizacaoaudiencia?id=${id}`, { prazoMs: PRAZO_LEITURA_DE_AGORA_MS });
  const d = eventoIdentificado(html, id);
  const comentarioMatch = stripHtml(html).match(/(\d+)\s*coment[aá]rio/i);

  return {
    id,
    titulo: d.titulo,
    descricao: d.descricao ?? "",
    data: d.data,
    hora: d.hora,
    comissao: d.comissao,
    comissaoNomeCompleto: d.comissaoNomeCompleto,
    local: d.local,
    comentarios: comentarioMatch ? parseInt(comentarioMatch[1]) : null,
    status: d.status,
    url: `${ECIDADANIA_BASE}/visualizacaoaudiencia?id=${id}`,
    pauta: d.pauta,
    convidados: d.convidados,
    videoUrl: d.videoUrl,
    documentos: [] as string[],
  };
}

/** Fetch + parse the corpus-facing event detail (canonical data/hora + v2 detail fields). */
export async function obterEventoDetalhe(id: number, opts: { prazoMs?: number } = {}): Promise<EventoDetalhe> {
  const html = await fetchPage(`/visualizacaoaudiencia?id=${id}`, opts);
  return eventoIdentificado(html, id);
}

// ── Eventos: comentários (nível-comentário, fragmento AJAX) ─────────────────
// A contagem CANÔNICA de comentários e o nível-comentário vêm do fragmento AJAX
// `ajaxcolecaocomentarioaudiencia?audienciaId={id}` — o container `#comentarios` da página de
// detalhe é vazio no HTML (populado por JS). Estudo A3: a listagem tinha 0 espúrio em 82% dos
// eventos. PRIVACIDADE: extraímos SÓ a UF; o nome do comentarista é descartado NA ORIGEM.

/** Um comentário de audiência (nível-comentário). SEM o nome do comentarista (só UF). */
export interface ComentarioAudiencia {
  comentarioId: number;
  /** UF do comentarista (só a sigla; o nome é descartado na origem). */
  uf: string | null;
  texto: string;
  data: string | null;
  hora: string | null;
  /** Presente só em comentários ancorados a um momento do vídeo. */
  momentoVideoUrl: string | null;
  /** Convidado (público) associado ao momento, quando houver. */
  convidadoAssociado: string | null;
}

/** Converte "HHhMM" (ex.: "07h27") em "HH:MM". */
function parseHoraComentario(text: string): string | null {
  const m = text.match(/(\d{1,2})h(\d{2})/);
  return m ? `${m[1].padStart(2, "0")}:${m[2]}` : null;
}

/**
 * Pure parser of the AJAX comment fragment. One `ComentarioAudiencia` per
 * `<div class="comentario" ... data-id="N">` block. UF-only (name discarded at source).
 * `momentoVideoUrl`/`convidadoAssociado` are best-effort (present only on video-anchored comments).
 */
export function parseComentariosAudiencia(html: string): ComentarioAudiencia[] {
  const blocks = html.split(/<div class="comentario"/i).slice(1);
  const out: ComentarioAudiencia[] = [];
  for (const block of blocks) {
    const idMatch = block.match(/data-id="(\d+)"/) || block.match(/id="comentario-(\d+)"/);
    if (!idMatch) continue;
    const comentarioId = parseInt(idMatch[1], 10);

    // titulo-comentarios: "NOME (UF)" — mantemos SÓ a UF; o nome é descartado.
    const tituloMatch = block.match(/class="titulo-comentarios"[^>]*>([\s\S]*?)<\/div>/i);
    const tituloRaw = tituloMatch ? stripHtml(tituloMatch[1]) : "";
    const ufMatch = tituloRaw.match(/\(([A-Z]{2})\)\s*$/);
    const uf = ufMatch ? ufMatch[1] : null;

    const textoMatch = block.match(/class="texto-comentarios"[^>]*>([\s\S]*?)<\/div>/i);
    const texto = textoMatch ? stripHtml(textoMatch[1]) : "";

    const horadataMatch = block.match(/class="horadata-comentarios"[^>]*>([\s\S]*?)<\/div>/i);
    const horadataRaw = horadataMatch ? stripHtml(horadataMatch[1]) : "";
    const data = extractDate(horadataRaw);
    const hora = parseHoraComentario(horadataRaw);

    // Momento do vídeo (best-effort; presente só em comentários ancorados a um instante).
    const momentoLinkMatch = block.match(/class="momento-por-link"[^>]*href="([^"]+)"/i)
      || block.match(/class="momento-comentario"[^>]*href="([^"]+)"/i);
    const momentoVideoUrl = momentoLinkMatch ? momentoLinkMatch[1] : null;

    // Convidado associado (público — nome mantido), quando houver.
    const convNomeMatch = block.match(/class="momento-convidado-nome"[^>]*>([\s\S]*?)<\/[a-z]+>/i);
    const convCargoMatch = block.match(/class="momento-convidado-cargo"[^>]*>([\s\S]*?)<\/[a-z]+>/i);
    const convNome = convNomeMatch ? stripHtml(convNomeMatch[1]) : "";
    const convCargo = convCargoMatch ? stripHtml(convCargoMatch[1]) : "";
    const convidadoAssociado = convNome || convCargo
      ? [convNome, convCargo].filter(Boolean).join(" — ") || null
      : null;

    out.push({ comentarioId, uf, texto, data, hora, momentoVideoUrl, convidadoAssociado });
  }
  return out;
}

/** Fetch the AJAX comment fragment of an audiência (Worker-safe). */
export async function fetchComentariosAudienciaHtml(id: number): Promise<string> {
  return fetchPage(`/ajaxcolecaocomentarioaudiencia?audienciaId=${id}`, { ajax: true, allowEmpty: true });
}

/** Fetch + parse the comments of an audiência (nível-comentário). UF-only. */
export async function obterComentariosAudiencia(id: number): Promise<ComentarioAudiencia[]> {
  const html = await fetchComentariosAudienciaHtml(id);
  return parseComentariosAudiencia(html);
}

/** Canonical comment count of an audiência = number of comment blocks in the AJAX fragment. */
export async function contarComentariosAudiencia(id: number): Promise<number> {
  return (await obterComentariosAudiencia(id)).length;
}

/**
 * Build the ENRICHED (v2) `EventoResumo` for the corpus: detail-canonical `data`/`hora`, the six new
 * detail fields, and the canonical AJAX comment count. Detail overrides the listing (estudo A3), with
 * the listing kept as a fallback for rows not yet detail-enriched. Centralized so the fallback rules
 * live in one tested place and every writer produces byte-identical payloads.
 */
export function buildEventoResumoEnriquecido(fields: {
  id: number;
  titulo?: string;
  comissao?: string | null;
  status?: string | null;
  /** Listing-derived provisional date/time (fallback when the detail lacks them). */
  dataListagem?: string | null;
  horaListagem?: string | null;
  comentariosListagem?: number | null;
  detalhe?: EventoDetalhe | null;
  /** Canonical AJAX comment count; when null, falls back to the stored count, then the listing's. */
  comentariosCanon?: number | null;
  /**
   * Payload already stored for this event. A detail field the fresh reading left empty (detail fetch
   * failed, or the page no longer carries it) KEEPS the stored value — `mesclarCampo`, the class rule
   * of the corpus writers. Until 17/10/2026 a failed detail fetch wiped the six v2 fields.
   */
  guardado?: Partial<EventoResumo>;
}): EventoResumo {
  const d = fields.detalhe ?? null;
  const g = fields.guardado;
  // Adiado sem nova data: a listagem E a página, lidas agora, dizem que não há data. Só as duas juntas
  // apagam a guardada; uma leitura vazia sozinha não apaga nada (`mesclarCampo`).
  const adiado = !!d?.titulo && !d.data && fields.dataListagem === null && eventoEmAberto(fields.status)
    ? apagarComMotivo("evento adiado: a listagem e a página dizem sem data prevista")
    : null;
  return buildEventoResumo({
    id: fields.id,
    titulo: d?.titulo || fields.titulo,
    data: mesclarCampo(adiado ?? d?.data, g?.data) ?? fields.dataListagem ?? null,
    hora: mesclarCampo(adiado ?? d?.hora, g?.hora) ?? fields.horaListagem ?? null,
    comissao: fields.comissao ?? mesclarCampo(d?.comissao, g?.comissao),
    comissaoNomeCompleto: mesclarCampo(d?.comissaoNomeCompleto, g?.comissaoNomeCompleto),
    local: mesclarCampo(d?.local, g?.local),
    descricao: mesclarCampo(d?.descricao, g?.descricao),
    pauta: mesclarCampo(d?.pauta, g?.pauta) ?? [],
    convidados: mesclarCampo(d?.convidados, g?.convidados) ?? [],
    videoUrl: mesclarCampo(d?.videoUrl, g?.videoUrl),
    // A contagem da listagem é a degradada (0 espúrio em 82% dos eventos, estudo A3): só por último.
    comentarios: mesclarCampo(fields.comentariosCanon, g?.comentarios) ?? fields.comentariosListagem ?? null,
    status: mesclarCampo(fields.status ?? d?.status, g?.status),
  });
}
