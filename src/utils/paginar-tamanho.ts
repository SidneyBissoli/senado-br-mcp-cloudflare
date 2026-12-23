/** Orçamento do JSON indentado. Reserva 16 mil unidades para cabeçalhos, avisos e rodapé. */
const ORCAMENTO = 64_000;
const tamanho = (item: unknown) => JSON.stringify({ itens: [item] }, null, 2).length;

export function continuacao(pagina: number, temMais: boolean) {
  return {
    pagina, temMais, proximaPagina: temMais ? pagina + 1 : null,
    ...(temMais && { aviso: `Use pagina=${pagina + 1} com os mesmos filtros e limite para continuar.` }),
  };
}

/** Não separa os dois elementos UTF-16 de um caractere. */
export function* partesDoTexto(texto: string, largura: number) {
  if (!Number.isInteger(largura) || largura < 2) throw new RangeError("Largura inválida");
  for (let i = 0; i < texto.length;) {
    let fim = Math.min(i + largura, texto.length);
    if (fim < texto.length && /[\uD800-\uDBFF]/.test(texto[fim - 1])) fim--;
    yield { inicio: i + 1, fim, total: texto.length, texto: texto.slice(i, fim) };
    i = fim;
  }
}

interface Bloco<T> {
  primeiroRegistro: number;
  itens: T[];
  trecho?: { campo: string; inicio: number; fim: number; total: number };
  fragmento?: { inicio: number; fim: number; total: number; texto: string };
}

/** Um registro grande ocupa páginas exclusivas. Os limites contam a posição no
 * vetor original, inclusive se códigos ou conteúdos forem iguais. */
function* repartir<T>(item: T, primeiroRegistro: number, campo: string, teto: number): Generator<Bloco<T>> {
  const vetor = (item as Record<string, unknown>)[campo];
  if (Array.isArray(vetor) && vetor.length) {
    const parte = (i: number, fim: number) => ({ ...item, [campo]: vetor.slice(i, fim) });
    const trechos: Bloco<T>[] = [];
    let i = 0;
    while (i < vetor.length) {
      let fim = i;
      let max = vetor.length;
      while (fim < max) {
        const meio = Math.ceil((fim + max) / 2);
        if (tamanho(parte(i, meio)) <= teto) fim = meio;
        else max = meio - 1;
      }
      if (fim === i) break;
      trechos.push({ primeiroRegistro, itens: [parte(i, fim)], trecho: { campo, inicio: i + 1, fim, total: vetor.length } });
      i = fim;
    }
    // Só entregar a divisão quando TODOS os elementos forem recuperáveis.
    if (i === vetor.length) { yield* trechos; return; }
  }

  // Até uma linha sem vetor, ou um único elemento dele, pode exceder o teto.
  // O JSON compacto já escapou os controles. A segunda serialização no máximo dobra seu tamanho.
  for (const fragmento of partesDoTexto(JSON.stringify(item), Math.floor(teto / 3))) {
    yield { primeiroRegistro, itens: [], fragmento };
  }
}

function* blocos<T>(lista: readonly T[], limite: number, campo: string, teto: number): Generator<Bloco<T>> {
  let itens: T[] = [];
  let usado = 0;
  for (const [i, item] of lista.entries()) {
    const custo = tamanho(item);
    if (itens.length && (itens.length === limite || usado + custo > teto)) {
      yield { primeiroRegistro: i + 1 - itens.length, itens };
      itens = [];
      usado = 0;
    }
    if (custo > teto) yield* repartir(item, i + 1, campo, teto);
    else { itens.push(item); usado += custo; }
  }
  if (itens.length) yield { primeiroRegistro: lista.length + 1 - itens.length, itens };
}

/** Uma única sequência de páginas por consulta, sem cursor ou estado no servidor.
 * Lê apenas até o bloco seguinte. Não deduz continuação por count ou total. */
export function paginarPorTamanho<T>(
  lista: readonly T[], limite: number, pagina: number, unidade: string, campo = "", teto = ORCAMENTO,
) {
  const paginas = blocos(lista, limite, campo, teto);
  let bloco = paginas.next();
  for (let n = 1; n < pagina && !bloco.done; n++) bloco = paginas.next();
  const parte: Bloco<T> = bloco.value ?? { primeiroRegistro: 0, itens: [] };
  const prox = continuacao(pagina, !bloco.done && !paginas.next().done);
  const { trecho, fragmento } = parte;
  const aviso = [
    trecho && `Registro ${parte.primeiroRegistro} em partes. ${trecho.campo} de ${trecho.inicio} a ${trecho.fim} de ${trecho.total}. Conte o registro uma vez.`,
    fragmento && `Registro ${parte.primeiroRegistro} em JSON. Concatene fragmento.texto em ordem até fim=total e leia o JSON para obter a íntegra.`,
    prox.aviso,
  ].filter(Boolean).join(" ");
  return {
    total: lista.length, count: parte.itens.length, unidade, ...parte, ...prox,
    ...(aviso && { aviso }),
  };
}
