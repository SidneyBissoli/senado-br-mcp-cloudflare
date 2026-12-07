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
 *
 * `termo` e `autor` NÃO destravam a fonte (bug de 06/12/2026: "PL sobre obsolescência programada"
 * dava zero). A especificação do `/processo` lista os parâmetros "obrigatórios" (número, ano, sigla,
 * código do autor, `tramitando=S`, datas…); sem nenhum deles a fonte devolve SÓ o que tramita hoje,
 * calada — medido: `termo=obsolescência` → 2 matérias, todas em tramitação; com `sigla=PL` → 3, entre
 * elas o PL 805/2024, já enviado à Câmara. `tramitando=N` com `termo` dá 400, e `termo` com janela
 * acima de um ano também ("Limite o período a um ano"). `sigla` destrava e aceita até 5 siglas
 * separadas por vírgula (6 dá 400). Por isso `termo`/`autor` sem parâmetro que destrave leem "por
 * tipo": a ida de sempre (em tramitação, todos os tipos) + uma ida por grupo de 5 siglas (em
 * tramitação e encerradas), e a janela de apresentação, quando passa de um ano, é filtrada aqui.
 */
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { CACHE_ON_DEMAND } from "../types.js";
import { ensureArray } from "./validation.js";
import { dataBR, diasEntre, excedeUmAno, fatiar, hojeEmBrasilia, lerFatias, maisAntigo, type Fatia } from "./janela.js";

export type Qp = Record<string, string>;

/** Filtros que estreitam E destravam a fonte (estão entre os "obrigatórios" da especificação). */
const DESTRAVAM = ["sigla", "numero", "codigoParlamentarAutor"] as const;
/** Filtros que estreitam mas NÃO destravam: sozinhos, a fonte só olha o que tramita hoje. */
const LIVRES = ["termo", "autor"] as const;
export const MAX_MESES_SEM_FILTRO = 24;
/** Teto medido da fonte: `sigla` com 5 valores separados por vírgula passa; com 6, 400. */
export const SIGLAS_POR_IDA = 5;
/**
 * Idas da leitura por tipo: em cada uma, as siglas cujas matérias (em tramitação e ENCERRADAS) a busca
 * por `termo`/`autor` traz. Siglas grandes vão sozinhas: medido em 06/12/2026, `termo=saúde` com
 * `sigla=PL` leva 2,5 s e 0,9 MB, com `PL,PLS` 4,6 s e 1,7 MB, e com as cinco maiores juntas a fonte
 * não responde em 40 s — por isso uma sigla por ida.
 *
 * Tipos médios (07/12/2026): varridos ano a ano `termo=saúde` e `termo=educação`, 52% e 36% das
 * encerradas estavam FORA das proposições — requerimentos (RQS, REQ) e, depois, mensagens, PLN,
 * avisos, vetos, relatórios. Os médios entram em grupos de 5 (≈1 s e ≤ 0,7 MB por grupo com
 * `saúde`); o PLN vai sozinho (`termo=crédito`: 1,3 MB e 8 s). Os requerimentos ficam FORA, por
 * decisão do dono de 07/12/2026: `termo=informações` com `sigla=RQS` dá 8,7 MB e 29 s, acima da
 * guarda de 5 MB e dos 10 s por tentativa — na busca ampla, toda palavra comum atrasaria e sairia
 * incompleta. Quem quer requerimentos informa `sigla` (a resposta diz isso, `avisoDeCobertura`).
 * Varrer ano a ano (que cobriria todas as 184 siglas) não serve: 81 idas, 40 s, e a fonte responde
 * 429 em seguida.
 */
export const GRUPOS_DAS_ENCERRADAS: readonly (readonly string[])[] = [
  ["PL"], ["PLS"], ["PLC"], ["PEC"], ["PLP"], ["PDL"], ["PDS"], ["PRS"], ["MPV"], ["PLV"],
  ["PLN"],
  ["MSG", "MSF", "RAS", "RDH", "INS"],
  ["VET", "AVS", "OFS", "SUG", "SCD"],
  ["RCE", "RMA", "RQE", "RCT", "PDN"],
  ["RRE", "RDR", "VETDF", "ECD", "MCN"],
];
/** Fora da busca ampla por decisão (custo medido acima): só com `sigla` explícita. */
export const SIGLAS_DOS_REQUERIMENTOS = ["RQS", "REQ"] as const;
export const SIGLAS_DAS_ENCERRADAS: readonly string[] = GRUPOS_DAS_ENCERRADAS.flat();

export type PlanoDeLeitura =
  | { tipo: "unica" }
  | { tipo: "meses"; fatias: Fatia[] }
  | { tipo: "tramitacao" }
  | { tipo: "porTipo"; grupos: string[][]; soEncerradas: boolean; inicio?: string; fim?: string }
  | { tipo: "recusa"; mensagem: string };

