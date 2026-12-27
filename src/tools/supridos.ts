/**
 * Group R — Supridos / Suprimento de Fundos (1 tool)
 * senado_suprimento_fundos
 *
 * Petty-cash advances (suprimento de fundos) granted to Senate units,
 * with concession acts, commitments, movements and card transactions.
 */

import { codigoPositivo, rankingRegistros } from "../utils/ranking-registros.js";
import { paginarPorTamanho } from "../utils/paginar-tamanho.js";
import type { SenadoToolHost } from "../tool-host.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { admFetch } from "../throttle/adm.js";
import { errorFrom } from "../utils/validation.js";
import { derivadoDeEstatisticas, leituraDoCache, provenanceFor, resultWithProvenance, withFieldSources, type Provenance } from "../utils/provenance.js";
import {
  computarEstatisticas,
  arredondarEstatisticas,
  arredondarEntradas,
  type Estatisticas,
  type EstatisticasPorGrupo,
} from "../utils/estatisticas.js";
import { CACHE_STATIC } from "../types.js";
import { matchesFiltro } from "./contratacoes.js";

const PATHS: Record<string, (ano: number) => string> = {
  "supridos": (ano) => `/supridos/${ano}`,
  "atos-concessao": (ano) => `/supridos/atosConcessao/${ano}`,
  "empenhos": (ano) => `/supridos/empenhos/${ano}`,
  "movimentacoes": (ano) => `/supridos/movimentacoes/${ano}`,
  "transacoes": (ano) => `/supridos/transacoes/${ano}`,
};

// ── Modo estatísticas ──────────────────────────────────────────────────────
// Suprimento de fundos is the trickiest of the quantitative tools: the value
// column varies by `tipo`, so `campo` is contextual (default per tipo, fallback
// + aviso when incompatible — same pattern as senado_execucao_orcamentaria). The
// admin feed returns amounts already NUMERIC (int/float), not pt-BR strings, so
// no parseBRL — just coercion. Non-numeric/null values are EXCLUDED from the
// distribution (a null card `valor` means "no amount recorded", not "R$ 0").

/** Tipos that carry a numeric value column and therefore support estatísticas. */
export const TIPOS_COM_VALOR = ["transacoes", "empenhos", "atos-concessao"] as const;

/** Value-column config per tipo: the default column (rules the no-`campo` call) + allowed columns. */
export const CAMPOS_POR_TIPO: Record<string, { default: string; campos: string[] }> = {
  transacoes: { default: "valor", campos: ["valor"] },
  empenhos: { default: "valorExecutado", campos: ["valorExecutado", "valorConcedido"] },
  "atos-concessao": {
    default: "valorTotalTransacoes",
    campos: ["valorTotalTransacoes", "valorTotalEmpenhos", "valorTotalElementosDespesa", "valorTotalMovimentacoes"],
  },
};

/** Group-key extractors per tipo (label == key), for `agruparPor`. */
const CHAVES_POR_TIPO: Record<string, Record<string, (r: any) => string>> = {
  transacoes: {
    fornecedor: (r) => String(r.fornecedor ?? "(sem fornecedor)"),
    tipo: (r) => String(r.tipo ?? "(sem tipo)"),
    tipoInscricao: (r) => String(r.tipoInscricao ?? "(sem tipoInscrição)"),
    rubricas: (r) => String(r.rubricas ?? "(sem rubrica)"),
  },
  empenhos: {
    rubrica: (r) => String(r.rubrica ?? "(sem rubrica)"),
    descricao: (r) => String(r.descricao ?? "(sem descrição)"),
  },
  "atos-concessao": {
    elementoDespesa: (r) => rotuloElemento(r.elementoDespesa),
    regimeEspecial: (r) => rotuloRegime(r.regimeEspecial),
  },
};

/** Human label for the analyzed value column — so responses use plain words, never the raw field name. */
const CAMPO_ROTULO: Record<string, string> = {
  valor: "valor da transação",
  valorExecutado: "valor executado (gasto)",
  valorConcedido: "valor concedido (autorizado)",
  valorTotalTransacoes: "total de transações informado nos atos",
  valorTotalEmpenhos: "total empenhado informado nos atos (autorizado)",
  valorTotalElementosDespesa: "total dos elementos de despesa informado nos atos",
  valorTotalMovimentacoes: "total de movimentações informado nos atos",
};

