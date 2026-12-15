/**
 * Situação do evento do e-Cidadania: a tradução ÚNICA do que o portal publica para o `status` do servidor.
 *
 * O portal diz a mesma situação de duas formas (conferidas em 15/12/2026): o sufixo da classe CSS, na
 * listagem (`resumo-audiencia-X`) e no detalhe (`situacao-audiencia-X`), e o número `situacaoAudienciaId`
 * do REST, com a legenda do formulário de busca: 1 sem data prevista (REGISTRADO), 2 agendado, 3 em
 * andamento, 4 encerrado, 5 cancelado, 6 suspenso.
 *
 * REGISTRADO, SUSPENSO e ARQUIVADO não têm valor próprio no contrato: aqui dão `null`, e quem chama decide
 * (a listagem cai na data; o detalhe e o REST, em "agendado").
 */

export type SituacaoDoEvento = "agendado" | "em andamento" | "encerrado" | "cancelado";

/**
 * O evento saiu do portal: fora da listagem E com a página em 404/410 (41551, 15/12/2026). Não é situação
 * publicada: é o que o servidor conclui, como a `removida` das ideias; os demais campos são os últimos vistos.
 */
export const EVENTO_REMOVIDO = "removido";

const POR_CLASSE: Record<string, SituacaoDoEvento> = {
  AGENDADO: "agendado",
  EM_ANDAMENTO: "em andamento",
  REALIZADO: "encerrado",
  ENCERRADO: "encerrado",
  CANCELADO: "cancelado",
};

const POR_ID: Record<number, SituacaoDoEvento> = { 2: "agendado", 3: "em andamento", 4: "encerrado", 5: "cancelado" };

/** Sufixo da classe (`EM_ANDAMENTO`) → situação, ou null quando o contrato não tem valor para ela. */
export function situacaoDaClasse(sufixo: string | null | undefined): SituacaoDoEvento | null {
  return POR_CLASSE[(sufixo ?? "").toUpperCase()] ?? null;
}

/** `situacaoAudienciaId` do REST → situação, ou null quando o contrato não tem valor para ela. */
export function situacaoDoId(id: unknown): SituacaoDoEvento | null {
  return POR_ID[Number(id)] ?? null;
}

/** Encerrado, cancelado e removido não mudam mais; os outros ainda podem mudar ao longo do dia. */
export function eventoEmAberto(status: string | null | undefined): boolean {
  return status !== "encerrado" && status !== "cancelado" && status !== EVENTO_REMOVIDO;
}

/** O que muda num evento em aberto: a situação e o dia e a hora marcados. */
export interface EventoDeAgora {
  status: string;
  data: string | null;
  hora: string | null;
}

/**
 * A 1ª página da listagem não resolve este evento em aberto, e só a página dele diz o que houve:
 *   - ausente: ela traz TODOS os em aberto, então ele foi cancelado (vai para as últimas páginas), removido,
 *     ou encerrou há mais tempo do que ela alcança;
 *   - sem data na listagem e com data na cópia: adiado; a página pode trazer a data que a listagem omite (40810).
 */
export function precisaDaPagina(copia: { data: string | null }, listado: EventoDeAgora | undefined): boolean {
  return listado === undefined || (eventoEmAberto(listado.status) && listado.data === null && copia.data !== null);
}

/**
 * A cópia com o que a listagem diz agora. A hora da listagem só é a marcada enquanto o evento não começa:
 * depois vira a hora em que começou de fato (mediana de +15 min, estudo A3). Por isso, no mesmo dia e já
 * começado, fica a hora da cópia.
 */
export function comoNaListagem(copia: { data: string | null; hora: string | null }, listado: EventoDeAgora): EventoDeAgora {
  const remarcado = listado.data !== null && (listado.data !== copia.data || listado.status === "agendado");
  return remarcado ? { ...listado, hora: listado.hora ?? copia.hora } : { status: listado.status, data: copia.data, hora: copia.hora };
}
