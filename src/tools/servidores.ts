/**
 * Group P — Servidores / Gestão de Pessoas (4 tools)
 * senado_servidores, senado_remuneracoes_servidores, senado_horas_extras,
 * senado_pessoal_tabelas (funde os antigos quantitativos_pessoal + pessoal_listas)
 *
 * Consumes the ADMINISTRATIVE open data API. The remunerações dataset is
 * ~5.5 MB/month and the servidores lists are ~3 MB, so both use the raised
 * size guard and are filtered in-Worker.
 */

import { codigoPositivo, rankingRegistros } from "../utils/ranking-registros.js";
import { paginarComProjecao } from "../utils/paginar-tamanho.js";
import type { SenadoToolHost } from "../tool-host.js";
import { paginar, type Pagina } from "../utils/paginar.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { admFetch, admFetchLarge } from "../throttle/adm.js";
import { errorFrom, ensureArray, parseBRL } from "../utils/validation.js";
import { unwrapAdmEnvelope } from "../utils/upstream-parse.js";
import { NOTA_DERIVACAO_BRUTO, NOTA_DERIVACAO_SOMAS, NOTA_DERIVACAO_SUBORDINADAS, derivado, derivadoDeEstatisticas, provenanceFor, resultWithProvenance } from "../utils/provenance.js";
import {
  computarEstatisticas,
  arredondarEstatisticas,
  arredondarEntradas,
  type Estatisticas,
  type EstatisticasPorGrupo,
} from "../utils/estatisticas.js";
import { CACHE_SEMI_STATIC, CACHE_STATIC } from "../types.js";
import { matchesFiltro, matchesFiltroCampo } from "./contratacoes.js";
import { toolError } from "../utils/validation.js";
import {
  indiceEstrutura,
  provenanceEstrutura,
} from "./estrutura.js";
import {
  resolverOrgao,
  sugerirOrgaos,
  classificarLotacaoExata,
  casarLotacaoAproximado,
  casarLotacaoPorSufixoAncestral,
  aliasesDeSiglasDoCadastro,
  ehPseudoUnidadeSituacional,
  ehLotacaoParlamentar,
  subarvore,
  ESTRUTURA_VINTAGE,
  type CasamentoAproximado,
} from "../estrutura/resolver.js";
import { withFieldSources, type Provenance } from "../utils/provenance.js";
import { RecursoAusenteError } from "../throttle/upstream.js";
import { hojeEmBrasilia, lerFatias, maisAntigo } from "../utils/janela.js";

/** Parse a civil-servant list item (snake_case). */
/** A página comum sem a lista: a tool devolve os itens no campo de nome próprio (`servidores`). */
function paginaSemItens<T>(p: Pagina<T>): Omit<Pagina<T>, "itens"> {
  const { itens: _itens, ...resto } = p;
  return resto;
}

export function parseServidor(s: any) {
  return {
    nome: s.nome || "",
    vinculo: s.vinculo || null,
    situacao: s.situacao || null,
    cargo: s.cargo || null,
    especialidade: s.especialidade || null,
    funcao: s.funcao || null,
    lotacao: s.lotacao || null,
    categoria: s.categoria || null,
    cedido: s.cedido || null,
    anoAdmissao: s.ano_admissao ?? null,
  };
}

/** Sum the numeric fields of a remuneration item (gross composition). */
export function resumoRemuneracao(r: any) {
  // Values arrive as pt-BR strings ("41.441,26", "-2.777,41"); a plain Number() -> NaN -> 0.
  const num = (v: unknown) => parseBRL(v);
  return {
    nome: r.nome || "",
    tipoFolha: r.tipo_folha || null,
    remuneracaoBasica: num(r.remuneracao_basica),
    vantagensPessoais: num(r.vantagens_pessoais),
    funcaoComissionada: num(r.funcao_comissionada),
    gratificacaoNatalina: num(r.gratificacao_natalina),
    horasExtras: num(r.horas_extras),
    outrasEventuais: num(r.outras_eventuais),
    abonoPermanencia: num(r.abono_permanencia),
    diarias: num(r.diarias),
    auxilios: num(r.auxilios),
    bruto: Math.round((num(r.remuneracao_basica) + num(r.vantagens_pessoais) + num(r.funcao_comissionada) +
      num(r.gratificacao_natalina) + num(r.horas_extras) + num(r.outras_eventuais) + num(r.abono_permanencia)) * 100) / 100,
  };
}

/**
 * Provenance of the non-statistics remuneration modes (contract v1.3): `detalhe` carries the
 * server-summed `bruto` per row; `resumo` (the default) sums and averages that `bruto` per
 * `tipoFolha`, so its note names both calculations.
 */
export const provenanceDaRemuneracao = (prov: Provenance, modo: "resumo" | "detalhe"): Provenance =>
  modo === "detalhe"
    ? derivado(prov, NOTA_DERIVACAO_BRUTO)
    : derivado(prov, `${NOTA_DERIVACAO_SOMAS} ${NOTA_DERIVACAO_BRUTO}`);

/** Overtime outside `estatisticas`: `valorTotal` at the top is the server's sum of the rows. */
export const provenanceDasHorasExtras = (prov: Provenance): Provenance => derivado(prov, NOTA_DERIVACAO_SOMAS);

/** The 7 columns that sum into `bruto` (identical composition to `resumoRemuneracao`). */
const COMPONENTES_BRUTO = [
  "remuneracaoBasica", "vantagensPessoais", "funcaoComissionada", "gratificacaoNatalina",
  "horasExtras", "outrasEventuais", "abonoPermanencia",
] as const;

/** Every numeric column carried through consolidation (summed line-by-line per servant). */
const COLUNAS_NUMERICAS = [
  ...COMPONENTES_BRUTO,
  "previdencia", "faltas", "diarias", "auxilios", "impostoRenda",
  "reversaoTetoConstitucional", "vantagensIndenizatorias", "liquida",
] as const;

export interface RemuneracaoNormalizada {
  sequencial: number | null;
  nome: string;
  tipoFolha: string | null;
  remuneracaoBasica: number;
  vantagensPessoais: number;
  funcaoComissionada: number;
  gratificacaoNatalina: number;
  horasExtras: number;
  outrasEventuais: number;
  abonoPermanencia: number;
  previdencia: number;
  faltas: number;
  diarias: number;
  auxilios: number;
  impostoRenda: number;
  reversaoTetoConstitucional: number;
  vantagensIndenizatorias: number;
  liquida: number;
  bruto: number;
}

const somaBruto = (rec: Pick<RemuneracaoNormalizada, (typeof COMPONENTES_BRUTO)[number]>) =>
  COMPONENTES_BRUTO.reduce((s, c) => s + rec[c], 0);

/**
 * Fully normalize a raw payroll row: every value column parsed to a number (pt-BR
 * strings), carrying `sequencial` (the servant's internal id, shared between the
 * Normal and Suplementar lines of the same person), `nome`, `tipoFolha`, plus the
 * derived `bruto` (sum of the 7 components) and native `liquida`. Unlike
 * `resumoRemuneracao` (kept lean for `modo=detalhe`), this feeds the statistics path,
 * so `bruto` is NOT rounded here — rounding for display happens at the final shape.
 */
