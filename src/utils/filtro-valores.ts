import { normalizeText } from "./validation.js";

/** Busca nos valores exibidos, sem incluir chaves (como "maoDeObra") ou a sintaxe do JSON. */
function contemValor(valor: unknown, termo: string, normalizar: (v: unknown) => string): boolean {
  if (valor == null) return false;
  if (typeof valor === "object") {
    return Object.values(valor).some(item => contemValor(item, termo, normalizar));
  }
  return normalizar(valor).includes(termo);
}

/** Aplica a busca textual à linha inteira antes da paginação ou agregação. */
export function filtrarPorValores<T>(itens: T[], filtro?: string, normalizar = normalizeText): T[] {
  const termo = normalizar(filtro);
  return termo ? itens.filter(item => contemValor(item, termo, normalizar)) : itens;
}

/** As tabelas legislativas ignoram maiúsculas, mas distinguem acentos. */
export function filtrarTabela<T>(linhas: T[], filtro?: string): T[] {
  return filtrarPorValores(linhas, filtro, v => String(v ?? "").toLowerCase());
}