/** Human label for the grouping dimension (`agruparPor`). */
const AGRUPAR_ROTULO: Record<string, string> = {
  fornecedor: "fornecedor",
  tipo: "tipo de transação",
  tipoInscricao: "tipo de inscrição",
  rubricas: "rubrica",
  rubrica: "rubrica",
  descricao: "descrição",
  elementoDespesa: "elemento de despesa",
  regimeEspecial: "regime",
  suprido: "suprido",
};

/** Map the raw regime flag (boolean or S/N) to plain words, so `regimeEspecial = true` never reaches the user. */
function rotuloRegime(v: unknown): string {
  if (v === true || v === "S" || v === "SIM" || v === "s") return "regime especial";
  if (v === false || v === "N" || v === "NAO" || v === "NÃO" || v === "n") return "regime comum";
  return "regime não informado";
}

// Um ato tem um total. Uma lista sem valores por elemento não permite rateio.
function rotuloElemento(v: unknown): string {
  if (Array.isArray(v) && v.length > 1) return "(vários elementos, sem rateio)";
  const unico = Array.isArray(v) ? v[0] : v;
  return typeof unico === "string" && unico.trim() ? unico.trim() : "(sem elemento identificável)";
}

/** Identifier fields carried into argMax/top per tipo. */
const IDENTIFICAR_POR_TIPO: Record<string, (r: any) => Record<string, unknown>> = {
  transacoes: (r) => ({ fornecedor: r.fornecedor ?? null, data: r.data ?? null, rubricas: r.rubricas ?? null, tipo: r.tipo ?? null }),
  empenhos: (r) => ({ descricao: r.descricao ?? null, rubrica: r.rubrica ?? null, numero: r.numero ?? null, data: r.data ?? null }),
  // `atos-concessao` is handled inline in estatisticasSuprimento: its identifier is enriched with the
  // suprido's NAME (joined from the supridos registry), so the response identifies the beneficiary by
  // name, not by the internal code.
};


/** Read the numeric value of a suprimento record for `campo`. Null/non-numeric → NaN (excluded). */
export function suprimentoValor(r: any, campo: string): number {
  const v = r?.[campo];
  if (typeof v !== "number" && (typeof v !== "string" || !/^-?\d+(?:\.\d+)?$/.test(v.trim()))) return NaN;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : NaN;
}

// A conferência é aritmética. Não deduz a regra contábil nem altera a estatística.
const DETALHE_DO_ATO: Record<string, [string, string, string]> = {
  valorTotalMovimentacoes: ["movimentacoes", "valor", "movimentações"],
  valorTotalTransacoes: ["transacoes", "valor", "transações"],
  valorTotalEmpenhos: ["empenhos", "valorConcedido", "valores concedidos nos empenhos"],
};

function centavos(valor: unknown): number | undefined {
  if (typeof valor !== "number" && typeof valor !== "string") return;
  const texto = String(valor).trim();
  if (!/^-?\d+(?:\.\d{1,2}0*)?$/.test(texto)) return;
  const [reais, fracao = ""] = texto.split(".");
  const inteiro = Number(reais + fracao.slice(0, 2).padEnd(2, "0"));
  if (Number.isSafeInteger(inteiro)) return inteiro;
}

function compararLinhas(total: unknown, linhas: unknown, campo: string) {
  const informado = centavos(total);
  if (informado == null || !Array.isArray(linhas) || !linhas.length) return "incompleto";
  let soma = 0;
  for (const linha of linhas) {
    const valor = centavos(linha?.[campo]);
    if (valor == null || !Number.isSafeInteger(soma + valor)) return "incompleto";
    soma += valor;
  }
  return soma === informado ? "igual" : "diferente";
}