export function normalizarRemuneracao(r: any): RemuneracaoNormalizada {
  const num = (v: unknown) => parseBRL(v);
  const rec = {
    sequencial: typeof r.sequencial === "number" ? r.sequencial : (r.sequencial != null ? Number(r.sequencial) : null),
    nome: r.nome || "",
    tipoFolha: r.tipo_folha || null,
    remuneracaoBasica: num(r.remuneracao_basica),
    vantagensPessoais: num(r.vantagens_pessoais),
    funcaoComissionada: num(r.funcao_comissionada),
    gratificacaoNatalina: num(r.gratificacao_natalina),
    horasExtras: num(r.horas_extras),
    outrasEventuais: num(r.outras_eventuais),
    abonoPermanencia: num(r.abono_permanencia),
    previdencia: num(r.previdencia),
    faltas: num(r.faltas),
    diarias: num(r.diarias),
    auxilios: num(r.auxilios),
    impostoRenda: num(r.imposto_renda),
    reversaoTetoConstitucional: num(r.reversao_teto_constitucional),
    vantagensIndenizatorias: num(r.vantagens_indenizatorias),
    liquida: num(r.remuneracao_liquida),
    bruto: 0,
  };
  rec.bruto = somaBruto(rec);
  return rec;
}

/**
 * Consolidate the month's rows by `sequencial`: the payroll carries ~2 rows per person
 * (Normal + Suplementar sharing the same id, and Suplementar can be negative — estornos),
 * so summing per servant nets those out before statistics. Grouping by NAME instead would
 * merge homonyms (~249 in a live month), hence sequencial. `tipoFolha` loses meaning after
 * the merge (marked "consolidado"); `bruto` is recomputed from the summed components (linear).
 * Rows with a missing `sequencial` are left un-merged (each keeps its own bucket).
 */
export function consolidarPorSequencial(normalizados: RemuneracaoNormalizada[]): RemuneracaoNormalizada[] {
  const porSeq = new Map<string, RemuneracaoNormalizada>();
  normalizados.forEach((rec, i) => {
    const chave = rec.sequencial != null ? `s${rec.sequencial}` : `l${i}`;
    const alvo = porSeq.get(chave);
    if (!alvo) {
      porSeq.set(chave, { ...rec, tipoFolha: "consolidado" });
    } else {
      for (const c of COLUNAS_NUMERICAS) alvo[c] += rec[c];
    }
  });
  for (const rec of porSeq.values()) rec.bruto = somaBruto(rec);
  return Array.from(porSeq.values());
}

/** Which numeric field the statistics run over, per the `campo` param (default `bruto`). */
const ACESSOR_CAMPO: Record<string, (r: RemuneracaoNormalizada) => number> = {
  bruto: (r) => r.bruto,
  liquida: (r) => r.liquida,
  remuneracaoBasica: (r) => r.remuneracaoBasica,
  vantagensPessoais: (r) => r.vantagensPessoais,
  funcaoComissionada: (r) => r.funcaoComissionada,
  gratificacaoNatalina: (r) => r.gratificacaoNatalina,
  horasExtras: (r) => r.horasExtras,
  outrasEventuais: (r) => r.outrasEventuais,
  abonoPermanencia: (r) => r.abonoPermanencia,
};

export const CAMPOS_ESTATISTICA = Object.keys(ACESSOR_CAMPO) as [string, ...string[]];

/** Human label for the analyzed column — responses use plain words, never the raw field name. */
const CAMPO_ROTULO: Record<string, string> = {
  bruto: "remuneração bruta",
  liquida: "remuneração líquida",
  remuneracaoBasica: "remuneração básica",
  vantagensPessoais: "vantagens pessoais",
  funcaoComissionada: "função comissionada",
  gratificacaoNatalina: "gratificação natalina",
  horasExtras: "horas extras",
  outrasEventuais: "outras verbas eventuais",
  abonoPermanencia: "abono de permanência",
};

/**
 * Build the `estatisticas=true` response for the payroll tool: normalize rows, optionally
 * consolidate per servant, then crunch the whole set through `computarEstatisticas` and
 * shape a compact block + top/bottom ranking. `agruparPor` forces per-line internally
 * (consolidation erases `tipoFolha`), overriding `consolidar`.
 */
export function estatisticasRemuneracoes(
  itens: any[],
  opts: { campo: string; consolidar: boolean; agruparPor?: "tipoFolha"; topN: number },
) {
  // agruparPor implies per-line: consolidation erases tipoFolha, so it can't coexist.
  const consolidar = opts.agruparPor ? false : opts.consolidar;
  const normalizados = itens.map(normalizarRemuneracao);
  const registros = consolidar ? consolidarPorSequencial(normalizados) : normalizados;
  const acessor = ACESSOR_CAMPO[opts.campo] ?? ACESSOR_CAMPO.bruto;
  const resultado = computarEstatisticas(registros as any, acessor as any, {
    topN: opts.topN,
    ...(opts.agruparPor ? { agruparPor: (r: any) => r.tipoFolha || "(sem tipo)" } : {}),
    // `idInternoFolha` is the payroll's internal row id (ex-`sequencial`): it only
    // disambiguates homonyms — it is NOT a public identifier and must never be cited
    // to the user as if it were one (see SERVER_INSTRUCTIONS).
    identificar: (r: any) => ({ idInternoFolha: r.sequencial ?? null, nome: r.nome }),
    desempate: (r: any) => (r.sequencial ?? Number.MAX_SAFE_INTEGER),
  });

  if (opts.agruparPor) {
    const porGrupo = resultado as EstatisticasPorGrupo;
    return {
      campoAnalisado: CAMPO_ROTULO[opts.campo] ?? opts.campo,
      consolidadoPorServidor: false,
      agrupadoPorRotulo: "tipo de folha",
      totalGrupos: porGrupo.totalGrupos,
      ...(porGrupo.aviso ? { aviso: porGrupo.aviso } : {}),
      grupos: porGrupo.grupos.map((g) => ({
        grupo: g.grupo,
        estatisticas: arredondarEstatisticas(g),
        top: arredondarEntradas(g.top),
        bottom: arredondarEntradas(g.bottom),
      })),
    };
  }

  const e = resultado as Estatisticas;
  return {
    campoAnalisado: CAMPO_ROTULO[opts.campo] ?? opts.campo,
    consolidadoPorServidor: consolidar,
    [consolidar ? "totalServidores" : "totalRegistros"]: e.n,
    estatisticas: arredondarEstatisticas(e),
    top: arredondarEntradas(e.top),
    bottom: arredondarEntradas(e.bottom),
  };
}

/**
 * Parse one horas-extras row (adm snake_case). `valorTotal` is a pt-BR string → number
 * (the canonical value column); `horasExtras` is the raw detail array (dia/quantidade/setor),
 * kept as-is and never used as the value.
 */
export function parseHoraExtra(h: any) {
  return {
    nome: h.nome || "",
    valorTotal: parseBRL(h.valorTotal), // pt-BR string -> number
    competencia: h.mes_ano_prestacao || null, // mês/ano em que a hora extra foi PRESTADA
    pagamento: h.mes_ano_pagamento || null, // mês/ano do PAGAMENTO (≈ o {ano}/{mes} pedido)
    horasExtras: h.horas_extras ?? null, // detalhe cru (dia/quantidade/setor) — nunca o valor
  };
}

/**
 * Resumo do dia a dia de uma linha de horas extras para a LISTA do mês. Varredura de lacunas de
 * 30/11/2026: com o detalhe cru por dia (dia, quantidade, setor), 100 linhas de jan/2025 davam 288
 * mil caracteres — acima do que o cliente recebe. A lista leva `dias`, `horas` (soma, "HHhMM") e
 * `setores` (siglas distintas); o dia a dia continua vindo quando a pergunta é sobre UMA pessoa
 * (filtro `nome`).
 */
