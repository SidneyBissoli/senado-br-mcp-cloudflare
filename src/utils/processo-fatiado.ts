/**
 * Leitura do `/processo` (busca de matérias e de processos) em fatias quando a busca é LARGA.
 *
 * Medido em 01/12/2026: sem filtro que estreite, a fonte entrega a busca inteira numa ida — um ano de
 * apresentação pesa 4,4 a 4,7 MB (2019, 2023, 2025), rente à guarda de 5 MB do servidor, e leva até
 * 9,3 s, rente aos 10 s por tentativa; `ano` sozinho (a numeração) dá 4,2 MB e 8,9 s (2025). O mês
 * mais cheio medido pesa 0,58 MB (mar/2023). A fonte devolve em ordem crescente de apresentação,
 * sem `id` repetido.
 *
 * Plano:
 * - filtro que estreita (sigla, número, termo, autor, código do autor): uma ida, como sempre;
 * - janela de apresentação com mais de um mês: um mês por ida (até 24 meses; acima disso, recusa
 *   pedindo um filtro — hoje essa busca já falhava na guarda de tamanho);
 * - `ano` sozinho, sem `tramitando`: duas idas, em tramitação e fora dela (≈2 mil + 3 mil itens).
 *   Fatiar `ano` por mês não serve: a numeração de 2025 tem matérias apresentadas de 2024 a 2026.
 */
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { CACHE_ON_DEMAND } from "../types.js";
import { ensureArray } from "./validation.js";
import { dataBR, diasEntre, fatiar, hojeEmBrasilia, lerFatias, maisAntigo, type Fatia } from "./janela.js";

export type Qp = Record<string, string>;

const ESTREITAM = ["sigla", "numero", "termo", "autor", "codigoParlamentarAutor"] as const;
export const MAX_MESES_SEM_FILTRO = 24;

export type PlanoDeLeitura =
  | { tipo: "unica" }
  | { tipo: "meses"; fatias: Fatia[] }
  | { tipo: "tramitacao" }
  | { tipo: "recusa"; mensagem: string };

export function planoDeLeitura(qp: Qp, hoje = hojeEmBrasilia()): PlanoDeLeitura {
  if (ESTREITAM.some((k) => qp[k] !== undefined && qp[k] !== "")) return { tipo: "unica" };
  const di = qp.dataInicioApresentacao as string | undefined;
  if (di) {
    const df = (qp.dataFimApresentacao as string | undefined) ?? hoje;
    if (diasEntre(di, df) <= 31) return { tipo: "unica" };
    const fatias = fatiar(di, df, "mes");
    if (fatias.length > MAX_MESES_SEM_FILTRO) {
      return {
        tipo: "recusa",
        mensagem:
          `A busca de ${dataBR(di)} a ${dataBR(df)} sem filtro não aceita mais de ${MAX_MESES_SEM_FILTRO} meses: ` +
          "um ano sem filtro já pesa perto de 5 MB na fonte. Informe `sigla`, palavra-chave ou autor, ou encurte o período.",
      };
    }
    return { tipo: "meses", fatias };
  }
  if (qp.ano !== undefined && qp.tramitando === undefined && !qp.dataFimApresentacao) return { tipo: "tramitacao" };
  return { tipo: "unica" };
}

export interface LeituraDeProcessos {
  itens: any[];
  fetchedAt: string;
  /** Rótulos das fatias que a fonte não entregou (a resposta avisa que a lista está incompleta). */
  naoLidos: string[];
}

const chaveDeOrdem = (p: any): [string, number] => [String(p?.dataApresentacao ?? ""), Number(p?.id ?? 0)];

/** Junta as fatias na ordem da fonte (apresentação crescente; empate pelo `id`), sem repetir `id`. */
export function juntarFatias(listas: any[][]): any[] {
  const vistos = new Set<string>();
  const todos: any[] = [];
  for (const lista of listas) {
    for (const p of lista) {
      const k = p?.id != null ? String(p.id) : null;
      if (k) {
        if (vistos.has(k)) continue;
        vistos.add(k);
      }
      todos.push(p);
    }
  }
  return todos.sort((a, b) => {
    const [da, ia] = chaveDeOrdem(a);
    const [db, ib] = chaveDeOrdem(b);
    return da.localeCompare(db) || ia - ib;
  });
}

/**
 * Lê o `/processo` segundo o plano. `plano.tipo` "recusa" não chega aqui (o handler responde antes).
 * Cada fatia tem cache próprio (`cacheName` + os parâmetros da fatia), como a ida única tinha.
 */
export async function lerProcessos(cacheName: string, qp: Qp, plano: PlanoDeLeitura, baseUrl: string): Promise<LeituraDeProcessos> {
  const ler = async (q: Qp) => {
    const { value, fetchedAt } = await cachedFetchWithMeta(cacheName, q, CACHE_ON_DEMAND, () => upstreamFetch("/processo", q, baseUrl));
    return { itens: ensureArray(value as any), fetchedAt: fetchedAt as string };
  };
  if (plano.tipo === "unica" || plano.tipo === "recusa") {
    const r = await ler(qp);
    return { ...r, naoLidos: [] };
  }
  const fatias: Array<{ rotulo: string; q: Qp }> = plano.tipo === "meses"
    ? plano.fatias.map((f) => ({ rotulo: f.inicio.slice(0, 7), q: { ...qp, dataInicioApresentacao: f.inicio, dataFimApresentacao: f.fim } }))
    : [
        { rotulo: "em tramitação", q: { ...qp, tramitando: "S" } },
        { rotulo: "fora de tramitação", q: { ...qp, tramitando: "N" } },
      ];
  const { lidas, falhas } = await lerFatias(fatias, (f) => ler(f.q));
  if (lidas.length === 0) throw falhas[0].erro;
  return {
    itens: juntarFatias(lidas.map((l) => l.valor.itens)),
    fetchedAt: maisAntigo(lidas.map((l) => l.valor.fetchedAt)) as string,
    naoLidos: falhas.map((f) => f.fatia.rotulo),
  };
}

/** Aviso de lista incompleta (nunca some calado). */
export function avisoDeProcessosNaoLidos(naoLidos: string[], plano: PlanoDeLeitura): string | undefined {
  if (naoLidos.length === 0) return undefined;
  const oQue = plano.tipo === "meses" ? `os meses ${naoLidos.join(", ")}` : `a parte ${naoLidos.join(", ")}`;
  return `ATENÇÃO: a fonte falhou ao entregar ${oQue}; a lista e o total estão INCOMPLETOS — repita a consulta mais tarde.`;
}