function avisosDosAtos(atos: any[], campo: string): string[] {
  const detalhe = DETALHE_DO_ATO[campo];
  if (!detalhe) return []; // A lista de elementos não informa uma medida para rateio.
  const [vetor, coluna, rotulo] = detalhe;
  let diferentes = 0, incompletos = 0;
  for (const ato of atos) {
    const resultado = compararLinhas(ato[campo], ato[vetor], coluna);
    if (resultado === "diferente") diferentes++;
    if (resultado === "incompleto") incompletos++;
  }
  if (!diferentes && !incompletos) return [];
  const avisos = [`Os cálculos preservam os totais informados nos atos. A conferência usa as linhas de ${rotulo} de cada ato, inclusive repetições.`];
  if (diferentes) avisos.push(`Atos com diferença entre o total informado e a soma das linhas: ${diferentes}.`);
  if (incompletos) avisos.push(`Sem detalhe suficiente para conferir: ${incompletos}. A falta de linhas ou valores não comprova gasto zero.`);
  return avisos;
}

// A relação anual não garante que um número identifique uma linha. Comparamos
// o JSON completo após o filtro, sem depender da ordem das chaves dos objetos.
function avisoDeEmpenhos(lista: unknown[]): string | undefined {
  if (lista.length < 2) return;
  const distintos = new Set<string>();
  for (const linha of lista) {
    distintos.add(JSON.stringify(linha, (_, valor) =>
      valor && typeof valor === "object" && !Array.isArray(valor)
        ? Object.fromEntries(Object.keys(valor).sort().map(k => [k, valor[k]]))
        : valor));
  }
  if (distintos.size === lista.length) return;
  const quantidade = distintos.size === 1 ? "1 conteúdo distinto" : `${distintos.size} conteúdos distintos`;
  return `Há linhas idênticas na seleção de empenhos. As ${lista.length} linhas têm ${quantidade}. A soma das linhas não comprova o gasto.`;
}

function avisosDasMovimentacoes(lista: any[]) {
  const ids = new Set<string>();
  let repetido = false, divergente = false;
  for (const m of lista) {
    const id = codigoPositivo(m.id);
    if (id && ids.has(id)) repetido = true;
    if (id) ids.add(id);
    if (compararLinhas(m.valor, m.subTipos, "valor") === "diferente") divergente = true;
    if (repetido && divergente) break;
  }
  return [
    repetido && "Há ID repetido na seleção. Todas as linhas foram mantidas.",
    divergente && "Na seleção, há movimentação cujo valor difere da soma dos subtipos. Não use essa soma como valor da movimentação.",
  ].filter(Boolean).join(" ");
}

/**
 * Build the `estatisticas=true` response for suprimento de fundos. `lista` are the raw
 * admin records already filtered by `filtro`. Records whose value column is null/non-numeric
 * are EXCLUDED (reported via aviso). Without `agruparPor` it crunches the distribution over
 * the individual rows + top/bottom ranking; with `agruparPor` it ranks the groups by summed
 * `campo` desc (grupos[0] = biggest). `campo`/`agruparPor` invalid for the `tipo` fall back
 * to the default with an aviso.
 */