export function resumirDiasDeHoraExtra(detalhe: unknown): { dias: number; horas: string; setores: string[] } {
  const dias = ensureArray(detalhe as any) as any[];
  const setores = new Set<string>();
  for (const d of dias) {
    const sigla = d?.setor_prestacao?.sigla;
    if (sigla) setores.add(String(sigla));
  }
  return { dias: dias.length, horas: formatarHoras(minutosDeHoraExtra(detalhe)), setores: [...setores] };
}

/** "dd/mm/aaaa" → "aaaa-mm-dd" para ordenar o dia a dia; o que não casa fica como veio. */
const diaOrdenavel = (dia: unknown): string => {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(dia ?? ""));
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(dia ?? "");
};

/**
 * Funde as linhas que a FONTE repartiu. Medido 01/12/2026: `/horas-extras/{ano}/{mes}` às vezes
 * devolve UMA linha de pagamento em N linhas — mesmo `sequencial` (o servidor), mesma competência,
 * mesmo pagamento, o MESMO `valorTotal` repetido em cada uma — com o dia a dia repartido entre
 * elas (dias disjuntos em todos os 12 meses de 2025). O número de cópias muda de uma leitura para
 * outra (jan/2025, um servidor: 2 cópias em 30/11, 5 em 01/12, a MESMA união de 9 dias), então somar
 * as linhas inflava o total e o tornava instável: jan/2025 lia 755.299,57 num dia e 764.580,48 no
 * outro; fundido, 750.900,85 nas duas leituras. Em 2025: 0,4% do ano, até 2,5% num mês (out).
 * Linhas do mesmo servidor com competência ou valor diferentes são pagamentos distintos e ficam.
 */
export function fundirLinhasRepartidas(linhas: unknown[]): { linhas: any[]; fundidas: number } {
  const porChave = new Map<string, any>();
  const saida: any[] = [];
  let fundidas = 0;
  for (const h of linhas as any[]) {
    const codigo = codigoPositivo(h?.sequencial);
    if (!codigo) {
      saida.push(h);
      continue;
    }
    const chave = JSON.stringify([codigo, h.mes_ano_prestacao, h.mes_ano_pagamento, h.valorTotal]);
    const ja = porChave.get(chave);
    if (!ja) {
      const copia = { ...h, horas_extras: [...(ensureArray(h.horas_extras) as any[])] };
      porChave.set(chave, copia);
      saida.push(copia);
      continue;
    }
    if (ja.nome !== h.nome) ja.nome = null;
    ja.horas_extras.push(...(ensureArray(h.horas_extras) as any[]));
    ja.horas_extras.sort((a: any, b: any) => diaOrdenavel(a?.dia).localeCompare(diaOrdenavel(b?.dia)));
    fundidas++;
  }
  return { linhas: saida, fundidas };
}

/** Soma, em minutos, as quantidades "HHhMM" do dia a dia de uma linha de horas extras. */
export function minutosDeHoraExtra(detalhe: unknown): number {
  let minutos = 0;
  for (const d of ensureArray(detalhe as any) as any[]) {
    const m = /^(\d+)h(\d{2})$/.exec(String(d?.quantidade ?? ""));
    if (m) minutos += Number(m[1]) * 60 + Number(m[2]);
  }
  return minutos;
}

/** Minutos → "HHhMM" (as horas passam de 99 numa soma anual; o zero à esquerda só completa 2 dígitos). */
export function formatarHoras(minutos: number): string {
  return `${String(Math.floor(minutos / 60)).padStart(2, "0")}h${String(minutos % 60).padStart(2, "0")}`;
}

/**
 * A linha de horas extras sem o dia a dia, para o modo ANUAL (sem `mes`). O detalhe diário é quase
 * todo o peso de um mês (medido 01/12/2026: 0,7–1,4 MB por mês em 2025–2026); o ano guarda só o que
 * a série e as estatísticas leem, e é ESTA forma que fica no cache — doze meses crus no cache em
 * memória do Worker passariam de 15 MB.
 */
export function enxugarHoraExtra(h: any): { nome: string; valorTotal: number; competencia: string | null; pagamento: string | null; minutos: number } {
  const p = parseHoraExtra(h);
  return { nome: p.nome, valorTotal: p.valorTotal, competencia: p.competencia, pagamento: p.pagamento, minutos: minutosDeHoraExtra(p.horasExtras) };
}

export type LinhaEnxutaDeHoraExtra = ReturnType<typeof enxugarHoraExtra>;

/**
 * Série mensal de um ano (varredura de lacunas 30/11/2026, B03: a série custava ao modelo 12
 * chamadas e a soma à mão). O mês é o da CHAVE da fonte (`/horas-extras/{ano}/{mes}`), que é o mês de
 * PAGAMENTO — medido 01/12/2026: `/2026/12` já trazia 56 linhas prestadas em 10/2026 e pagas em
 * 12/2026. `linhas: null` = mês fora da cobertura publicada (404 da fonte): sai da série e é nomeado.
 * `servidores` conta NOMES distintos (a fonte não publica matrícula nesta lista).
 */
export function serieAnualHorasExtras(meses: ReadonlyArray<{ mes: number; linhas: LinhaEnxutaDeHoraExtra[] | null }>) {
  const nomesDoAno = new Set<string>();
  let centavosAno = 0;
  let minutosAno = 0;
  let linhasAno = 0;
  const serie: Array<{ mes: number; servidores: number; linhas: number; valorTotal: number; horas: string }> = [];
  const foraDaCobertura: number[] = [];
  for (const { mes, linhas } of [...meses].sort((a, b) => a.mes - b.mes)) {
    if (linhas === null) {
      foraDaCobertura.push(mes);
      continue;
    }
    const nomes = new Set(linhas.map((l) => l.nome).filter(Boolean));
    const centavos = linhas.reduce((s, l) => s + Math.round(l.valorTotal * 100), 0);
    const minutos = linhas.reduce((s, l) => s + l.minutos, 0);
    for (const n of nomes) nomesDoAno.add(n);
    centavosAno += centavos;
    minutosAno += minutos;
    linhasAno += linhas.length;
    serie.push({ mes, servidores: nomes.size, linhas: linhas.length, valorTotal: centavos / 100, horas: formatarHoras(minutos) });
  }
  return {
    valorTotal: centavosAno / 100,
    horas: formatarHoras(minutosAno),
    linhas: linhasAno,
    servidores: nomesDoAno.size,
    serie,
    foraDaCobertura,
  };
}

/**
 * O aviso do modo anual: meses fora da cobertura, meses que falharam (a série fica PARCIAL e diz
 * isso — somar um ano faltando um mês sem avisar é o erro que esta agregação existe para evitar) e o
 * ano que ainda não terminou (meses recentes crescem com lançamentos novos). `undefined` = nada a dizer.
 */
export function avisoDoAnoDeHorasExtras(ano: number, foraDaCobertura: number[], naoLidos: number[], anoCorrente: number): string | undefined {
  const partes: string[] = [];
  if (naoLidos.length) partes.push(`ATENÇÃO: a fonte falhou nos meses ${naoLidos.join(", ")} — os totais do ano estão INCOMPLETOS; repita a chamada.`);
  if (foraDaCobertura.length) partes.push(`Meses ${foraDaCobertura.join(", ")} de ${ano} ainda não publicados pela fonte (fora da cobertura).`);
  if (ano >= anoCorrente) partes.push(`${ano} ainda não terminou: os meses recentes podem crescer com lançamentos novos.`);
  return partes.length ? partes.join(" ") : undefined;
}

