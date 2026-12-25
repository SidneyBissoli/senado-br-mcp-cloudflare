import { arredondarEstatisticas, computarEstatisticas, type Estatisticas } from "./estatisticas.js";

/** Chave opaca. Preserva zeros à esquerda e rejeita valores inválidos em vez de coagi-los. */
export function codigoPositivo(v: unknown): string | null {
  if (typeof v === "number") return Number.isSafeInteger(v) && v > 0 ? String(v) : null;
  if (typeof v !== "string") return null;
  const s = v.trim();
  return /^\d+$/.test(s) && /[1-9]/.test(s) ? s : null;
}

interface Registro {
  chave: string | null;
  rotulo: string;
  valor: number;
}

/**
 * A chave decide quem entra em cada soma. O rótulo serve só para exibição.
 * Linhas sem chave ficam avulsas. A posição diferencia rótulos repetidos
 * dentro deste resultado, sem publicar a chave nem criar um ID longitudinal.
 */
export function rankingRegistros(registros: Registro[]) {
  const porChave = new Map<string | symbol, { rotulos: Set<string>; valores: number[]; centavos: number }>();
  for (const { chave, rotulo, valor } of registros) {
    const k = chave ?? Symbol();
    let grupo = porChave.get(k);
    if (!grupo) {
      grupo = { rotulos: new Set(), valores: [], centavos: 0 };
      porChave.set(k, grupo);
    }
    grupo.rotulos.add(rotulo);
    grupo.valores.push(valor);
    grupo.centavos += Math.round(valor * 100);
  }

  const frequencias = new Map<string, number>();
  let divergentes = 0;
  const ordem = Array.from(porChave, ([chave, g]) => {
    if (g.rotulos.size > 1) divergentes++;
    const nome = g.rotulos.size > 1 ? "(nomes divergentes)" : [...g.rotulos][0];
    frequencias.set(nome, (frequencias.get(nome) ?? 0) + 1);
    return { nome, ...g, chave: typeof chave === "string" ? chave : "" };
  });
  const comparar = (a: string, b: string) => a === b ? 0 : a < b ? -1 : 1;
  ordem.sort((a, b) => b.centavos - a.centavos || comparar(a.nome, b.nome) || comparar(a.chave, b.chave));
  const grupos = ordem.slice(0, 50).map(({ nome, valores, centavos }, i) => {
    const grupo = frequencias.get(nome)! > 1 ? nome + " (grupo " + (i + 1) + ")" : nome;
    const linhas = valores.sort((a, b) => a - b).map(valor => ({ valor }));
    const e = computarEstatisticas(linhas, r => Number(r.valor)) as Estatisticas;
    return { grupo, ...arredondarEstatisticas(e), soma: centavos / 100 };
  });
  const avisos: string[] = [];
  if (ordem.length > grupos.length) avisos.push(`Exibidos os primeiros ${grupos.length} de ${ordem.length} grupos.`);
  if (divergentes) avisos.push(`Grupos com nomes divergentes e sem atribuição nominal: ${divergentes}.`);
  if (frequencias.size < ordem.length) avisos.push("Rótulos repetidos têm numeração válida apenas nesta resposta.");
  if (ordem.some((g, i) => i > 0 && g.centavos === ordem[i - 1].centavos)) {
    avisos.push("Há empate em centavos. A posição entre valores iguais não indica vantagem.");
  }
  return { grupos, totalGrupos: ordem.length, avisos };
}
