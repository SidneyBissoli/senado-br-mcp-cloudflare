/**
 * e-Cidadania EVENTOS full-corpus listing scraper (audiências/eventos interativos).
 *
 * Source: the paginated HTML listing `www12.senado.leg.br/ecidadania/principalaudiencia?p=N`
 * (the REST `/restcolecaomaisaudiencia` endpoint returns only the ~5 highlights). Pure parser,
 * fixture-testable, keyed on stable anchors/classes — not on layout.
 *
 * Each event renders as one `<article class="resumo-audiencia resumo-audiencia-STATUS">` block
 * (the container tag was a <div> historically — the parser accepts either):
 *   <article class="resumo-audiencia resumo-audiencia-AGENDADO">
 *     <header><span>Audiência Pública</span></header>
 *     <section><div class="descricao"><a href="visualizacaoaudiencia?id=39529">TÍTULO</a></div></section>
 *     <footer><div class="comissao">
 *        <span class="data">24/06/26 | 10:00</span>
 *        <em class="sigla" title="Comissão …"> | CCT</em>
 *     </div></footer>
 *   </article>
 * Status is the class suffix (AGENDADO | EM_ANDAMENTO | ENCERRADO | CANCELADO | REGISTRADO | SUSPENSO); date/time live in
 * `<span class="data">`; the committee sigla is the token after "| " in `<em class="sigla">`.
 */

import { ecidadaniaFetchError, ehPaginaRemovida, extractId, extractDate, extractTime, fetchPage, obterEventoDetalhe } from "./ecidadania.js";
import { decodeEntities } from "./entidades-html.js";
import { EVENTO_REMOVIDO, situacaoDaClasse, type EventoDeAgora } from "./evento-situacao.js";

export interface EventoListingItem {
  id: number;
  titulo: string;
  data: string | null;
  hora: string | null;
  comissao: string | null;
  comentarios: number;
  /** agendado | em andamento | encerrado | cancelado — derived from the block's class suffix (date fallback). */
  status: string;
}

/** Map the `resumo-audiencia-STATUS` class suffix to the EventoResumo status vocabulary. */
export function mapEventoStatus(classSuffix: string | null, data: string | null, now: Date): string {
  const situacao = situacaoDaClasse(classSuffix);
  if (situacao) return situacao;
  // TODO(registrado): the live listing now also emits a `resumo-audiencia-REGISTRADO` class.
  // The page shows three visible sections — "Eventos agendados", "Eventos sem data prevista",
  // and "Eventos encerrados" — with no explicit "registrado" label, so REGISTRADO most likely
  // maps to "sem data prevista" (no date → date fallback below yields "agendado", which is the
  // sensible reading for an event not yet held). Not adding an explicit case until the
  // class→section binding is confirmed against the raw HTML — guessing could mislabel status.
  // Fallback by date: a past event is encerrado, otherwise agendado.
  if (data) return data < toISODate(now) ? "encerrado" : "agendado";
  return "agendado";
}

function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Parse one events listing page. Pure. Blocks missing a parseable id are skipped.
 * `now` is injectable for the date-based status fallback (tests pass a fixed date).
 */
export function parseEventoListingPage(html: string, now: Date = new Date()): EventoListingItem[] {
  // The listing card container switched from <div> to <article> (class anchor unchanged) —
  // accept either tag so a future tag swap back does not silently zero out the crawl.
  const blocks = html.split(/<(?:div|article)\s+class="resumo-audiencia\b/i).slice(1);
  const items: EventoListingItem[] = [];
  for (const block of blocks) {
    const id = extractId(block);
    if (id === null) continue;

    const classSuffixMatch = block.match(/^[^"]*resumo-audiencia-([A-Z_]+)/i);
    const tituloMatch = block.match(/class="descricao"[\s\S]*?<a[^>]*>([^<]+)<\/a>/i);
    const dataMatch = block.match(/class="data"[^>]*>([^<]+)<\/span>/i);
    const dataRaw = dataMatch ? dataMatch[1] : "";
    const siglaMatch = block.match(/class="sigla"[^>]*>([^<]+)<\/em>/i);
    // The sigla cell looks like " | CCT" — keep the token after the last "|".
    const sigla = siglaMatch ? siglaMatch[1].split("|").pop()!.trim() || null : null;
    // Comentários may not appear on the listing block — best-effort, default 0.
    const comentMatch = block.match(/(\d+)\s*coment[aá]rio/i) || block.match(/Participe\s*(\d+)/i);

    const data = extractDate(dataRaw);
    items.push({
      id,
      titulo: tituloMatch ? decodeEntities(tituloMatch[1]) : "",
      data,
      hora: extractTime(dataRaw),
      comissao: sigla,
      comentarios: comentMatch ? parseInt(comentMatch[1], 10) : 0,
      status: mapEventoStatus(classSuffixMatch ? classSuffixMatch[1] : null, data, now),
    });
  }
  return items;
}

/** Discover the last page number from `principalaudiencia?p=N` links (1 if none). */
export function findLastPageEventos(html: string): number {
  const pages = [...html.matchAll(/principalaudiencia\?p=(\d+)/gi)].map((m) => parseInt(m[1], 10));
  return pages.length ? Math.max(...pages) : 1;
}

/**
 * Situação, data e hora de agora dos eventos da 1ª página da listagem. O portal a ordena por
 * situação: em andamento, agendados, sem data prevista e os encerrados mais recentes, nessa ordem
 * (lido em 15/12/2026) — uma ida alcança todo evento em aberto. Os cancelados ficam nas últimas
 * páginas: quem falta aqui se resolve pela página dele (`lerEventoDeAgora`). Página sem nenhum
 * evento é molde que mudou, nunca "ninguém em andamento": lança.
 */
export async function lerSituacoesDeAgora(): Promise<Array<{ id: number } & EventoDeAgora>> {
  const itens = parseEventoListingPage(await fetchPage(CAMINHO_SITUACOES_DE_AGORA));
  if (itens.length === 0) throw ecidadaniaFetchError("A listagem de eventos do e-Cidadania veio sem nenhum evento", true, "fonte");
  return itens.map((e) => ({ id: e.id, status: e.status, data: e.data, hora: e.hora }));
}

/**
 * Situação, data e hora de agora de UM evento, pela página dele. Página inexistente = removido (data e
 * hora ficam com quem chama: são as últimas vistas). Página sem título é molde que mudou: lança.
 */
export async function lerEventoDeAgora(id: number): Promise<EventoDeAgora> {
  try {
    const d = await obterEventoDetalhe(id);
    if (!d.titulo) throw ecidadaniaFetchError(`A página do evento ${id} do e-Cidadania veio sem título`, true, "fonte");
    return { status: d.status, data: d.data, hora: d.hora };
  } catch (e) {
    if (ehPaginaRemovida(e)) return { status: EVENTO_REMOVIDO, data: null, hora: null };
    throw e;
  }
}

export const CAMINHO_SITUACOES_DE_AGORA = "/principalaudiencia?p=1";