/**
 * O filtro `cargo` de `senado_servidores`. Até a 3.31.0 olhava só `cargo.nome`, que no cadastro é a
 * ESPECIALIDADE ("ANALISTA DE PROCESSO LEGISLATIVO", "POLICIAL LEGISLATIVO FEDERAL"); a carreira —
 * técnico legislativo, analista legislativo, consultor legislativo — está em `categoria`. "Quantos
 * técnicos legislativos há?" dava 0 em silêncio (bateria dourada C02; varredura de lacunas de
 * 30/11/2026, padrão (c)); são 707 ativos. Agora casa cargo, categoria ou especialidade.
 */
export function cargoCasa(s: { cargo?: unknown; categoria?: unknown; especialidade?: unknown }, filtro: string): boolean {
  return (
    matchesFiltroCampo(s.cargo, filtro) ||
    matchesFiltroCampo(s.categoria, filtro) ||
    (typeof s.especialidade === "string" && matchesFiltro(s.especialidade, filtro))
  );
}

/** Com o filtro `cargo` zerando, diz o que existe — lista vazia sem explicação lê como "não há nenhum". */
export function avisoCargoSemResultado(filtro: string, lista: ReadonlyArray<{ categoria?: any }>): string {
  const cont = new Map<string, number>();
  for (const s of lista) {
    const nome = s.categoria?.nome;
    if (typeof nome === "string" && nome) cont.set(nome, (cont.get(nome) ?? 0) + 1);
  }
  const categorias = [...cont.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([n, q]) => `${n} (${q})`);
  return (
    `Nenhum servidor com cargo, categoria ou especialidade contendo "${filtro}" nesta lista. ` +
    `Isso NÃO significa que a carreira não exista: confira a grafia ou use uma destas categorias: ${categorias.join(", ")}.`
  );
}

/** Uma chave identifica o registro no mês de pagamento. Não estabelece identidade entre meses. */
export function estatisticasHorasExtras(
  filtrado: Array<Omit<ReturnType<typeof parseHoraExtra>, "horasExtras"> & { chaveInterna?: string | null }>,
  opts: { agruparPor?: "nome" | "competencia"; topN: number; anual?: boolean },
) {
  if (opts.agruparPor === "nome") {
    const anual = opts.anual === true;
    const registros = filtrado.map(h => ({
      chave: anual ? h.nome || null : h.chaveInterna ?? null,
      rotulo: h.nome || "(sem nome)",
      valor: h.valorTotal,
    }));
    const { avisos, ...ranking } = rankingRegistros(registros);
    const pagamentosSemChave = registros.filter(r => r.chave == null).length;
    avisos.push(anual
      ? "O ano reúne pagamentos pela grafia do nome. Pode reunir homônimos ou separar grafias da mesma pessoa."
      : "A soma reúne competências de uma mesma chave no mês de pagamento. A contagem de registros não comprova quantas pessoas há nem a continuidade entre competências.");
    if (pagamentosSemChave) avisos.push(`Pagamentos sem chave mantidos separadamente: ${pagamentosSemChave}.`);
    return {
      agrupadoPorRotulo: anual ? "nome publicado no ano" : "registro no mês de pagamento",
      pagamentosSemChave, ...ranking, aviso: avisos.join(" "),
    };
  }
  if (opts.agruparPor === "competencia") {
    const { avisos, ...ranking } = rankingRegistros(filtrado.map(h => ({
      chave: h.competencia || "(sem competência)",
      rotulo: h.competencia || "(sem competência)",
      valor: h.valorTotal,
    })));
    return {
      agrupadoPorRotulo: "mês de competência", ...ranking,
      ...(avisos.length ? { aviso: avisos.join(" ") } : {}),
    };
  }

  const ordenado = [...filtrado].sort((a, b) =>
    String(a.nome).localeCompare(String(b.nome)) ||
    String(a.competencia).localeCompare(String(b.competencia)) ||
    String(a.pagamento).localeCompare(String(b.pagamento)));
  const e = computarEstatisticas(ordenado, (h: any) => h.valorTotal, {
    topN: opts.topN,
    identificar: (h: any) => ({
      nome: h.nome ?? null,
      competencia: h.competencia ?? null,
      pagamento: h.pagamento ?? null,
    }),
  }) as Estatisticas;
  return {
    distribuicao: arredondarEstatisticas(e),
    top: arredondarEntradas(e.top),
    bottom: arredondarEntradas(e.bottom),
  };
}

/**
 * Particiona a lista de servidores contra a subárvore de uma unidade da estrutura organizacional.
 * `sob` = servidores cuja lotação casa com algum órgão da subárvore — pelo casamento EXATO
 * (sigla decide primeiro; nome homônimo em cúpulas diferentes só decide se todos os nós caem
 * do mesmo lado — ver `classificarLotacaoExata`) ou, em fallback, pelo APROXIMADO (sigla→extenso e prefixo
 * por token, p/ nomes truncados/abreviados do cadastro) quando ele é inequívoco (todos os
 * candidatos dentro da subárvore) ou pelo SUFIXO-ANCESTRAL (lotações de nome genérico
 * qualificadas com a sigla do órgão-pai, ex.: "Assessoria Técnica da DIREG" — as siglas que a
 * árvore não tem vêm de aliases derivados do próprio cadastro). `afastadosOuEmTransito` =
 * lotados nos registros do cadastro que não são órgãos do organograma ("Servidores Afastados
 * - SF" = fora do exercício no Senado; "Servidores em Trânsito - SF" = unidade de passagem).
 * `naoClassificados` = servidores cuja lotação NÃO casou com
 * nó algum (ou casou ambíguo — candidatos dentro E fora) E não é estrutura parlamentar
 * (gabinete/liderança/escritório) — podem ou não pertencer à unidade, então o total "sob" é um
 * piso. As lotações reconhecidas fora da subárvore e as parlamentares ficam fora sem virar ruído.
 */
export function particionarPorUnidade(
  lista: ReturnType<typeof parseServidor>[],
  indice: ReturnType<typeof indiceEstrutura>,
  codUnidade: number,
) {
  const codsSubarvore = new Set(subarvore(indice, codUnidade).map((o) => o.cod));
  // Siglas que a árvore não publica (Diretorias-Executivas, nós sintéticos) vêm do próprio cadastro.
  const aliases = aliasesDeSiglasDoCadastro(
    indice,
    lista.map((s) => s.lotacao as { sigla?: string | null; nome?: string | null } | null),
  );
  // Os casamentos aproximados varrem a árvore → memoiza por lotação (poucas distintas p/ ~7k servidores).
  const cacheAproximado = new Map<string, CasamentoAproximado | null>();
  const aproximado = (lot: { sigla?: string | null; nome?: string | null } | null) => {
    const chave = lot?.nome ?? "";
    let c = cacheAproximado.get(chave);
    if (c === undefined) {
      c = casarLotacaoAproximado(indice, lot) ?? casarLotacaoPorSufixoAncestral(indice, lot, aliases);
      cacheAproximado.set(chave, c);
    }
    return c;
  };
  const sob: typeof lista = [];
  const porUnidade = new Map<string, number>();
  let afastadosOuEmTransito = 0;
  for (const s of lista) {
    const lot = s.lotacao as { sigla?: string | null; nome?: string | null } | null;
    const exato = classificarLotacaoExata(indice, lot, codsSubarvore, aliases);
    if (exato === "dentro") { sob.push(s); continue; }
    if (exato === "fora") continue;
    if (exato === "desconhecido") {
      const casamento = aproximado(lot);
      if (casamento) {
        const dentro = casamento.orgaos.filter((o) => codsSubarvore.has(o.cod)).length;
        if (dentro === casamento.orgaos.length) { sob.push(s); continue; } // aproximado inequívoco, dentro
        if (dentro === 0) continue; // aproximado inequívoco, fora
        // ambíguo (candidatos dentro E fora): cai no não-classificado — não chutar.
      }
    }
    // exato "ambiguo" (homônimos dentro E fora) também desce até aqui — não chutar.
    if (ehPseudoUnidadeSituacional(lot?.nome)) { afastadosOuEmTransito++; continue; }
    if (ehLotacaoParlamentar(lot?.nome)) continue;
    const nm = (lot?.nome || "(sem lotação)").trim();
    porUnidade.set(nm, (porUnidade.get(nm) || 0) + 1);
  }
  const naoClassificadosTotal = [...porUnidade.values()].reduce((a, b) => a + b, 0);
  const amostraUnidades = [...porUnidade.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([nome, quantidade]) => ({ nome, quantidade }));
  return {
    sob,
    naoClassificados: { total: naoClassificadosTotal, amostraUnidades },
    afastadosOuEmTransito,
  };
}

