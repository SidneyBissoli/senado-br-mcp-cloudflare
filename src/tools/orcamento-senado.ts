/**
 * Group S — Orçamento do Senado / Budget Execution (1 tool)
 * senado_execucao_orcamentaria
 *
 * Consumes the Arquimedes/Financeiro JSON feeds (updated daily):
 *  - DespesaSenadoDadosAbertos.json — dotação e despesas desde 2013
 *  - ReceitasSenadoDadosAbertos.json — receitas próprias conforme a cobertura do arquivo
 *
 * Despesa amounts arrive as Brazilian-format strings ("10800,00") and are
 * normalized to numbers; aggregation happens in-Worker.
 */

import { RootNotFoundError } from "../utils/upstream-parse.js";
import { paginar } from "../utils/paginar.js";
import type { SenadoToolHost } from "../tool-host.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { toolError, errorFrom, ensureArray, safeInt, parseBRL } from "../utils/validation.js";
import { NOTA_DERIVACAO_SOMAS, derivadoDeEstatisticas, derivadoSe, provenanceFor, resultWithProvenance, type Provenance } from "../utils/provenance.js";
import {
  computarEstatisticas,
  arredondarEstatisticas,
  arredondarEntradas,
  type Estatisticas,
  type EstatisticasPorGrupo,
} from "../utils/estatisticas.js";
import { CACHE_STATIC } from "../types.js";

const FINANCEIRO_BASE = "https://www.senado.gov.br";
const PATH_DESPESAS = "/bi-arqs/Arquimedes/Financeiro/DespesaSenadoDadosAbertos.json";
const PATH_RECEITAS = "/bi-arqs/Arquimedes/Financeiro/ReceitasSenadoDadosAbertos.json";

/**
 * Parse a Brazilian decimal string ("1.234,56" or "1234,56") into a number.
 * Thin wrapper over the shared `parseBRL` (kept as a named export for existing tests
 * and call sites in this module).
 */
export function parseValorBR(v: unknown): number {
  return parseBRL(v);
}

/**
 * Data de POSIÇÃO do feed, do `Last-Modified` da resposta, em AAAA-MM-DD no
 * horário de Brasília. As despesas são ACUMULADAS no exercício até essa data
 * (uma linha por ação, sem mês: em 08/10/2026 o exercício 2026 trazia empenhado
 * abaixo da dotação), e o corpo não a traz — sem ela, "2026" no `data_vintage`
 * não dizia até quando. Cabeçalho ausente ou ilegível → null.
 */
export function posicaoDoFeed(lastModified: string | null | undefined): string | null {
  if (!lastModified) return null;
  const t = Date.parse(lastModified);
  if (!Number.isFinite(t)) return null;
  return new Date(t - 3 * 3600_000).toISOString().slice(0, 10);
}