export function estatisticasSuprimento(
  lista: any[],
  opts: { tipo: string; campo?: string; agruparPor?: string; topN: number; nomePorCodigo?: Map<string, string>; avisoCadastro?: string },
) {
  const cfg = CAMPOS_POR_TIPO[opts.tipo];
  const campoInvalido = opts.campo != null && !cfg.campos.includes(opts.campo);
  const campo = opts.campo && cfg.campos.includes(opts.campo) ? opts.campo : cfg.default;

  const codigo = (r: any) => codigoPositivo(r.codigo_suprido);
  const nomeSuprido = (r: any) => {
    const id = codigo(r);
    return id ? opts.nomePorCodigo?.get(id) ?? null : null;
  };
  const identificar =
    opts.tipo === "atos-concessao"
      ? (r: any) => ({
          codigoAtoConcessao: r.codigoAtoConcessao ?? null,
          data: r.data ?? null,
          regime: rotuloRegime(r.regimeEspecial),
          suprido: nomeSuprido(r),
          codigoInternoSuprido: codigo(r) ? r.codigo_suprido : null,
        })
      : IDENTIFICAR_POR_TIPO[opts.tipo];

  const porSuprido = opts.tipo === "atos-concessao" && opts.agruparPor === "suprido";
  const agrupar = opts.agruparPor ? CHAVES_POR_TIPO[opts.tipo][opts.agruparPor] : undefined;
  const agruparInvalido = opts.agruparPor != null && !agrupar && !porSuprido;

  // Exclude rows without a numeric value from the distribution.
  const validos = lista.filter((r) => Number.isFinite(suprimentoValor(r, campo)));
  const excluidos = lista.length - validos.length;

  // Avisos are user-facing: describe adjustments in plain words, never with raw field/param names.
  const avisos: string[] = [];
  const repeticao = opts.tipo === "empenhos" ? avisoDeEmpenhos(lista) : undefined;
  const rotulo = repeticao
    ? (campo === "valorExecutado" ? "valor executado por linha" : "valor concedido por linha")
    : CAMPO_ROTULO[campo] ?? campo;
  if (repeticao) avisos.push(repeticao, "Cada linha com valor entra no cálculo, inclusive as repetições.");
  if (campoInvalido) avisos.push(`A medida solicitada não está disponível para esta relação; a estatística usa: ${rotulo}.`);
  if (agruparInvalido) avisos.push(`O agrupamento solicitado não se aplica a esta relação; os resultados não foram agrupados.`);
  if (excluidos > 0) avisos.push(`${excluidos} de ${lista.length} registros sem valor informado foram excluídos das estatísticas.`);

  const acessor = (r: any) => suprimentoValor(r, campo);

  let cobertura: { atosSemCodigo: number; atosSemNome: number; codigosSemNome: number } | undefined;
  if (opts.tipo === "atos-concessao") {
    avisos.push("Um ato de concessão por si só não comprova gasto realizado. Confira a medida e as transações.");
    if (campo === "valorTotalTransacoes") {
      avisos.push("A relação anual de transações pode incluir linhas sem ato correspondente nesta seleção. Consulte essa relação para conferir a cobertura.");
    }
    avisos.push(...avisosDosAtos(validos, campo));
    if (camposComNomeDeSuprido(opts.agruparPor).length) {
      const semNome = validos.filter(r => !nomeSuprido(r));
      const atosSemCodigo = validos.filter(r => !codigo(r)).length;
      const codigosSemNome = new Set(semNome.map(codigo).filter(Boolean)).size;
      cobertura = { atosSemCodigo, atosSemNome: semNome.length, codigosSemNome };
      if (opts.avisoCadastro) avisos.push(opts.avisoCadastro);
      if (semNome.length) avisos.push(`${semNome.length} de ${validos.length} atos com valor estão sem nome confirmado. Códigos sem nome: ${codigosSemNome}.`);
      if (atosSemCodigo) avisos.push(`Atos sem código válido mantidos separados: ${atosSemCodigo}.`);
    }
    if (opts.agruparPor === "elementoDespesa") {
      const sem = validos.filter(r => rotuloElemento(r.elementoDespesa) === "(sem elemento identificável)").length;
      const varios = validos.filter(r => Array.isArray(r.elementoDespesa) && r.elementoDespesa.length > 1).length;
      if (sem || varios) avisos.push(`Atos sem elemento identificável: ${sem}. Atos com vários elementos: ${varios}. Cada ato entra uma vez, sem rateio.`);
    }
    if (porSuprido || agrupar) {
      const { avisos: notas, ...ranking } = rankingRegistros(validos.map(r => ({
        chave: agrupar ? agrupar(r) : codigo(r),
        rotulo: agrupar ? agrupar(r) : nomeSuprido(r) ?? "(suprido sem nome confirmado)",
        valor: acessor(r),
      })));
      if (porSuprido) avisos.push("A soma usa o código do suprido no ano. Nomes iguais podem identificar registros distintos.");
      return {
        campoAnalisado: CAMPO_ROTULO[campo],
        agrupadoPorRotulo: AGRUPAR_ROTULO[opts.agruparPor!],
        ...cobertura, ...ranking, aviso: [...notas, ...avisos].join(" "),
      };
    }
    // Empates do ranking individual seguem o ato e o código, não a ordem do cadastro.
    validos.sort((a, b) => String(a.codigoAtoConcessao).localeCompare(String(b.codigoAtoConcessao)) ||
      String(codigo(a)).localeCompare(String(codigo(b))) || String(a.data).localeCompare(String(b.data)) ||
      rotuloRegime(a.regimeEspecial).localeCompare(rotuloRegime(b.regimeEspecial)));
  }

  if (agrupar) {
    const resultado = computarEstatisticas(validos, acessor, {
      agruparPor: agrupar,
      topN: 0, // groups already sorted by total desc = ranking; no per-group extremes
      maxGrupos: 50,
    }) as EstatisticasPorGrupo;
    const aviso = [resultado.aviso, ...avisos].filter(Boolean).join(" ");
    return {
      campoAnalisado: rotulo,
      agrupadoPorRotulo: opts.agruparPor ? (AGRUPAR_ROTULO[opts.agruparPor] ?? opts.agruparPor) : undefined,
      totalGrupos: resultado.totalGrupos,
      ...(aviso ? { aviso } : {}),
      grupos: resultado.grupos.map((g) => ({ grupo: g.grupo, ...arredondarEstatisticas(g) })),
    };
  }

  const e = computarEstatisticas(validos, acessor, {
    topN: opts.topN,
    identificar,
  }) as Estatisticas;
  return {
    campoAnalisado: rotulo,
    ...(avisos.length ? { aviso: avisos.join(" ") } : {}),
    ...cobertura,
    distribuicao: arredondarEstatisticas(e),
    top: arredondarEntradas(e.top),
    bottom: arredondarEntradas(e.bottom),
  };
}