/**
 * Proveniência de `senado_servidores` com `subordinadasA`: a classificação cruza a folha
 * (fonte administrativa, buscada/cacheada nesta chamada — `prov`) com o organograma (fonte
 * institucional, snapshot extraído do portal em `ESTRUTURA_VINTAGE` e embutido no bundle).
 *
 * O `retrieved_at` do snapshot é o instante REAL da extração no portal (o crawler o grava
 * em `extraidoEm`), não uma data de build — então fica: zerá-lo para `null` diria "não sei
 * quando foi extraído", o que é falso, e trocá-lo pelo instante da folha diria que o
 * organograma foi lido agora, o que também é. Com ele, o topo passa a ser o mais antigo
 * das duas (derivado pelo adaptador, contrato §3), e a folha entra como sub-fonte própria
 * para que o seu instante não suma do bloco. Antes da 3.17.0 o topo era o da folha, mais
 * novo que o snapshot — com a regra da v1.2 (que a 1.3 mantém), a lib lançaria e a tool cairia.
 *
 * `folhaDoCache` é o `fromCache` da leitura da folha; o snapshot embutido não é cache nem
 * busca, então a sub-fonte dele não diz (`served_from_cache: null`).
 */
export function provenanceServidoresSubordinadas(
  prov: Provenance,
  situacao: string,
  folhaDoCache?: boolean,
): Provenance {
  return derivado(withFieldSources(prov, [
    {
      fields: ["servidores", "total", "count", "naoClassificados", "afastadosOuEmTransito"],
      source_url: prov.source_url,
      dataset_id: `servidores; situacao=${situacao}`,
      retrieved_at: prov.retrieved_at,
      served_from_cache: folhaDoCache,
    },
    {
      fields: ["subordinadasA", "total", "naoClassificados"],
      source_url: provenanceEstrutura().source_url,
      dataset_id: "estrutura-organizacional",
      reference_period: ESTRUTURA_VINTAGE.slice(0, 10),
      retrieved_at: ESTRUTURA_VINTAGE,
    },
  ]), NOTA_DERIVACAO_SUBORDINADAS);
}

/**
 * `senado_horas_extras` sem `mes`: lê os 12 meses do ano (no máximo 4 idas por vez; a recusa do nosso
 * próprio limitador espera a vez — ver `lerFatias`) e devolve a série mensal ou, com `estatisticas`,
 * a distribuição do ano. Cada mês fica no cache já ENXUTO (sem o dia a dia). Um mês com 404 está fora
 * da cobertura (ano corrente, meses futuros) e sai nomeado; um mês que FALHOU deixa a resposta parcial
 * com aviso; todos falhando, a falha sobe.
 */
async function horasExtrasDoAno(
  params: { ano: number; nome?: string; estatisticas?: boolean; agruparPor?: "nome" | "competencia"; topN?: number },
  admBaseUrl: string,
) {
  const meses = Array.from({ length: 12 }, (_, i) => i + 1);
  const { lidas, falhas } = await lerFatias(meses, async (mes) => {
    try {
      const { value, fetchedAt } = await cachedFetchWithMeta(
        "senado_horas_extras_enxuto",
        { admBaseUrl, ano: params.ano, mes, formato: 2 },
        CACHE_STATIC,
        async () => {
          const { linhas, fundidas } = fundirLinhasRepartidas(ensureArray(await admFetch(`/servidores/horas-extras/${params.ano}/${mes}`, {}, admBaseUrl)));
          return { linhas: linhas.map(enxugarHoraExtra), fundidas };
        },
      );
      return { mes, linhas: value.linhas as LinhaEnxutaDeHoraExtra[] | null, fundidas: value.fundidas, fetchedAt: fetchedAt as string | null };
    } catch (e) {
      if (e instanceof RecursoAusenteError) return { mes, linhas: null, fundidas: 0, fetchedAt: null };
      throw e;
    }
  });
  if (lidas.length === 0) throw falhas[0].erro;
  const porMes = lidas.map((l) => l.valor);
  const fundidas = porMes.reduce((s, m) => s + m.fundidas, 0);
  const naoLidos = falhas.map((f) => f.fatia).sort((a, b) => a - b);
  const filtrar = (linhas: LinhaEnxutaDeHoraExtra[] | null) =>
    linhas && params.nome ? linhas.filter((h) => matchesFiltro(h.nome, params.nome!)) : linhas;
  const resumo = serieAnualHorasExtras(porMes.map((m) => ({ mes: m.mes, linhas: filtrar(m.linhas) })));
  const aviso = avisoDoAnoDeHorasExtras(params.ano, resumo.foraDaCobertura, naoLidos, Number(hojeEmBrasilia().slice(0, 4)));
  const prov = provenanceFor("SENADO_ADM", admBaseUrl, `/api/v1/servidores/horas-extras/${params.ano}/{1..12}`, {
    dataset_id: `horas-extras; ${params.ano}/01-12`,
    reference_period: String(params.ano),
    retrieved_at: maisAntigo(porMes.flatMap((m) => (m.fetchedAt ? [m.fetchedAt] : []))),
  });
  if (params.estatisticas) {
    const todas = porMes.flatMap((m) => filtrar(m.linhas) ?? []);
    const { aviso: avisoDosGrupos, ...est } = estatisticasHorasExtras(todas, { anual: true, agruparPor: params.agruparPor, topN: params.topN ?? 10 }) as Record<string, unknown> & { aviso?: string };
    const avisos = [aviso, avisoDosGrupos].filter(Boolean).join(" ");
    return resultWithProvenance({
      ano: params.ano,
      modo: "estatisticas",
      total: todas.length,
      valorTotal: resumo.valorTotal,
      ...(fundidas ? { linhasRepartidasFundidas: fundidas } : {}),
      ...(avisos ? { aviso: avisos } : {}),
      ...est,
    }, derivadoDeEstatisticas(prov));
  }
  const { foraDaCobertura: _fora, ...semFora } = resumo;
  return resultWithProvenance({
    ano: params.ano,
    modo: "serie",
    unidadeServidores: "nomes distintos publicados, sujeitos a homônimos e variações de grafia",
    ...(params.nome ? { nome: params.nome } : {}),
    ...semFora,
    ...(fundidas ? { linhasRepartidasFundidas: fundidas } : {}),
    ...(aviso ? { aviso } : {}),
  }, derivado(prov, NOTA_DERIVACAO_SOMAS));
}

