import { colecaoOficial } from "../utils/upstream-parse.js";
import { paginarPorTamanho } from "../utils/paginar-tamanho.js";
import { codigoPositivo } from "../utils/validation.js";

export function lerEncontros(bruto: any, secao: string, codigo: number) {
  if (secao === "pauta" && bruto?.ServicoPlenario?.itensPauta !== undefined) {
    const itemPauta = colecaoOficial(bruto, ["ServicoPlenario.itensPauta.itemPauta"], "pauta do encontro",
      item => codigoPositivo(item.codigoEncontroLegislativo) === codigo);
    return [{ itensPauta: { ...bruto.ServicoPlenario.itensPauta, itemPauta } }];
  }
  return colecaoOficial(bruto, ["ServicoPlenario.encontros.encontro",
    "encontros.encontro", "encontro", ""], "encontro do plenário");
}

/** Preserve a estrutura original nas páginas pequenas. Nas grandes, mantenha a pauta
 * junto das inscrições. Só o intervalo indicado em trecho muda entre as páginas. */
export function paginaEncontro(encontro: any, pagina: number) {
  const oradores = encontro?.oradores;
  if (Array.isArray(oradores?.orador) && oradores.orador.length && Object.keys(oradores).length === 1) {
    const plano = { ...encontro, oradores: oradores.orador };
    const repartir = (n: number) => paginarPorTamanho([plano], 1, n, "encontros", "oradores", 52_000);
    const { itens, trecho, fragmento, ...p } = repartir(pagina);
    if (!fragmento && (itens.length || !repartir(1).fragmento)) {
      const item = itens[0];
      return {
        ...p,
        ...(trecho && { trecho: { ...trecho, campo: "oradores.orador" } }),
        encontro: item ? { ...item, oradores: { orador: item.oradores } } : null,
      };
    }
  }
  const { itens, ...p } = paginarPorTamanho([encontro], 1, pagina, "resultados", "", 52_000);
  return { ...p, encontro: itens[0] ?? null };
}

/** Conte os itens na pauta completa, antes de separar o envelope em páginas.
 * Um formato antigo sem a coleção identificável não comprova uma pauta vazia. */
export function totalItensPauta(encontros: Record<string, unknown>[]): number | null {
  let total = 0;
  for (const encontro of encontros) {
    const pauta = encontro.itensPauta;
    if (!pauta || typeof pauta !== "object" || !("itemPauta" in pauta)) return null;
    const itens = pauta.itemPauta;
    if (Array.isArray(itens)) total += itens.length;
    else if (itens && typeof itens === "object") total++;
    else return null;
  }
  return encontros.length ? total : null;
}