/** A lista e o cruzamento consultam a mesma relação, isolada por origem e ano. */
function lerRelacao(tipo: string, ano: number, admBaseUrl: string) {
  return cachedFetchWithMeta("senado_suprimento_fundos", { admBaseUrl, ano, tipo }, CACHE_STATIC, async () => {
    const dados = await admFetch(PATHS[tipo](ano), {}, admBaseUrl);
    if (!Array.isArray(dados) || dados.some(r => !r || typeof r !== "object" || Array.isArray(r))) {
      throw new Error("Estrutura inesperada da fonte de suprimento de fundos.");
    }
    if (tipo === "atos-concessao" && dados.some(r =>
      !["codigoAtoConcessao", "codigo_suprido", ...CAMPOS_POR_TIPO[tipo].campos].some(k => k in r))) {
      throw new Error("Estrutura inesperada dos atos de concessão.");
    }
    return dados;
  });
}

export async function nomesSupridos(
  ano: number,
  admBaseUrl: string,
): Promise<{ nomes: Map<string, string>; aviso?: string; leitura?: { fetchedAt: string; fromCache: boolean } }> {
  const nomes = new Map<string, string>();
  const conflitos = new Set<string>();
  try {
    const { value, fetchedAt, fromCache } = await lerRelacao("supridos", ano, admBaseUrl);
    for (const s of value) {
      const cod = codigoPositivo(s.codigo);
      const nome = typeof s.nome === "string" ? s.nome.trim() : "";
      if (!cod || !nome || conflitos.has(cod)) continue;
      if (nomes.has(cod) && nomes.get(cod) !== nome) {
        nomes.delete(cod);
        conflitos.add(cod);
      } else nomes.set(cod, nome);
    }
    const aviso = !value.length ? "Cadastro de supridos vazio." : conflitos.size
      ? "O cadastro contém nomes divergentes para o mesmo código." : undefined;
    return { nomes, leitura: { fetchedAt, fromCache }, aviso };
  } catch {
    return { nomes: new Map(), aviso: "Cadastro de supridos indisponível ou em formato inválido." };
  }
}

/**
 * Which fields of the `atos-concessao` statistics carry the suprido's NAME: the groups when
 * grouping by suprido; nothing when grouping by another (valid) dimension; top/bottom otherwise
 * (no grouping, or an invalid grouping that falls back to the row distribution).
 */
export function camposComNomeDeSuprido(agruparPor: string | undefined): string[] {
  if (agruparPor === "suprido") return ["grupos"];
  if (agruparPor != null && CHAVES_POR_TIPO["atos-concessao"][agruparPor]) return [];
  return ["top", "bottom"];
}

