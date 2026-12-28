import { normalizeText } from "./validation.js";

/** Busca nos valores exibidos, sem incluir chaves (como "maoDeObra") ou a sintaxe do JSON. */
function contemValor(valor: unknown, termo: string): boolean {
  if (valor == null) return false;
  if (typeof valor === "object") {
    return Object.values(valor).some(item => contemValor(item, termo));
  }
  return normalizeText(valor).includes(termo);
}

/** Aplica a busca textual à linha inteira antes da paginação ou agregação. */
export function filtrarPorValores<T>(itens: T[], filtro?: string): T[] {
  const termo = normalizeText(filtro);
  return termo ? itens.filter(item => contemValor(item, termo)) : itens;
}
