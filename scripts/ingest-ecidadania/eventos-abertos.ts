/**
 * Eventos em aberto, relidos a CADA coleta, fora do rodízio do detalhe (15/12/2026).
 *
 * A data e a hora canônicas moram na página do evento, e o rodízio só volta a cada página depois de
 * alguns dias. Para evento encerrado isso basta; para o que ainda vai acontecer, não: o 41390 foi
 * remarcado e seguiu 4 dias com a data velha, e o 40810, adiado, saía como marcado para o dia. São
 * poucos (11 em aberto entre 5.566 em 15/12/2026), então a página de todos é relida toda vez.
 *
 * E há o que SUMIU da listagem: a carga só atualiza quem foi listado, então o evento retirado do portal
 * ficava "agendado" para sempre (41551). Ausência sozinha não prova nada (pode ser falha da listagem);
 * a página dele decide: 404/410 = removido; aberta = a situação que ela mostra.
 */

import { buildEventoResumoEnriquecido, type EventoDetalhe, type EventoResumo } from "../../src/scraper/ecidadania.js";
import { eventoEmAberto, EVENTO_REMOVIDO } from "../../src/scraper/evento-situacao.js";
import { HttpError } from "./http.js";

/** Muito acima do normal (dezenas): além disto a listagem mudou, e o job não vira uma releitura do acervo. */
export const TETO_EM_ABERTO = 200;

export interface EmAberto {
  /** Listados, fora da fatia do rodízio, em aberto agora ou até a coleta anterior (o que acabou de mudar). */
  listados: number[];
  /** Guardados como em aberto e ausentes da listagem COMPLETA. */
  sumidos: number[];
}

/** Puro. `itens` tem de vir de uma varredura completa: é ela que dá sentido à ausência. */
export function selecionarEmAberto(
  itens: readonly { id: number; status: string | null }[],
  guardados: readonly { id: number; status: string }[],
  fatia: ReadonlySet<number>,
): EmAberto {
  const antes = new Map(guardados.map((g) => [g.id, g.status]));
  const naLista = new Set(itens.map((i) => i.id));
  const abertoAntes = (id: number) => antes.has(id) && eventoEmAberto(antes.get(id));
  return {
    listados: itens.filter((i) => !fatia.has(i.id) && (eventoEmAberto(i.status) || abertoAntes(i.id))).map((i) => i.id).sort((a, b) => a - b),
    sumidos: guardados.filter((g) => !naLista.has(g.id) && eventoEmAberto(g.status)).map((g) => g.id).sort((a, b) => a - b),
  };
}

/** A página do evento não existe mais: o portal responde 404 (medido no 41551); 410 nas ideias. */
export function ehPaginaInexistente(e: unknown): boolean {
  return e instanceof HttpError && (e.status === 404 || e.status === 410);
}

export interface LeiturasEmAberto {
  detalhes: Map<number, EventoDetalhe>;
  removidos: Set<number>;
  /** Páginas que não deram leitura: o evento fica como estava guardado. */
  falhas: number;
}

/**
 * Lê as páginas. Só o `sumido` pode virar removido: o listado com página 404 é contradição do portal,
 * não remoção, e conta como falha. Página sem título é molde que o leitor não reconhece: também falha.
 */
export async function lerEmAberto(
  alvo: EmAberto,
  io: { ler: (id: number) => Promise<EventoDetalhe>; pausa: () => Promise<void>; acerto: () => void; falha: (e: unknown, onde: string) => void },
): Promise<LeiturasEmAberto> {
  const r: LeiturasEmAberto = { detalhes: new Map(), removidos: new Set(), falhas: 0 };
  const sumidos = new Set(alvo.sumidos);
  // Os sumidos primeiro: se o teto cortar, corta a releitura de data, não a remoção.
  for (const id of [...alvo.sumidos, ...alvo.listados].slice(0, TETO_EM_ABERTO)) {
    try {
      const d = await io.ler(id);
      io.acerto();
      if (d.titulo) r.detalhes.set(id, d);
      else {
        r.falhas++;
        console.error(`[eventos][em-aberto][gap] id=${id}: página sem título, fora do molde`);
      }
    } catch (e) {
      if (sumidos.has(id) && ehPaginaInexistente(e)) {
        io.acerto();
        r.removidos.add(id);
      } else {
        r.falhas++;
        console.error(`[eventos][em-aberto][gap] id=${id}: ${e instanceof Error ? e.message : String(e)}`);
        io.falha(e, `em aberto id=${id}`);
      }
    }
    await io.pausa();
  }
  return r;
}

/**
 * O evento que sumiu da listagem, com a situação que a página dele deu; o resto é o último estado
 * conhecido. `null` = sem leitura: a linha guardada fica intacta.
 */
export function eventoSumido(id: number, guardadoJson: string, lido: Pick<LeiturasEmAberto, "detalhes" | "removidos">): EventoResumo | null {
  const detalhe = lido.detalhes.get(id) ?? null;
  const removido = lido.removidos.has(id);
  if (!detalhe && !removido) return null;
  const guardado = JSON.parse(guardadoJson) as Partial<EventoResumo>;
  return buildEventoResumoEnriquecido({
    id, titulo: guardado.titulo, comissao: guardado.comissao, status: removido ? EVENTO_REMOVIDO : detalhe!.status, detalhe, comentariosCanon: null, guardado,
  });
}