/**
 * Proveniência de `senado_suprimento_fundos` com `estatisticas` em atos de concessão: os atos
 * (`prov`, topo) são cruzados com o cadastro de supridos do ano (`/supridos/{ano}`, outra
 * entrada de cache) para identificar cada beneficiário pelo NOME. Até a 3.18.1 o instante do
 * cadastro era descartado. Agora, quando os nomes aparecem na resposta, os atos e o cadastro
 * viram sub-fontes e o topo é o mais antigo (adaptador, contrato §3). Sem leitura do cadastro
 * (falhou) ou sem campo com nome (agrupado por outra dimensão), o bloco fica o dos atos.
 */
export function provenanceSuprimentoComNomes(
  prov: Provenance,
  atos: { fromCache: boolean },
  ano: number,
  admBaseUrl: string,
  nomes: { leitura?: { fetchedAt: string; fromCache: boolean } },
  agruparPor: string | undefined,
): Provenance {
  const campos = camposComNomeDeSuprido(agruparPor);
  if (!nomes.leitura || campos.length === 0) return prov;
  return withFieldSources(prov, [
    {
      fields: agruparPor === "suprido" ? ["total", "totalGrupos", "grupos"] : ["total", "distribuicao", "top", "bottom"],
      source_url: prov.source_url,
      dataset_id: prov.dataset.id ?? undefined,
      reference_period: String(ano),
      retrieved_at: prov.retrieved_at,
      served_from_cache: atos.fromCache,
    },
    {
      fields: campos,
      source_url: `${admBaseUrl.replace(/\/$/, "")}/api/v1${PATHS["supridos"](ano)}`,
      dataset_id: `suprimento; tipo=supridos; ano=${ano}`,
      reference_period: String(ano),
      ...leituraDoCache(nomes.leitura),
    },
  ]);
}

