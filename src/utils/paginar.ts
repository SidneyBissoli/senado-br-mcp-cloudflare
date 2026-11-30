/**
 * Página comum das tools que devolvem listas: `{ total, count, pagina, aviso? }` + os itens da página.
 *
 * Por que existe (varredura de lacunas de 30/11/2026, padrão (b) do ROADMAP): doze tools chegavam a
 * respostas de 80 mil a 722 mil caracteres com argumentos plausíveis — um mês de plenário, um ano de
 * votações, lideranças sem filtro. O Claude Code corta resposta de MCP em ~25 mil tokens (≈ 80 mil
 * caracteres) e outros clientes têm tetos parecidos: acima disso a resposta não chega, e o modelo não
 * consegue dizer nem quantos itens havia. A página resolve as duas coisas: `total` responde a contagem
 * sem precisar ler tudo, e `aviso` diz onde está o resto.
 *
 * `total` é SEMPRE o tamanho da lista inteira (depois dos filtros); `count`, o da página. `aviso` só
 * aparece quando há mais itens adiante — página além do fim volta vazia, sem aviso e com o total intacto.
 */

export interface Pagina<T> {
  total: number;
  count: number;
  pagina: number;
  aviso?: string;
  itens: T[];
}

/**
 * @param rotulo substantivo no plural para o aviso ("votações", "sessões")
 * @param dica   complemento opcional do aviso (ex.: "ou reduza o período")
 */
export function paginar<T>(todos: readonly T[], limite: number, pagina: number, rotulo: string, dica?: string): Pagina<T> {
  const inicio = (pagina - 1) * limite;
  const itens = todos.slice(inicio, inicio + limite);
  return { ...cabecalhoDePagina(todos.length, itens.length, limite, pagina, rotulo, dica), itens };
}

/**
 * O cabeçalho da página para quem já recebe a fatia cortada (ex.: a página feita no banco, com o
 * `total` de um COUNT): mesmas regras e mesmo aviso de `paginar`.
 */
export function cabecalhoDePagina(
  total: number,
  count: number,
  limite: number,
  pagina: number,
  rotulo: string,
  dica?: string,
): Omit<Pagina<never>, "itens"> {
  const resto = total - ((pagina - 1) * limite + count);
  return {
    total,
    count,
    pagina,
    ...(resto > 0 && count > 0
      ? {
          aviso:
            `Exibindo ${count} de ${total} ${rotulo} (página ${pagina}). ` +
            `Use pagina=${pagina + 1} para os próximos${dica ? `, ${dica}` : ""}.`,
        }
      : {}),
  };
}