const tem = (v: string | undefined) => v !== undefined && v !== "";

const gruposDeSiglas = (): string[][] => GRUPOS_DAS_ENCERRADAS.map((g) => [...g]);

export function planoDeLeitura(qp: Qp, hoje = hojeEmBrasilia()): PlanoDeLeitura {
  if (DESTRAVAM.some((k) => tem(qp[k]))) return { tipo: "unica" };
  const livre = LIVRES.some((k) => tem(qp[k]));
  if (livre && (tem(qp.ano) || qp.tramitando === "S")) return { tipo: "unica" };
  if (livre) {
    const ini = qp.dataInicioApresentacao as string | undefined;
    const fim = qp.dataFimApresentacao as string | undefined;
    // Janela de até um ano destrava (e traz as encerradas); só o fim, ou mais de um ano, não.
    if (ini && !excedeUmAno(ini, fim ?? hoje)) return { tipo: "unica" };
    return {
      tipo: "porTipo",
      grupos: gruposDeSiglas(),
      soEncerradas: qp.tramitando === "N",
      ...(ini ? { inicio: ini } : {}),
      ...(fim ? { fim } : {}),
    };
  }
  if (qp.tramitando === "N" && !tem(qp.ano) && !tem(qp.dataInicioApresentacao) && !tem(qp.dataFimApresentacao)) {
    return {
      tipo: "recusa",
      mensagem: "A fonte só lista matérias encerradas junto com outro filtro: informe `sigla`, número, `ano`, palavra-chave, autor ou o período de apresentação.",
    };
  }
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

/** As idas de um plano fatiado, cada uma com o rótulo que o aviso de falha cita. */
export function fatiasDoPlano(qp: Qp, plano: PlanoDeLeitura): Array<{ rotulo: string; q: Qp }> {
  if (plano.tipo === "meses") {
    return plano.fatias.map((f) => ({ rotulo: f.inicio.slice(0, 7), q: { ...qp, dataInicioApresentacao: f.inicio, dataFimApresentacao: f.fim } }));
  }
  if (plano.tipo === "porTipo") {
    // A janela longa sai da ida (a fonte a recusaria) e é filtrada depois.
    const { dataInicioApresentacao: _i, dataFimApresentacao: _f, tramitando: _t, ...base } = qp;
    return [
      ...(plano.soEncerradas ? [] : [{ rotulo: "em tramitação", q: { ...base, tramitando: "S" } }]),
      ...plano.grupos.map((g) => ({
        rotulo: `tipos ${g.join(", ")}`,
        q: { ...base, sigla: g.join(","), ...(plano.soEncerradas ? { tramitando: "N" } : {}) },
      })),
    ];
  }
  return [
    { rotulo: "em tramitação", q: { ...qp, tramitando: "S" } },
    { rotulo: "fora de tramitação", q: { ...qp, tramitando: "N" } },
  ];
}

const diaDe = (p: any): string => String(p?.dataApresentacao ?? "").slice(0, 10);

function filtrarApresentacao(itens: any[], inicio?: string, fim?: string): any[] {
  if (!inicio && !fim) return itens;
  return itens.filter((p) => (!inicio || diaDe(p) >= inicio) && (!fim || diaDe(p) <= fim));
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
  const fatias = fatiasDoPlano(qp, plano);
  const { lidas, falhas } = await lerFatias(fatias, (f) => ler(f.q));
  if (lidas.length === 0) throw falhas[0].erro;
  let itens = juntarFatias(lidas.map((l) => l.valor.itens));
  if (plano.tipo === "porTipo") itens = filtrarApresentacao(itens, plano.inicio, plano.fim);
  return {
    itens,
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

/**
 * O que a leitura "por tipo" cobre, dito na resposta: as encerradas só entram dos tipos da lista.
 * Sem isso, uma matéria encerrada de outro tipo faltaria calada — o mesmo defeito, menor.
 */
export function avisoDeCobertura(plano: PlanoDeLeitura): string | undefined {
  if (plano.tipo !== "porTipo") return undefined;
  const tipos = plano.grupos.flat().join(", ");
  const req = SIGLAS_DOS_REQUERIMENTOS.join(" ou ");
  return plano.soEncerradas
    ? `Matérias encerradas procuradas entre os tipos ${tipos}; requerimentos e outros tipos não entram: para eles, informe \`sigla\` (requerimentos: ${req}).`
    : `Inclui as matérias em tramitação de todos os tipos e as já encerradas dos tipos ${tipos}; requerimentos encerrados e outros tipos não entram: para eles, informe \`sigla\` (requerimentos: ${req}).`;
}