/** `data_vintage` do feed: exercício pedido (se houver) e a data de posição. */
export function vintageDoFeed(ano: number | undefined, posicao: string | null): string | undefined {
  if (posicao === null) return ano ? String(ano) : undefined;
  return ano ? `${ano} (posição de ${posicao})` : `posição de ${posicao}`;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

// O arquivo inteiro alimenta todos os exercícios, modos e páginas. Validar antes
// de armazenar impede que uma mensagem HTTP 200 ou um registro truncado vire zero.
const valoresDespesa = [
  "valor_dotacao_inicial", "valor_dotacao_atualizada", "valor_total_empenhado",
  "valor_liquidado", "valor_pago",
];
function valorFinanceiro(v: unknown): boolean {
  if (typeof v === "number") return Number.isFinite(v);
  return typeof v === "string" && /^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(v.trim())
    && Number.isFinite(parseBRL(v, NaN));
}

function exercicio(d: Record<string, unknown>) {
  return d["exercício_financeiro_lan_ef"] ?? d.exercicio_financeiro_lan_ef;
}

function linhaValida(tipo: "despesas" | "receitas", item: unknown): boolean {
  if (!item || typeof item !== "object" || Array.isArray(item)) return false;
  const r = item as Record<string, unknown>;
  const ano = tipo === "despesas" ? exercicio(r) : r.ano;
  if ((typeof ano !== "number" && typeof ano !== "string") || !/^[1-9]\d{3}$/.test(String(ano))) return false;
  if (tipo === "despesas") return valoresDespesa.every(k => valorFinanceiro(r[k]));
  return (typeof r.mes === "number" || typeof r.mes === "string") && /^(0?[1-9]|1[0-2])$/.test(String(r.mes))
    && valorFinanceiro(r.receita_anual_prevista) && valorFinanceiro(r.receita_arrecadada);
}

function validarArquivo(corpo: unknown, tipo: "despesas" | "receitas") {
  const linhas = (corpo as Record<string, unknown> | null)?.[tipo];
  if (!Array.isArray(linhas) || !linhas.every(linha => linhaValida(tipo, linha))) {
    throw new RootNotFoundError("execução orçamentária",
      `A fonte oficial retornou uma estrutura inesperada no arquivo de ${tipo}. Não foi possível confirmar os valores.`);
  }
}

/** Normalize a despesa item (decimal-comma strings → numbers). */
export function parseDespesa(d: any) {
  return {
    exercicio: safeInt(exercicio(d)) || null,
    acao: d.acao_codigo ? `${d.acao_codigo} - ${d.acao_nome || ""}`.trim() : null,
    planoOrcamentario: d.plano_orcamentario_nome || null,
    grupoDespesa: d.grupo_despesa_nome || null,
    modalidade: d.modalidade_aplicacao_nome || null,
    fonte: d.fonte_nome || null,
    resultadoLei: d.resultado_lei_nome || null,
    dotacaoInicial: parseValorBR(d.valor_dotacao_inicial),
    dotacaoAtualizada: parseValorBR(d.valor_dotacao_atualizada),
    empenhado: parseValorBR(d.valor_total_empenhado),
    liquidado: parseValorBR(d.valor_liquidado),
    pago: parseValorBR(d.valor_pago),
  };
}

/** Normalize a receita item. */
export function parseReceita(r: any) {
  return {
    ano: safeInt(r.ano),
    mes: safeInt(r.mes),
    categoria: r.categoria_economica_cod_desc || null,
    origem: r.origem_cod_desc || null,
    especie: r.especie_cod_desc || null,
    natureza: r.natureza_receita_cod_desc || null,
    prevista: typeof r.receita_anual_prevista === "number" ? r.receita_anual_prevista : parseValorBR(r.receita_anual_prevista),
    arrecadada: typeof r.receita_arrecadada === "number" ? r.receita_arrecadada : parseValorBR(r.receita_arrecadada),
  };
}

/** Aggregate normalized despesas by a key, summing the five value columns. */
/** Todo modo fora de `detalhe` soma por grupo (por-ano, o padrão, também): é cálculo do servidor. */
export const provenanceDaExecucao = (prov: Provenance, modo: string): Provenance =>
  derivadoSe(prov, modo !== "detalhe", NOTA_DERIVACAO_SOMAS);

export function agregarDespesas(itens: ReturnType<typeof parseDespesa>[], chave: (d: any) => string) {
  const grupos = new Map<string, any>();
  for (const d of itens) {
    const k = chave(d) || "(não informado)";
    const g = grupos.get(k) ?? { chave: k, dotacaoInicial: 0, dotacaoAtualizada: 0, empenhado: 0, liquidado: 0, pago: 0 };
    g.dotacaoInicial += d.dotacaoInicial;
    g.dotacaoAtualizada += d.dotacaoAtualizada;
    g.empenhado += d.empenhado;
    g.liquidado += d.liquidado;
    g.pago += d.pago;
    grupos.set(k, g);
  }
  return Array.from(grupos.values())
    .map((g) => ({ ...g, dotacaoInicial: round2(g.dotacaoInicial), dotacaoAtualizada: round2(g.dotacaoAtualizada), empenhado: round2(g.empenhado), liquidado: round2(g.liquidado), pago: round2(g.pago) }))
    .sort((a, b) => b.dotacaoAtualizada - a.dotacaoAtualizada);
}

// ── Modo estatísticas ──────────────────────────────────────────────────────
// Unlike CEAPS/payroll this tool carries TWO datasets (despesas vs receitas) and
// several value columns per dataset (no single canonical amount), so `campo` is a
// real parameter here. Everything else follows the CEAPS template.


/** Value-column accessors per tipo. The default column (paid / collected) rules the no-arg call. */
const ACESSOR_DESPESA: Record<string, (d: any) => number> = {
  pago: (d) => d.pago,
  liquidado: (d) => d.liquidado,
  empenhado: (d) => d.empenhado,
  dotacaoInicial: (d) => d.dotacaoInicial,
  dotacaoAtualizada: (d) => d.dotacaoAtualizada,
};
const ACESSOR_RECEITA: Record<string, (r: any) => number> = {
  arrecadada: (r) => r.arrecadada,
  prevista: (r) => r.prevista,
};

/** Group-key extractors per `agruparPor`, keyed by tipo (label == key). */
const CHAVE_DESPESA: Record<string, (d: any) => string> = {
  ano: (d) => String(d.exercicio ?? "?"),
  acao: (d) => d.acao || "(sem ação)",
  grupo: (d) => d.grupoDespesa || "(sem grupo)",
  fonte: (d) => d.fonte || "(sem fonte)",
  modalidade: (d) => d.modalidade || "(sem modalidade)",
  resultadoLei: (d) => d.resultadoLei || "(sem resultado)",
  plano: (d) => d.planoOrcamentario || "(sem plano)",
};
const CHAVE_RECEITA: Record<string, (r: any) => string> = {
  origem: (r) => r.origem || "(sem origem)",
  ano: (r) => String(r.ano ?? "?"),
  categoria: (r) => r.categoria || "(sem categoria)",
  especie: (r) => r.especie || "(sem espécie)",
  natureza: (r) => r.natureza || "(sem natureza)",
};

/** Human label for the analyzed value column — responses use plain words, never the raw field name. */
const CAMPO_ROTULO: Record<string, string> = {
  pago: "valor pago",
  liquidado: "valor liquidado",
  empenhado: "valor empenhado",
  dotacaoInicial: "dotação inicial",
  dotacaoAtualizada: "dotação atualizada",
  arrecadada: "valor arrecadado",
  prevista: "valor previsto",
};

/** Human label for the grouping dimension (`agruparPor`). */
const AGRUPAR_ROTULO: Record<string, string> = {
  ano: "ano",
  acao: "ação",
  grupo: "grupo de despesa",
  fonte: "fonte",
  modalidade: "modalidade",
  resultadoLei: "resultado primário",
  plano: "plano orçamentário",
  origem: "origem da receita",
  categoria: "categoria",
  especie: "espécie",
  natureza: "natureza",
};

/**
 * Build the `estatisticas=true` response for budget execution. `itens` are already
 * normalized (parseDespesa|parseReceita) and filtered by `ano`. Without `agruparPor`
 * it crunches the distribution over individual budget cells + top/bottom ranking; with
 * `agruparPor` it ranks the groups by summed `campo` desc (grupos[0] = biggest).
 * `campo`/`agruparPor` that don't apply to the `tipo` fall back to the default with an aviso.
 */
export function estatisticasExecucao(
  itens: any[],
  opts: { tipo: "despesas" | "receitas"; campo?: string; agruparPor?: string; topN: number },
) {
  const acessores = opts.tipo === "despesas" ? ACESSOR_DESPESA : ACESSOR_RECEITA;
  const campoDefault = opts.tipo === "despesas" ? "pago" : "arrecadada";
  const campoInvalido = opts.campo != null && !acessores[opts.campo];
  const campo = opts.campo && acessores[opts.campo] ? opts.campo : campoDefault;

  const chaves = opts.tipo === "despesas" ? CHAVE_DESPESA : CHAVE_RECEITA;
  const agrupar = opts.agruparPor && chaves[opts.agruparPor] ? chaves[opts.agruparPor] : undefined;
  const agruparInvalido = opts.agruparPor != null && !agrupar;

  // Avisos are user-facing: describe adjustments in plain words, never with raw field/param names.
  const avisos: string[] = [];
  if (campoInvalido) avisos.push(`A medida solicitada não está disponível para ${opts.tipo}; a estatística usa: ${CAMPO_ROTULO[campo] ?? campo}.`);
  if (agruparInvalido) avisos.push(`O agrupamento solicitado não se aplica a ${opts.tipo}; os resultados não foram agrupados.`);

  if (agrupar) {
    const resultado = computarEstatisticas(itens, acessores[campo], {
      agruparPor: agrupar,
      topN: 0, // groups already sorted by total desc = ranking; no per-group extremes
      maxGrupos: 50,
    }) as EstatisticasPorGrupo;
    const aviso = [resultado.aviso, ...avisos].filter(Boolean).join(" ");
    return {
      campoAnalisado: CAMPO_ROTULO[campo] ?? campo,
      agrupadoPorRotulo: opts.agruparPor ? (AGRUPAR_ROTULO[opts.agruparPor] ?? opts.agruparPor) : undefined,
      totalGrupos: resultado.totalGrupos,
      ...(aviso ? { aviso } : {}),
      grupos: resultado.grupos.map((g) => ({ grupo: g.grupo, ...arredondarEstatisticas(g) })),
    };
  }

  const e = computarEstatisticas(itens, acessores[campo], {
    topN: opts.topN,
    identificar: opts.tipo === "despesas"
      ? (d: any) => ({ exercicio: d.exercicio ?? null, acao: d.acao ?? null, grupoDespesa: d.grupoDespesa ?? null, fonte: d.fonte ?? null })
      : (r: any) => ({ ano: r.ano ?? null, origem: r.origem ?? null, especie: r.especie ?? null, mes: r.mes ?? null }),
  }) as Estatisticas;
  return {
    campoAnalisado: CAMPO_ROTULO[campo] ?? campo,
    ...(avisos.length ? { aviso: avisos.join(" ") } : {}),
    distribuicao: arredondarEstatisticas(e),
    top: arredondarEntradas(e.top),
    bottom: arredondarEntradas(e.bottom),
  };
}

export function registerOrcamentoSenadoTools(server: SenadoToolHost) {
  // S1. senado_execucao_orcamentaria
  server.tool(
    "senado_execucao_orcamentaria",
    "Execução orçamentária do Senado: despesas (dotação, empenhado, liquidado, pago; desde 2013) ou receitas próprias (previstas e arrecadadas). A cobertura depende do arquivo. Ausência de linhas em um ano não prova arrecadação zero. Para maior/menor/média/mediana/distribuição/ranking ('quanto o Senado pagou/arrecadou com X', 'maior grupo de despesa') use `estatisticas=true`: SEM `agruparPor` = distribuição das linhas (min/máx/média/mediana/percentis) + top/bottom; COM `agruparPor` = grupos ranqueados por soma decrescente (grupos[0]=maior). A coluna de valor analisada é escolhida automaticamente conforme o `tipo`; o resultado já traz o rótulo legível dela em `campoAnalisado`. Retorna `{ tipo, modo, ano, totalLinhas, ... }`: nos modos agregados, `agregado[]` com `{ chave, ...valores }` ordenado por valor; em `detalhe`, `despesas[]`/`receitas[]`; os dois paginam por `limite` (padrão 100, máx. 120) e `pagina`, com `total` de linhas ou de grupos e `aviso` quando há mais. Use `tipo=despesas` com `modo` por-ano/por-acao/por-grupo/por-fonte e `tipo=receitas` com por-origem; filtre por `ano` para reduzir o volume antes de pedir `detalhe`. O que cada número é: nas despesas, dotação/empenhado/liquidado/pago são ACUMULADOS no exercício até a data de posição do arquivo (o `data_vintage` da proveniência diz qual) — o exercício corrente é parcial e cresce; nas receitas, `arrecadada` é o valor do mês e `prevista` é a previsão anual registrada no arquivo. O mês do lançamento pode variar conforme o exercício. Para obter a previsão anual, use modo=por-ano. Para conferir o mês, use modo=detalhe. São os valores que o Senado publica na data de posição; lançamentos podem ser corrigidos depois. Única ferramenta de orçamento interno do Senado; não confundir com `senado_orcamento_parlamentar` (emendas/ofícios parlamentares ao orçamento da União).",
    {
      tipo: z.enum(["despesas", "receitas"]).optional().default("despesas").describe("despesas = dotação e execução; receitas = receitas próprias"),
      ano: z.number().int().min(2012).max(2100).optional().describe("Filtrar por exercício financeiro"),
      modo: z.enum(["por-ano", "por-acao", "por-grupo", "por-fonte", "por-origem", "detalhe"]).optional().default("por-ano").describe("Agregação (por-acao/por-grupo/por-fonte: despesas; por-origem: receitas) ou detalhe. Ignorado quando estatisticas=true"),
      estatisticas: z.boolean().optional().default(false).describe("Distribuição/ranking sobre as linhas: min/máx/média/mediana/percentis + top/bottom, ou grupos ranqueados por soma via agruparPor"),
      campo: z.enum(["pago", "liquidado", "empenhado", "dotacaoInicial", "dotacaoAtualizada", "arrecadada", "prevista"]).optional().describe("Opcional: força a coluna de valor analisada; por padrão ela é escolhida conforme o tipo. Se a opção não se aplicar ao tipo, o padrão é usado automaticamente."),
      agruparPor: z.enum(["ano", "acao", "grupo", "fonte", "modalidade", "resultadoLei", "plano", "origem", "categoria", "especie", "natureza"]).optional().describe("Opcional: agrupa e ranqueia os resultados por esta dimensão (as opções válidas dependem do tipo)."),
      topN: z.number().int().min(1).max(100).optional().default(10).describe("Tamanho do top/bottom nas estatísticas (padrão: 10)"),
      limite: z.number().int().min(1).max(120).optional().default(100).describe("Máximo de linhas (detalhe) ou grupos (modos agregados) por página (padrão 100, máx. 120)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1; ignorada quando estatisticas=true)"),
    },
    async (params) => {
      try {
        const tipo = params.tipo ?? "despesas";
        const modo = params.modo ?? "por-ano";
        if (tipo === "despesas" && params.ano === 2012) {
          return toolError("A série de despesas começa em 2013. Informe um exercício a partir desse ano.", "contrato");
        }
        if (!params.estatisticas) {
          if (tipo === "despesas" && modo === "por-origem") {
            return toolError("O modo por-origem só vale para receitas. Para despesas, informe por-acao, por-grupo, por-fonte, por-ano ou detalhe.", "contrato");
          }
          if (tipo === "receitas" && !["por-origem", "por-ano", "detalhe"].includes(modo)) {
            return toolError("Para receitas, informe o modo por-origem, por-ano ou detalhe.", "contrato");
          }
        }
        const limite = params.limite ?? 100;
        const numPagina = params.pagina ?? 1;
        const feedPath = tipo === "despesas" ? PATH_DESPESAS : PATH_RECEITAS;
        // A versão 3 exclui entradas anteriores à validação. Preservar o Last-Modified.
        const { value: feed, fetchedAt } = await cachedFetchWithMeta(
          "senado_execucao_orcamentaria",
          { tipo, v: 3 },
          CACHE_STATIC,
          async () => {
            let lastModified: string | null = null;
            const corpo = await upstreamFetch(feedPath, {}, FINANCEIRO_BASE, {
              noJsonSuffix: true,
              onHeaders: (h) => {
                lastModified = h.get("last-modified");
              },
            });
            validarArquivo(corpo, tipo);
            return { corpo, lastModified };
          },
        );
        const bruto = (feed as { corpo: unknown }).corpo;
        const posicao = posicaoDoFeed((feed as { lastModified?: string | null }).lastModified);
        const prov = provenanceFor("SENADO_ORCAMENTO_EXEC", FINANCEIRO_BASE, feedPath, {
          dataset_id: `tipo=${tipo}`,
          reference_period: vintageDoFeed(params.ano, posicao),
          retrieved_at: fetchedAt,
        });

        if (params.estatisticas) {
          const itens = tipo === "despesas"
            ? ensureArray((bruto as any)?.despesas).map(parseDespesa).filter((d) => !params.ano || d.exercicio === params.ano)
            : ensureArray((bruto as any)?.receitas).map(parseReceita).filter((r) => !params.ano || r.ano === params.ano);
          return resultWithProvenance({
            tipo,
            modo: "estatisticas",
            ano: params.ano ?? null,
            totalLinhas: itens.length,
            ...estatisticasExecucao(itens, { tipo, campo: params.campo, agruparPor: params.agruparPor, topN: params.topN ?? 10 }),
          }, derivadoDeEstatisticas(prov));
        }

        if (tipo === "despesas") {
          let itens = ensureArray((bruto as any)?.despesas).map(parseDespesa);
          if (params.ano) itens = itens.filter((d) => d.exercicio === params.ano);
          let resultado: any;
          if (modo === "detalhe") {
            const { itens: daPagina, ...pagina } = paginar(itens, limite, numPagina, "linhas", "filtre por ano ou use um modo agregado");
            resultado = { ...pagina, despesas: daPagina };
          } else {
            const chave = modo === "por-acao" ? (d: any) => d.acao
              : modo === "por-grupo" ? (d: any) => d.grupoDespesa
              : modo === "por-fonte" ? (d: any) => d.fonte
              : (d: any) => String(d.exercicio ?? "?");
            let agregado = agregarDespesas(itens, chave);
            if (modo === "por-ano") agregado = agregado.sort((a, b) => String(a.chave).localeCompare(String(b.chave)));
            const { itens: daPagina, ...pagina } = paginar(agregado, limite, numPagina, "grupos");
            resultado = { ...pagina, agregado: daPagina };
          }
          return resultWithProvenance({ tipo, modo, ano: params.ano ?? null, totalLinhas: itens.length, ...resultado }, provenanceDaExecucao(prov, modo));
        }

        // receitas
        let itens = ensureArray((bruto as any)?.receitas).map(parseReceita);
        if (params.ano) itens = itens.filter((r) => r.ano === params.ano);
        let resultado: any;
        if (modo === "detalhe") {
          const { itens: daPagina, ...pagina } = paginar(itens, limite, numPagina, "linhas", "filtre por ano ou use um modo agregado");
          resultado = { ...pagina, receitas: daPagina };
        } else {
          const chave = modo === "por-origem" ? (r: any) => r.origem || "(sem origem)" : (r: any) => String(r.ano);
          const grupos = new Map<string, { chave: string; prevista: number; arrecadada: number; lancamentos: number }>();
          for (const r of itens) {
            const k = chave(r);
            const g = grupos.get(k) ?? { chave: k, prevista: 0, arrecadada: 0, lancamentos: 0 };
            g.prevista += r.prevista;
            g.arrecadada += r.arrecadada;
            g.lancamentos += 1;
            grupos.set(k, g);
          }
          let agregado = Array.from(grupos.values())
            .map((g) => ({ ...g, prevista: round2(g.prevista), arrecadada: round2(g.arrecadada) }));
          agregado = modo === "por-origem"
            ? agregado.sort((a, b) => b.arrecadada - a.arrecadada)
            : agregado.sort((a, b) => a.chave.localeCompare(b.chave));
          const { itens: daPagina, ...pagina } = paginar(agregado, limite, numPagina, "grupos");
          resultado = { ...pagina, agregado: daPagina };
        }
        return resultWithProvenance({ tipo, modo, ano: params.ano ?? null, totalLinhas: itens.length, ...resultado }, provenanceDaExecucao(prov, modo));
      } catch (e) {
        return errorFrom(e, "Erro ao consultar execução orçamentária");
      }
    },
  );
}
