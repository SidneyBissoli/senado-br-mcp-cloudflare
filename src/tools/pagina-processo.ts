/** A tramitação lê os blocos a partir do fim da lista. A ordem dos elementos
 * dentro do bloco é sempre a da lista. As posições começam em 1 e incluem o fim.
 * Reuse a entrada MCP validada, com os nomes e tipos do cliente, nunca os da API.
 */
export function paginaProcesso<T, P extends { limite?: number; pagina?: number }>(
  lista: readonly T[], params: P, padrao: number, aPartirDe: "inicio" | "fim" = "inicio",
) {
  const total = lista.length;
  const limite = params.limite ?? padrao;
  const pagina = params.pagina ?? 1;
  const deslocamento = (pagina - 1) * limite;
  const recuar = aPartirDe === "fim";
  const fim = recuar ? Math.max(0, total - deslocamento) : Math.min(total, deslocamento + limite);
  const inicio = recuar ? Math.max(0, fim - limite) : deslocamento;
  const itens = lista.slice(inicio, fim);
  const temMais = recuar ? inicio > 0 : fim < total;
  const proximaPagina = temMais ? pagina + 1 : null;
  return {
    total, count: itens.length, pagina, limite,
    trecho: itens.length ? { inicio: inicio + 1, fim } : null,
    temMais, proximaPagina,
    argumentosProximaPagina: temMais ? { ...params, limite, pagina: pagina + 1 } : null,
    itens,
  };
}

export const AJUDA_PAGINA_PROCESSO =
  "Copie argumentosProximaPagina até null. Alterar o limite pode repetir ou pular registros. trecho indica posições inclusivas a partir de 1 na lista filtrada.";
