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

/** Encerrado e cancelado não mudam mais; os outros ainda podem mudar ao longo do dia. */
export function eventoEmAberto(status: string | null | undefined): boolean {
  return status !== "encerrado" && status !== "cancelado";
}
