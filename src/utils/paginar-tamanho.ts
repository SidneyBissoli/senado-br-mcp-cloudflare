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
    // No envelope { itens: [{ campo: [...] }] }, cada elemento ocupa oito
    // espaços de recuo por linha. O fechamento acrescenta seis espaços.
    // Medir o vetor uma vez evita serializar o restante a cada trecho.
    const fixo = tamanho(parte(0, 0)) + 6;
    const fins: number[] = [];
    let usado = fixo;
    let i = 0;
    for (; i < vetor.length; i++) {
      const json = JSON.stringify(vetor[i] ?? null, null, 2);
      // Vírgula e quebra de linha. No último item a quebra antes do
      // fechamento substitui a vírgula.
      let custo = json.length + 10;
      for (let j = json.indexOf("\n"); j >= 0; j = json.indexOf("\n", j + 1)) custo += 8;
      if (fixo + custo > teto) break;
      if (usado + custo > teto) {
        fins.push(i);
        usado = fixo;
      }
      usado += custo;
    }
    // Um único elemento excessivo exige fragmentos do registro inteiro.
    // Até confirmar isso, guardar só as posições e não os subvetores.
    if (i === vetor.length) {
      fins.push(i);
      let inicio = 0;
      for (const fim of fins) {
        yield { primeiroRegistro, itens: [parte(inicio, fim)], trecho: { campo, inicio: inicio + 1, fim, total: vetor.length } };
        inicio = fim;
      }
      return;
    }
  }

  // Até uma linha sem vetor, ou um único elemento dele, pode exceder o teto.
  // O JSON compacto já escapou os controles. A segunda serialização no máximo dobra seu tamanho.
  for (const fragmento of partesDoTexto(JSON.stringify(item), Math.floor(teto / 3))) {
    yield { primeiroRegistro, itens: [], fragmento };
  }
}

function* blocos<F, T>(lista: readonly F[], projetar: (item: F) => T, limite: number, campo: string, teto: number): Generator<Bloco<T>> {
  let itens: T[] = [];
  let usado = 0;
  for (const [i, bruto] of lista.entries()) {
    if (itens.length === limite) {
      yield { primeiroRegistro: i + 1 - itens.length, itens };
      itens = [];
      usado = 0;
    }
    const item = projetar(bruto);
    const custo = tamanho(item);
    if (itens.length && usado + custo > teto) {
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
  return paginarComProjecao(lista, item => item, limite, pagina, unidade, campo, teto);
}

/** Transforma só os registros percorridos até a página pedida. */
export function paginarComProjecao<F, T>(
  lista: readonly F[], projetar: (item: F) => T, limite: number, pagina: number,
  unidade: string, campo = "", teto = ORCAMENTO,
) {
  const paginas = blocos(lista, projetar, limite, campo, teto);
  let bloco = paginas.next();
  for (let n = 1; n < pagina && !bloco.done; n++) bloco = paginas.next();
  const parte: Bloco<T> = bloco.value ?? { primeiroRegistro: 0, itens: [] };
  const { trecho, fragmento } = parte;
  const recorte = trecho ?? fragmento;
  const ultimo = parte.primeiroRegistro + Math.max(1, parte.itens.length) - 1;
  const prox = continuacao(pagina, !bloco.done && (ultimo < lista.length || !!recorte && recorte.fim < recorte.total));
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