export function registerServidoresTools(server: SenadoToolHost, admBaseUrl: string) {
  // P1. senado_servidores
  server.tool(
    "senado_servidores",
    "Lista servidores do Senado por `situacao` (ativos, efetivos, comissionados ou inativos), com filtros opcionais por `nome`, `lotacao` e `cargo`. Retorna `{ situacao, total, count, pagina, aviso?, servidores[] }`, cada item com `nome`, `vinculo`, `situacao`, `cargo`, `funcao`, `lotacao`, `anoAdmissao` etc. Pagina por `limite` (padrão 50, máx. 100) e `pagina`, com `aviso` quando há mais — ou refine os filtros. Também conta e lista TODOS os servidores de TODA a estrutura subordinada a uma diretoria/secretaria (não só a lotação direta), cruzando a lotação de cada servidor com o organograma até o nível de serviço: informe a unidade (sigla ou nome, ex.: 'DGER') em `subordinadasA` — use isso para 'quantas pessoas estão sob a Diretoria-Geral', pois filtrar `lotacao` pela sigla-mãe retorna 0 (os servidores ficam em serviços/núcleos subordinados). Nesse modo o retorno traz a unidade resolvida, o total (um piso), os servidores, as unidades não reconhecidas no organograma (`naoClassificados`, com nota explicativa) e os afastados/em trânsito (`afastadosOuEmTransito`); ao responder, verbalize esses conceitos em português corrente — não cite nomes de parâmetros ou campos. Para o organograma em si use `senado_estrutura_organizacional`." +
      (server.toolProfile === "openai-app" ? " Remuneração exige o perfil completo."
        : " Para remuneração use `senado_remuneracoes_servidores`."),
    {
      situacao: z.enum(["ativos", "efetivos", "comissionados", "inativos"]).optional().default("ativos").describe("Qual lista consultar (padrão: ativos)"),
      nome: z.string().optional().describe("Nome do servidor (busca parcial)"),
      lotacao: z.string().optional().describe("Lotação/setor imediato (busca parcial, ex: SEGRAF). Para toda a estrutura subordinada a uma diretoria/secretaria, use `subordinadasA`."),
      subordinadasA: z.string().optional().describe("Sigla ou nome de uma unidade (ex.: 'DGER', 'Diretoria-Geral'): conta/lista servidores de TODA a estrutura subordinada a ela (organograma até o nível de serviço), não só a lotação direta."),
      cargo: z.string().optional().describe("Cargo, carreira ou especialidade (busca parcial, sem acento): casa `cargo` (a especialidade, ex.: \"analista de processo legislativo\"), `categoria` (a carreira, ex.: \"tecnico legislativo\", \"consultor legislativo\") ou `especialidade`"),
      limite: z.number().int().min(1).max(100).optional().default(50).describe("Máximo de servidores por página (padrão 50, máx. 100)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const situacao = params.situacao ?? "ativos";
        const { value: response, fetchedAt, fromCache } = await cachedFetchWithMeta(
          "senado_servidores",
          { situacao },
          CACHE_SEMI_STATIC,
          () => admFetchLarge(`/servidores/servidores/${situacao}`, {}, admBaseUrl),
        );
        let lista = ensureArray(response).map(parseServidor);
        if (params.nome) lista = lista.filter((s) => matchesFiltro(s.nome, params.nome!));
        // lotacao is {sigla,nome} and cargo is {nome} — match against the subfields.
        if (params.lotacao) lista = lista.filter((s) => matchesFiltroCampo(s.lotacao, params.lotacao!));
        const antesDoCargo = lista;
        if (params.cargo) lista = lista.filter((s) => cargoCasa(s, params.cargo!));
        const avisoCargo = params.cargo && lista.length === 0 && antesDoCargo.length > 0
          ? avisoCargoSemResultado(params.cargo, antesDoCargo)
          : undefined;
        const limite = params.limite ?? 50;
        const numPagina = params.pagina ?? 1;
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, `/api/v1/servidores/servidores/${situacao}`, {
          dataset_id: `servidores; situacao=${situacao}`, retrieved_at: fetchedAt,
        });

        // Filtro hierárquico: cruza a lotação de cada servidor com a subárvore da unidade pedida.
        if (params.subordinadasA) {
          const indice = indiceEstrutura();
          const alvo = resolverOrgao(indice, params.subordinadasA);
          if (!alvo) {
            const sugestoes = sugerirOrgaos(indice, params.subordinadasA);
            const dica = sugestoes.length
              ? ` Você quis dizer: ${sugestoes.map((s) => (s.sigla ? `${s.sigla} (${s.nome})` : s.nome)).join("; ")}?`
              : "";
            return toolError(`Unidade '${params.subordinadasA}' não encontrada na estrutura organizacional.${dica}`, "nao_encontrado");
          }
          const { sob, naoClassificados, afastadosOuEmTransito } = particionarPorUnidade(lista, indice, alvo.cod);
          const provComEstrutura = provenanceServidoresSubordinadas(prov, situacao, fromCache);
          return resultWithProvenance({
            situacao,
            subordinadasA: { sigla: alvo.sigla, nome: alvo.nome },
            ...paginaSemItens(paginar(sob, limite, numPagina, `servidores sob ${alvo.sigla ?? alvo.nome}`, "ou refine com nome/cargo")),
            ...(avisoCargo ? { avisoCargo } : {}),
            servidores: sob.slice((numPagina - 1) * limite, numPagina * limite),
            naoClassificados: {
              total: naoClassificados.total,
              nota: `Servidores em unidades administrativas cujo nome não foi reconhecido no organograma publicado (estrutura de ${ESTRUTURA_VINTAGE.slice(0, 10)}); podem ou não pertencer a esta unidade e NÃO entram na contagem 'total', que é portanto um piso.`,
              amostraUnidades: naoClassificados.amostraUnidades,
            },
            ...(afastadosOuEmTransito > 0
              ? {
                  afastadosOuEmTransito: {
                    total: afastadosOuEmTransito,
                    nota: "Servidores lotados em 'Servidores Afastados - SF' (fora do exercício no Senado: cedidos a outros órgãos, licenciados etc.) ou em 'Servidores em Trânsito - SF' (unidade de passagem: momentaneamente sem exercício em unidade, aguardando lotação); essas lotações de registro não constam do organograma, então não entram na contagem 'total' nem em 'naoClassificados'.",
                  },
                }
              : {}),
          }, provComEstrutura);
        }

        return resultWithProvenance({
          situacao,
          ...paginaSemItens(paginar(lista, limite, numPagina, "servidores", "ou refine os filtros")),
          ...(avisoCargo ? { aviso: avisoCargo } : {}),
          servidores: lista.slice((numPagina - 1) * limite, numPagina * limite),
        }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao listar servidores");
      }
    },
  );

  // P2. senado_remuneracoes_servidores
  server.tool(
    "senado_remuneracoes_servidores",
    "Remunerações dos servidores do Senado em `ano`/`mes` de referência (a partir de 2013). Prefira os cálculos do servidor à leitura de todas as páginas. Para perguntas de **maior/menor/média/mediana/ranking** ('quem ganhou mais em junho/2026', 'remuneração média') use `estatisticas=true`: computa min/máx/média/mediana/desvio/percentis sobre a folha INTEIRA e devolve `top`/`bottom` (padrão 10) identificados por `nome` (com `idInternoFolha` só para desambiguar homônimos, não para citar) — o modo `resumo`/`detalhe` só vê uma fatia e não acha o extremo real. Cada percentil vem com um `rotulo` legível e a coluna analisada tem rótulo legível em `campoAnalisado`. `campo` escolhe a verba analisada (padrão: remuneração bruta); `consolidarPorServidor` (padrão true) soma as linhas Normal+Suplementar da mesma pessoa antes das estatísticas; `agruparPor='tipoFolha'` devolve estatísticas por grupo (implica não-consolidado). Sem `estatisticas`: `modo=resumo` (padrão) retorna `{ ano, mes, totalRegistros, resumo[] }` agregado por `tipoFolha`; `modo=detalhe` retorna `{ total, count, pagina, aviso?, remuneracoes[] }` com a composição individual, paginada por `limite` (padrão 50, máx. 180) e `pagina`. Filtros `nome`/`tipoFolha` aplicam antes de tudo. Para o cadastro de servidores use `senado_servidores`.",
    {
      ano: z.number().int().min(2013).max(2100).describe("Ano de referência"),
      mes: z.number().int().min(1).max(12).describe("Mês de referência"),
      modo: z.enum(["resumo", "detalhe"]).optional().default("resumo").describe("resumo = totais por tipo de folha (padrão); detalhe = composição individual. Ignorado quando estatisticas=true"),
      estatisticas: z.boolean().optional().default(false).describe("Computa estatísticas (min/máx/média/mediana/percentis) + ranking top/bottom sobre a folha inteira. Use para 'quem ganhou mais/menos', 'média', 'ranking'"),
      campo: z.enum(CAMPOS_ESTATISTICA).optional().default("bruto").describe("Verba analisada quando estatisticas=true (padrão: remuneração bruta — calculada por este servidor como soma das 7 verbas: básica, vantagens pessoais, função comissionada, gratificação natalina, horas extras, outras eventuais e abono de permanência). O resultado traz o rótulo legível em campoAnalisado."),
      consolidarPorServidor: z.boolean().optional().default(true).describe("Soma as linhas (Normal+Suplementar) do mesmo servidor antes das estatísticas (padrão: true). Ignorado — forçado a false — quando agruparPor está definido"),
      agruparPor: z.enum(["tipoFolha"]).optional().describe("Quando estatisticas=true, devolve estatísticas por grupo (só `tipoFolha`); implica dados por linha (não consolidados)"),
      topN: z.number().int().min(1).max(100).optional().default(10).describe("Tamanho das listas top/bottom quando estatisticas=true (padrão: 10, máx: 100)"),
      nome: z.string().optional().describe("Nome do servidor (busca parcial)"),
      tipoFolha: z.string().optional().describe("Filtrar por tipo de folha (busca parcial)"),
      limite: z.number().int().min(1).max(180).optional().default(50).describe("Máximo de linhas por página no modo detalhe (padrão 50, máx. 180)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página no modo detalhe (padrão 1)"),
    },
    async (params) => {
      try {
        const { value: bruto, fetchedAt } = await cachedFetchWithMeta(
          "senado_remuneracoes_servidores",
          { ano: params.ano, mes: params.mes },
          CACHE_STATIC,
          () => admFetchLarge(`/servidores/remuneracoes/${params.ano}/${params.mes}`, {}, admBaseUrl),
        );
        let itens = ensureArray(bruto);
        if (params.nome) itens = itens.filter((r: any) => matchesFiltro(r.nome, params.nome!));
        if (params.tipoFolha) itens = itens.filter((r: any) => matchesFiltro(r.tipo_folha || "", params.tipoFolha!));

        const prov = provenanceFor("SENADO_ADM", admBaseUrl, `/api/v1/servidores/remuneracoes/${params.ano}/${params.mes}`, {
          dataset_id: `remuneracoes; ${params.ano}/${params.mes}`,
          reference_period: `${params.ano}-${String(params.mes).padStart(2, "0")}`,
          retrieved_at: fetchedAt,
        });

        if (params.estatisticas) {
          return resultWithProvenance({
            ano: params.ano,
            mes: params.mes,
            ...estatisticasRemuneracoes(itens, {
              campo: params.campo ?? "bruto",
              consolidar: params.consolidarPorServidor ?? true,
              agruparPor: params.agruparPor,
              topN: params.topN ?? 10,
            }),
          }, derivadoDeEstatisticas(prov));
        }

        if ((params.modo ?? "resumo") === "detalhe") {
          const { itens: daPagina, ...pagina } = paginar(itens, params.limite ?? 50, params.pagina ?? 1, "registros", "filtre por nome ou use modo=resumo");
          return resultWithProvenance({
            ano: params.ano,
            mes: params.mes,
            ...pagina,
            remuneracoes: daPagina.map(resumoRemuneracao),
          }, provenanceDaRemuneracao(prov, "detalhe"));
        }

        const porFolha = new Map<string, { registros: number; totalBruto: number }>();
        for (const r of itens) {
          const k = (r as any).tipo_folha || "(sem tipo)";
          const g = porFolha.get(k) ?? { registros: 0, totalBruto: 0 };
          const linha = resumoRemuneracao(r);
          g.registros += 1;
          g.totalBruto += linha.bruto;
          porFolha.set(k, g);
        }
        const resumo = Array.from(porFolha.entries())
          .map(([tipoFolha, g]) => ({
            tipoFolha,
            registros: g.registros,
            totalBruto: Math.round(g.totalBruto * 100) / 100,
            mediaBruta: Math.round((g.totalBruto / g.registros) * 100) / 100,
          }))
          .sort((a, b) => b.totalBruto - a.totalBruto);
        return resultWithProvenance({ ano: params.ano, mes: params.mes, totalRegistros: itens.length, resumo }, provenanceDaRemuneracao(prov, "resumo"));
      } catch (e) {
        return errorFrom(e, "Erro ao consultar remunerações");
      }
    },
  );

  // P3. senado_horas_extras
  server.tool(
    "senado_horas_extras",
    "Horas extras pagas a servidores do Senado em `ano`/`mes` de referência (a partir de 2013). **Sem `mes`, responde o ANO inteiro numa chamada só**: `{ ano, modo: 'serie', valorTotal, horas, linhas, servidores, serie[], aviso? }`, uma linha por mês de pagamento com `servidores` (nomes distintos), `linhas`, `valorTotal` e `horas` (soma, HHhMM) — use para 'evolução mensal', 'série do ano', 'total pago no ano'; com `estatisticas=true` e sem `mes`, as estatísticas valem sobre o ano (ex.: `agruparPor='nome'` soma por grafia e pode reunir homônimos); `nome` é uma busca parcial. O mês é o de PAGAMENTO (a chave da fonte); o mês da prestação é a `competencia`. A fonte às vezes reparte UMA linha de pagamento em várias, repetindo o valor em cada uma: o servidor as funde antes de contar e somar e diz quantas em `linhasRepartidasFundidas`. Para perguntas de **maior/menor/média/mediana/distribuição/ranking** ('quem recebeu mais horas extras', 'valor mediano de hora extra', 'distribuição dos pagamentos') use `estatisticas=true`: computa min/máx/média/mediana/desvio/percentis sobre TODAS as linhas filtradas (`valorTotal`) e devolve `top`/`bottom` (padrão 10) com identificadores. Sem `agruparPor` → `distribuicao` das linhas individuais + `top`/`bottom`; com `agruparPor` (`nome`/`competencia`) → `grupos[]` ranqueados por soma decrescente (por `nome` separa as chaves do mês de pagamento, mesmo com nomes iguais. Grupos não contam pessoas), cada um com sua mini-distribuição. Sem `estatisticas`: retorna `{ ano, mes, total, count, pagina, aviso?, valorTotal, horasExtras[] }`, onde `valorTotal` soma o gasto do mês (todas as linhas, não só a página) e cada item traz `nome`, `valorTotal`, `competencia`, `pagamento` e o resumo do mês — `dias`, `horas` (soma, HHhMM) e `setores`; com o filtro `nome` (busca parcial) cada item traz, em vez do resumo, o dia a dia em `horasExtras` (dia, quantidade, setor). Total conta pagamentos. Siga proximaPagina com os mesmos filtros e limite. Reúna o detalhe por primeiroRegistro e trecho.inicio. Pagine com `limite` (padrão 100, máx. 250) e `pagina` (ignorados quando estatisticas=true). Para a remuneração completa do servidor use `senado_remuneracoes_servidores`.",
    {
      ano: z.number().int().min(2013).max(2100).describe("Ano de referência"),
      mes: z.number().int().min(1).max(12).optional().describe("Mês de referência (de pagamento). Omitido = o ano inteiro: série mensal, ou estatísticas sobre o ano com `estatisticas=true`"),
      estatisticas: z.boolean().optional().default(false).describe("Computa estatísticas (min/máx/média/mediana/percentis) + ranking top/bottom sobre todas as linhas filtradas. Use para 'quem recebeu mais/menos', 'média', 'mediana', 'ranking'"),
      agruparPor: z.enum(["nome", "competencia"]).optional().describe("Em estatísticas, ordena por soma. nome separa registros no mês de pagamento e reúne grafias iguais no ano, inclusive homônimos. competencia agrupa por mês de prestação."),
      topN: z.number().int().min(1).max(100).optional().default(10).describe("Tamanho das listas top/bottom quando estatisticas=true sem agruparPor (padrão: 10, máx: 100)"),
      nome: z.string().optional().describe("Nome do servidor (busca parcial)"),
      limite: z.number().int().min(1).max(250).optional().default(100).describe("Máximo de pagamentos por página (padrão: 100, máx. 250; ignorado quando estatisticas=true)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1; ignorado quando estatisticas=true)"),
    },
    async (params) => {
      try {
        if (params.mes === undefined) return await horasExtrasDoAno(params, admBaseUrl);
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_horas_extras",
          { admBaseUrl, ano: params.ano, mes: params.mes },
          CACHE_STATIC,
          () => admFetch(`/servidores/horas-extras/${params.ano}/${params.mes}`, {}, admBaseUrl),
        );
        const { linhas: brutas, fundidas } = fundirLinhasRepartidas(ensureArray(response));
        let itens = brutas.map(h => ({ ...parseHoraExtra(h), chaveInterna: codigoPositivo(h.sequencial) }));
        if (params.nome) itens = itens.filter((h) => matchesFiltro(h.nome, params.nome!));
        const valorTotal = itens.reduce((s, h) => s + Math.round(h.valorTotal * 100), 0) / 100;
        const limite = params.limite ?? 100;
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, `/api/v1/servidores/horas-extras/${params.ano}/${params.mes}`, {
          dataset_id: `horas-extras; ${params.ano}/${params.mes}`,
          reference_period: `${params.ano}-${String(params.mes).padStart(2, "0")}`,
          retrieved_at: fetchedAt,
        });
        if (params.estatisticas) {
          return resultWithProvenance({
            ano: params.ano,
            mes: params.mes,
            modo: "estatisticas",
            total: itens.length,
            valorTotal,
            ...(fundidas ? { linhasRepartidasFundidas: fundidas } : {}),
            ...estatisticasHorasExtras(itens, { agruparPor: params.agruparPor, topN: params.topN ?? 10 }),
          }, derivadoDeEstatisticas(prov));
        }
        const { itens: horasExtras, ...pagina } = paginarComProjecao(
          itens, ({ chaveInterna: _, ...item }) => {
            if (params.nome) return item;
            const { horasExtras, ...resumo } = item;
            return { ...resumo, ...resumirDiasDeHoraExtra(horasExtras) };
          }, limite, params.pagina ?? 1, "pagamentos", "horasExtras",
        );
        return resultWithProvenance({
          ano: params.ano,
          mes: params.mes,
          ...pagina,
          valorTotal,
          ...(fundidas ? { linhasRepartidasFundidas: fundidas } : {}),
          horasExtras,
        }, provenanceDasHorasExtras(prov));
      } catch (e) {
        return errorFrom(e, "Erro ao consultar horas extras");
      }
    },
  );

  // P4. senado_pessoal_tabelas (quantitativos agregados + listas nominais sob um só enum)
  server.tool(
    "senado_pessoal_tabelas",
    "Tabelas de pessoal do Senado conforme o parâmetro `tabela`. Quantitativos agregados: `pessoal` (força de trabalho por classe/escolaridade), `cargos-funcoes` (cargos em comissão e funções de confiança), `previsao-aposentadoria`, `senadores`. Listas nominais: `estagiarios` (ativos), `pensionistas`, `lotacoes` (setores), `cargos` (nomes de cargos). Retorna `{ tabela, total, count, pagina, aviso?, registros[] }` — registros agregados (nos quantitativos) ou nominais (nas listas), conforme a `tabela`, paginados por `limite` (padrão 100, máx. 120) e `pagina`; `count` 0 e lista vazia quando a tabela não tem registros. O `filtro` textual opcional casa contra qualquer campo do registro. Para o cadastro nominal de servidores efetivos/comissionados use `senado_servidores`.",
    {
      tabela: z.enum([
        "pessoal", "cargos-funcoes", "previsao-aposentadoria", "senadores",
        "estagiarios", "pensionistas", "lotacoes", "cargos",
      ]).describe("Qual tabela de pessoal consultar (quantitativo agregado ou lista nominal)"),
      filtro: z.string().optional().describe("Filtro textual (nome, curso, setor...)"),
      limite: z.number().int().min(1).max(120).optional().default(100).describe("Máximo de registros por página (padrão 100, máx. 120)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const QUANTITATIVOS: Record<string, string> = {
          "pessoal": "/servidores/quantitativos/pessoal",
          "cargos-funcoes": "/servidores/quantitativos/cargos-funcoes",
          "previsao-aposentadoria": "/servidores/previsao-aposentadoria",
          "senadores": "/senadores/quantitativos/senadores",
        };
        // Nominal lists that do not live under /servidores/. The Senate moved estagiarios
        // to /colaboradores/ between 2026-10-27 and 2026-11-02 (the old path is now 404).
        const LISTAS_FORA_DE_SERVIDORES: Record<string, string> = {
          "estagiarios": "/colaboradores/estagiarios",
        };
        const isQuantitativo = params.tabela in QUANTITATIVOS;
        const path = isQuantitativo
          ? QUANTITATIVOS[params.tabela]
          : (LISTAS_FORA_DE_SERVIDORES[params.tabela] ?? `/servidores/${params.tabela}`);
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_pessoal_tabelas",
          { tabela: params.tabela },
          isQuantitativo ? CACHE_STATIC : CACHE_SEMI_STATIC,
          () => admFetch(path, {}, admBaseUrl),
        );
        // Some adm endpoints (estagiarios) wrap the payload in {statusCode,msg,data};
        // others serve a flat array. unwrapAdmEnvelope handles both.
        let registros = ensureArray(unwrapAdmEnvelope(response));
        if (params.filtro) {
          const f = params.filtro;
          registros = registros.filter((item: any) => matchesFiltro(JSON.stringify(item), f));
        }
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, `/api/v1${path}`, {
          dataset_id: `tabela=${params.tabela}`, retrieved_at: fetchedAt,
        });
        const { itens: daPagina, ...pagina } = paginar(registros, params.limite ?? 100, params.pagina ?? 1, "registros", "ou use `filtro`");
        return resultWithProvenance({ tabela: params.tabela, ...pagina, registros: daPagina }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao consultar tabela de pessoal");
      }
    },
  );
}