export function registerSupridosTools(server: SenadoToolHost, admBaseUrl: string) {
  // R1. senado_suprimento_fundos
  server.tool(
    "senado_suprimento_fundos",
    "Suprimento de fundos do Senado (adiantamentos a supridos): relação anual de supridos, atos de concessão, empenhos, movimentações ou transações de cartão corporativo, conforme `tipo`. Retorna `{ ano, tipo, total, count, pagina, aviso?, registros }` (snake_case da API administrativa), filtrável por `filtro` textual e paginado por `limite` (padrão 50, máx. 90) e `pagina`; o tamanho pode reduzir a página. Siga proximaPagina com o mesmo limite. Total conta linhas, mesmo quando o código se repete. Reúna atosConcessao por primeiroRegistro e trecho.inicio. Para maior/menor/média/mediana/distribuição/ranking ('quem mais recebeu', 'fornecedor com maior gasto', 'valor mediano') use `estatisticas=true` (só nos tipos `transacoes`, `empenhos`, `atos-concessao`): SEM `agruparPor` = distribuição das linhas (min/máx/média/mediana/percentis) + top/bottom; COM `agruparPor` = grupos ranqueados por soma decrescente (grupos[0]=maior). A coluna de valor analisada é escolhida automaticamente conforme o `tipo`; o resultado já traz o rótulo legível dela em `campoAnalisado`. Registros sem valor são excluídos das estatísticas. Em atos de concessão, `agruparPor='suprido'` separa códigos mesmo com nomes iguais. Sem código, cada ato fica separado. O cadastro pode ser parcial. Um ato por si só não comprova gasto. Informe o `ano` (a fonte publica de 2013 em diante); consulte transações para verificar gastos de cartão.",
    {
      // 2013, e não o 2010 que estava aqui: medido em 24/09/2026, `/supridos/`
      // de 2009 a 2012 responde 404 e 2013 responde 200. Com o
      // `treat404AsEmpty` antigo, pedir 2011 devolvia `count: 0` — lia-se
      // "o Senado não adiantou nada em 2011". O limite fecha a porta antes da
      // rede (classe `contrato`); fora dela, a ausência agora é tipada.
      ano: z.number().int().min(2013).max(2100).describe("Ano de referência (a fonte publica de 2013 em diante)"),
      tipo: z.enum(["supridos", "atos-concessao", "empenhos", "movimentacoes", "transacoes"]).optional().default("supridos").describe("Qual relação consultar (padrão: supridos)"),
      filtro: z.string().optional().describe("Filtro textual (nome, unidade...)"),
      estatisticas: z.boolean().optional().default(false).describe("Distribuição/ranking sobre as linhas: min/máx/média/mediana/percentis + top/bottom, ou grupos ranqueados por soma via agruparPor. Só para tipo transacoes/empenhos/atos-concessao"),
      campo: z.enum(["valor", "valorExecutado", "valorConcedido", "valorTotalTransacoes", "valorTotalEmpenhos", "valorTotalElementosDespesa", "valorTotalMovimentacoes"]).optional().describe("Opcional: força a coluna de valor analisada; por padrão ela é escolhida conforme o tipo. Se a opção não se aplicar ao tipo, o padrão é usado automaticamente."),
      agruparPor: z.enum(["fornecedor", "tipo", "tipoInscricao", "rubricas", "rubrica", "descricao", "elementoDespesa", "regimeEspecial", "suprido"]).optional().describe("Opcional: agrupa e ranqueia os resultados por esta dimensão (as opções válidas dependem do tipo; em atos de concessão, `suprido` agrupa por código e informa o nome quando confirmado)."),
      topN: z.number().int().min(1).max(100).optional().default(10).describe("Tamanho do top/bottom nas estatísticas (padrão: 10)"),
      limite: z.number().int().min(1).max(90).optional().default(50).describe("Máximo de registros por página (padrão 50, máx. 90 — uma transação de cartão ocupa ~850 caracteres)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1; ignorado quando estatisticas=true)"),
    },
    async (params) => {
      try {
        const tipo = params.tipo ?? "supridos";
        const path = PATHS[tipo](params.ano);
        const { value, fetchedAt, fromCache } = await lerRelacao(tipo, params.ano, admBaseUrl);
        let lista = value;
        if (params.filtro) {
          const f = params.filtro;
          lista = lista.filter((item: any) => matchesFiltro(JSON.stringify(item), f));
        }
        const listar = () => {
          const pag = paginarPorTamanho(lista, params.limite ?? 50, params.pagina ?? 1, "linhas da fonte", "atosConcessao");
          const aviso = tipo === "empenhos" ? avisoDeEmpenhos(lista)
            : tipo === "movimentacoes" ? avisosDasMovimentacoes(lista) : undefined;
          return aviso ? { ...pag, aviso: [aviso, pag.aviso].filter(Boolean).join(" ") } : pag;
        };
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, `/api/v1${path}`, {
          dataset_id: `suprimento; tipo=${tipo}; ano=${params.ano}`,
          reference_period: String(params.ano),
          retrieved_at: fetchedAt,
        });

        if (params.estatisticas) {
          if (!(TIPOS_COM_VALOR as readonly string[]).includes(tipo)) {
            // Não estimar valores em relações sem medida validada.
            const { itens: registros, ...pag } = listar();
            return resultWithProvenance({
              ano: params.ano, tipo, ...pag, registros,
              aviso: `Nesta relação, estatísticas indisponíveis. Peça as transações de cartão, os empenhos ou os atos de concessão.${pag.aviso ? ` ${pag.aviso}` : ""}`,
            }, prov);
          }
          // Regime e elemento dispensam o cadastro, inclusive com cache frio.
          const nomes = tipo === "atos-concessao" && camposComNomeDeSuprido(params.agruparPor).length > 0 &&
            lista.some(r => codigoPositivo(r.codigo_suprido))
            ? await nomesSupridos(params.ano, admBaseUrl) : undefined;
          return resultWithProvenance({
            ano: params.ano,
            tipo,
            modo: "estatisticas",
            total: lista.length,
            ...estatisticasSuprimento(lista, { tipo, campo: params.campo, agruparPor: params.agruparPor, topN: params.topN ?? 10, nomePorCodigo: nomes?.nomes, avisoCadastro: nomes?.aviso }),
          }, derivadoDeEstatisticas(nomes ? provenanceSuprimentoComNomes(prov, { fromCache }, params.ano, admBaseUrl, nomes, params.agruparPor) : prov));
        }

        const { itens: registros, ...pag } = listar();
        return resultWithProvenance({ ano: params.ano, tipo, ...pag, registros }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao consultar suprimento de fundos");
      }
    },
  );
}
