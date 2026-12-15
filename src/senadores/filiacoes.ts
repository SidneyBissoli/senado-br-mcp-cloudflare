/**
 * Partido da ÉPOCA para `senado_listar_senadores` com `legislatura` (decisão do dono, 15/12/2026).
 *
 * A lista da legislatura só traz o partido ATUAL (ou o último) de cada pessoa, e nada nas antigas:
 * filtrar por ela respondia 0 para ARENA na 45ª e PFL na 50ª, onde a fonte publica 62 e 40 filiados. As
 * filiações com data existem, uma consulta por pessoa (`/senador/{codigo}/filiacoes`); o retrato em
 * `src/data/filiacoes-partidarias.ts` as congela, e vale igual no Worker e no pacote npm.
 *
 * Cobertura medida em 15/12/2026, 2.051 pessoas de 57 legislaturas (a 36ª não tem lista): da 49ª em
 * diante, 969 de 973 registros de exercício têm filiação datada no período; na 48ª, 39 de 61 pessoas;
 * da 1ª à 47ª nenhuma filiação datada cai no período, e quase todas vêm SEM data.
 */

import { normalizeText } from "../utils/validation.js";

/** `[sigla (ou nome, quando a fonte não dá sigla), início, fim]`; datas `AAAA-MM-DD` ou null. */
export type FiliacaoCompacta = readonly [partido: string, inicio: string | null, fim: string | null];

export interface FiliacoesSnapshot {
  extraidoEm: string;
  /** Pessoas consultadas, inclusive as sem nenhuma filiação publicada (que não entram em `pessoas`). */
  pessoasLidas: number;
  /** Número da legislatura → `[início, fim]`. */
  legislaturas: Readonly<Record<string, readonly [string, string]>>;
  pessoas: Readonly<Record<string, readonly FiliacaoCompacta[]>>;
}

export interface Filiacao {
  partido: string;
  dataFiliacao: string | null;
  dataDesfiliacao: string | null;
}

export interface PartidosDaEpoca {
  /** Filiações que cruzam o período da legislatura. */
  naLegislatura: Filiacao[];
  /** Filiações que a fonte publica sem data: não se sabe se valiam na legislatura. */
  semData: Filiacao[];
}

const abrir = ([partido, dataFiliacao, dataDesfiliacao]: FiliacaoCompacta): Filiacao => ({ partido, dataFiliacao, dataDesfiliacao });

/**
 * O que se sabe do partido de uma pessoa numa legislatura. `partidoDaLista` (lido ao vivo) só entra na
 * legislatura que ainda não terminou: cobre quem mudou de partido, ou chegou, depois do retrato.
 */
export function partidosDaEpoca(
  snapshot: FiliacoesSnapshot,
  codigo: number,
  legislatura: number,
  partidoDaLista: string | null,
  hoje: string,
): PartidosDaEpoca {
  const filiacoes = snapshot.pessoas[String(codigo)] ?? [];
  const periodo = snapshot.legislaturas[String(legislatura)];
  const semData = filiacoes.filter(([, inicio]) => inicio === null).map(abrir);
  if (!periodo) return { naLegislatura: [], semData: filiacoes.map(abrir) };
  const [de, ate] = periodo;
  const naLegislatura = filiacoes
    .filter(([, inicio, fim]) => inicio !== null && inicio <= ate && (fim === null || fim >= de))
    .map(abrir);
  if (partidoDaLista && ate >= hoje && !naLegislatura.some((f) => casaPartido(f.partido, partidoDaLista))) {
    naLegislatura.unshift({ partido: partidoDaLista, dataFiliacao: null, dataDesfiliacao: null });
  }
  return { naLegislatura, semData };
}

const limpa = (s: unknown) => normalizeText(String(s ?? "")).trim().toUpperCase();

/**
 * Match a party filter tolerantly (OBS-6). The upstream stores the official sigla
 * ("PODEMOS"), so an exact match against a common short form ("PODE") silently
 * returned 0. Accept an exact match, or a prefix relationship when the shorter side
 * has ≥4 chars (catches PODE↔PODEMOS without collapsing PP↔PPS). Accents are ignored
 * ("UNIAO" = "UNIÃO").
 */
export function casaPartido(sigla: unknown, filtro: string): boolean {
  const sp = limpa(sigla);
  const p = limpa(filtro);
  if (!sp || !p) return false;
  if (sp === p) return true;
  return Math.min(sp.length, p.length) >= 4 && (sp.startsWith(p) || p.startsWith(sp));
}

/**
 * Siglas que a fonte reescreve com o nome atual do partido, inclusive em filiações antigas: PMDB, PPS,
 * PRB, PSDC e SD não aparecem em nenhuma das 2.869 filiações lidas em 15/12/2026, e PR só nas sem data,
 * onde é outro partido (o Partido Republicano de antes de 1965). Só vale quando a sigla pedida não existe
 * na legislatura. PFL→DEM e DEM→UNIÃO não entram: a fonte os guarda separados, cada um com as suas datas.
 */
const SIGLA_NA_FONTE: Readonly<Record<string, string>> = {
  PMDB: "MDB", PPS: "CIDADANIA", PRB: "REPUBLICANOS", PR: "PL", PTN: "PODE", PTDOB: "AVANTE",
  "PT DO B": "AVANTE", PSDC: "DC", SD: "SOLIDARIEDADE", "SEM PARTIDO": "S/Partido",
};

/** A sigla a procurar: a pedida, ou a que a fonte usa no lugar dela quando a pedida não existe ali. */
export function siglaNaFonte(filtro: string, existentes: Iterable<string>): string {
  for (const s of existentes) if (casaPartido(s, filtro)) return filtro;
  return SIGLA_NA_FONTE[limpa(filtro)] ?? filtro;
}
