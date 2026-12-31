/**
 * Group G — e-Cidadania (9 tools)
 *
 * Data acquisition + normalization now lives in src/scraper/ecidadania.ts (isolated boundary,
 * fixture-tested). This module only registers the MCP tools over those scraper functions, with
 * caching and error shaping.
 *
 * Consolidações v3: consultas_consensuais + consultas_polarizadas → consultas_analise
 * (enum `modo`); os rankings ideias_populares / eventos_populares viram `ordenarPor`
 * nos respectivos listar_*.
 */

import { cabecalhoDePagina } from "../utils/paginar.js";
import type { SenadoToolHost } from "../tool-host.js";
import { z } from "zod";
import { UFS } from "./referencia.js";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { errorFrom, toolError } from "../utils/validation.js";
import {
  leituraDoCache,
  provenanceEcidadania,
  NOTA_DERIVACAO_DATA_ESTIMADA,
  NOTA_DERIVACAO_PERCENTUAIS,
  NOTA_DERIVACAO_RANKING_ECIDADANIA,
  NOTA_DERIVACAO_SOMAS,
  NOTA_DERIVACAO_STATUS_IDEIA,
  NOTA_DERIVACAO_VINCULOS,
  comMaisFontes,
  derivado,
  derivadoSe,
  provenanceArquimedesVotos,
  resultWithProvenance,
  withFieldSources,
  type FieldSource,
  type Provenance,
} from "../utils/provenance.js";
import { materiasOficiaisDaC3, type MateriaOficial } from "../scraper/vinculos-c3.js";
import { tagUntrustedFields, tagUntrustedList, neutralizeUntrustedText, sanitizeScrapedText } from "../utils/untrusted.js";
import { CACHE_ON_DEMAND } from "../types.js";
import type { Env } from "../types.js";
import { transporteSenado } from "../throttle/transporte.js";
import { caminhoDaListagem, lerEventoDeAgora, lerSituacoesDeAgora, type EventoListingItem } from "../scraper/eventos-listagem.js";
import { comoNaListagem, eventoEmAberto, EVENTO_REMOVIDO, precisaDaPagina, SITUACOES_DO_EVENTO, type EventoDeAgora } from "../scraper/evento-situacao.js";
import { coberturaDoArquivo, type ReadMeta, readCurrentStatus, resolveList, SERVIDOR_HOSPEDADO_MCP, writeDetalheThrough } from "../scraper/store.js";
import { apoiosPublicados, detalheParaCorpus, statusDaLinhaDoTempo, type IdeiaDetalhe } from "../scraper/ideia-detalhe.js";
import {
  acervoDaC3,
  comPercentuaisDaConsulta,
  consultaDaC3,
  consultaInteiraDaC3,
  consultasDaC3, rankingConsultasDaC3,
  cortar,
  eventoInteiroDaC3,
  eventosDaC3,
  ideiaInteiraDaC3,
  ideiasParaEnqueteDaC3,
  origensDa,
  paginaDeIdeiasDaC3,
  pontosDeApoios,
  zeroDeApoiosAmbiguo, zeroNoResumoAntigo, apoioValido,
  pontosDeVotos,
  situacoesNoTempo,
  TETO_SERIE,
  type MetaC3,
  type OrigensDoBloco,
} from "../scraper/camada3.js";
import { ordenarIdeias, ordemDasIdeias, type IdeiaDaLista } from "../scraper/ordem-ideias.js";
import {
  ECIDADANIA_BASE,
  ecidadaniaFetchError,
  parseBrNum,
  extractId,
  normalizeEcidadaniaUrl,
  stripHtml,
  extractDate,
  extractTime,
  buildConsultaResumo,
  compararContagem,
  listarConsultasInternal,
  obterConsultaInternal,
  listarIdeiasInternal,
  obterIdeiaInternal,
  daComissao,
  listarEventosInternal,
  ehPaginaRemovida,
  obterEventoInternal,
  estimarCriacaoIdeia,
  AVISO_DATAS_IDEIA_DETALHE,
  IDEIA_PRAZO_APOIOS_DIAS,
  type ConsultaResumo,
  type IdeiaResumo,
  type EventoResumo,
  type ConsultaVotoResumo,
} from "../scraper/ecidadania.js";

// Re-export the scraper's pure/IO helpers so existing unit tests keep importing them from here.
export {
  estimarCriacaoIdeia,
  AVISO_DATAS_IDEIA_DETALHE,
  IDEIA_PRAZO_APOIOS_DIAS,
  ECIDADANIA_BASE,
  parseBrNum,
  extractId,
  normalizeEcidadaniaUrl,
  stripHtml,
  extractDate,
  extractTime,
  buildConsultaResumo,
  listarConsultasInternal,
  obterConsultaInternal,
  listarIdeiasInternal,
  obterIdeiaInternal,
  listarEventosInternal,
  obterEventoInternal,
};

export const AVISO_DATAS_IDEIA =
  'Use ordenarPor="data" para dataProposta. prazoApoios é a data limite dos 20.000 apoios. ' +
  "Sem dataProposta, dataCriacaoEstimada é uma estimativa de 120 dias antes do prazo, se disponível.";

function avisoDatasDaLista(meta: MetaC3 | ReadMeta) {
  const referencia = meta.fonte === "camada3" ? "a geração mais antiga entre as tabelas consultadas da projeção"
    : meta.fonte === "ao-vivo" ? "a leitura dos destaques" : "a última coleta bem-sucedida do corpus de ideias";
  const leitura = meta.lastScrapedAt
    ? `meta.lastScrapedAt e provenance.retrieved_at indicam ${referencia}.`
    : "Sem lastScrapedAt, provenance.retrieved_at indica apenas a leitura pelo servidor.";
  const itens = meta.fonte === "camada3"
    ? " coletadoEmResumo e coletadoEmDetalhe indicam as coletas de cada item. meta.itensDoCorpus conta só as ideias adicionais fora da projeção após os filtros e antes da paginação."
    : "";
  return `${AVISO_DATAS_IDEIA} ${leitura}${itens} meta.respostaGeradaEm é o instante da resposta no servidor.`;
}

// Normalizar só a alternativa inteira. O texto pode conter zeros iniciais ou ser uma busca livre.
export const materiaDosVotos = z.union([
  z.string(),
  z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).transform(String),
]).optional().describe('Código exato como inteiro positivo seguro (134775) ou texto ("00134775"). Aceita também trecho do nome ou da ementa.');

/** O corpus antigo guarda o prazo em dataPublicacao. A projeção já separa as datas. */
function ideiaNaLista({ dataPublicacao, prazoApoios = dataPublicacao, dataProposta = null, ...item }: IdeiaDaLista) {
  return {
    ...item, apoios: item.apoios ?? null, dataProposta, prazoApoios: prazoApoios ?? null,
    dataCriacaoEstimada: dataProposta == null ? estimarCriacaoIdeia(prazoApoios) : null,
  };
}

/** Format an integer with pt-BR thousands separators ("253804" → "253.804").
 *  Avoids toLocaleString, whose Intl data is not guaranteed on Workers (OBS-12). */
export function formatIntBR(n: number): string {
  return Math.trunc(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

/**
 * Aviso fixo do detalhe da consulta pública. A página `visualizacaomateria`
 * não publica o período da consulta em lugar nenhum (verificado ao vivo em
 * 15/07/2026: a única data é o carimbo "Votos apurados até…"), então
 * `dataAbertura`/`dataEncerramento` — e também `comissao`/`linkMateria` —
 * vêm sempre null desta fonte. A consulta abre quando a matéria entra em
 * tramitação e encerra quando sai, o que se reflete em `status`.
 */
export const OBTER_CONSULTA_DATAS_AVISO =
  "O portal e-Cidadania não publica o período da consulta: dataAbertura/dataEncerramento " +
  "(e também comissao/linkMateria) vêm sempre null. A consulta abre quando a matéria entra " +
  "em tramitação e encerra quando sai — situação ou contagem ausente vem nula. Sem denominador positivo os percentuais ficam nulos.";

// Aritmética de uma mesma leitura. O esquema valida tipos, mas não a soma.
// Recusar a inconsistência na saída sem corrigir a fonte ou o acervo persistido.
function placarInconsistente(motivo: string): never {
  throw ecidadaniaFetchError("Contagem de votos inconsistente. " + motivo, false, "fonte",
    "Confira a apuração na fonte ou aguarde a próxima atualização do acervo.");
}

function contagemDeVotos(valor: unknown): number | null {
  if (valor == null) return null;
  if (typeof valor !== "number" || !Number.isSafeInteger(valor) || valor < 0)
    placarInconsistente("Cada contagem conhecida precisa ser um inteiro não negativo.");
  return valor;
}

function conferirVotos(v: { votosSim?: unknown; votosNao?: unknown; totalVotos?: unknown }) {
  const sim = contagemDeVotos(v.votosSim);
  const nao = contagemDeVotos(v.votosNao);
  const total = contagemDeVotos(v.totalVotos);
  if (total == null) return;
  if ((sim != null && sim > total) || (nao != null && nao > total))
    placarInconsistente("Uma parcela supera o total de votos.");
  if (sim != null && nao != null && sim + nao !== total)
    placarInconsistente("A soma de votosSim e votosNao diverge de totalVotos.");
}

function conferirVotosHistoricos(v: ConsultaVotoResumo) {
  conferirVotos(v);
  // O mapa pode cobrir só parte do país. A soma conhecida é um limite inferior.
  let sim = 0, nao = 0;
  for (const u of Object.values(v.votosPorUf)) {
    const favor = contagemDeVotos(u.sim);
    const contra = contagemDeVotos(u.nao);
    if ("referencePeriod" in u && u.referencePeriod !== v.referencePeriod) continue;
    if (favor != null) sim += favor;
    if (contra != null) nao += contra;
  }
  const minimoConhecido = (v.votosSim ?? sim) + (v.votosNao ?? nao);
  if ((v.votosSim != null && sim > v.votosSim) || (v.votosNao != null && nao > v.votosNao)
    || (v.totalVotos != null && minimoConhecido > v.totalVotos))
    placarInconsistente("A soma dos votos das UFs supera a contagem nacional da mesma apuração.");
}

function totalDaUf({ sim, nao }: { sim: number | null; nao: number | null }) {
  return sim == null || nao == null ? null : sim + nao;
}

const SIGLAS_UF = new Set(UFS.map(u => u.sigla));

// O leitor da camada 3 já escolheu uma linha por sigla na coleta da matéria.
// No corpus, o mapa e o nacional pertencem ao mesmo item do CSV. A data da
// coleta não substitui a referência do arquivo nem precisa coincidir com ela.
function reconciliarVotos(v: ConsultaVotoResumo) {
  const ufsPresentes: string[] = [];
  const codigosAdicionais: { codigo: string; sim: number | null; nao: number | null }[] = [];
  let sim = 0, nao = 0, extraSim = 0, extraNao = 0;
  let mesmaReferencia = z.iso.date().safeParse(v.referencePeriod).success;
  let completas = true;
  for (const [codigo, linha] of Object.entries(v.votosPorUf)) {
    if ("referencePeriod" in linha && linha.referencePeriod !== v.referencePeriod) mesmaReferencia = false;
    const oficial = SIGLAS_UF.has(codigo);
    if (oficial) ufsPresentes.push(codigo);
    else codigosAdicionais.push({ codigo, sim: linha.sim ?? null, nao: linha.nao ?? null });
    if (linha.sim == null || linha.nao == null) {
      completas = false;
    } else if (oficial) {
      sim += linha.sim;
      nao += linha.nao;
    } else {
      extraSim += linha.sim;
      extraNao += linha.nao;
    }
  }
  const base = {
    origemNacional: "Soma das linhas do próprio CSV Arquimedes, incluindo códigos adicionais.",
    quantidadeUfs: ufsPresentes.length, ufsPresentes, codigosAdicionais,
  };
  if (!mesmaReferencia || ufsPresentes.length !== SIGLAS_UF.size || !completas
    || v.votosSim == null || v.votosNao == null || v.totalVotos == null) {
    return {
      ...base, situacao: "inconclusiva", somaUfs: null, diferencaNacionalMenosUfs: null,
      aviso: !mesmaReferencia ? "Referência ausente, inválida ou diferente entre as contagens."
        : "A comparação exige as 27 UFs e contagens completas. Ausência não comprova zero votos.",
    };
  }
  const diferenca = { sim: v.votosSim - sim, nao: v.votosNao - nao, total: v.totalVotos - sim - nao };
  const confere = diferenca.sim === extraSim && diferenca.nao === extraNao;
  return {
    ...base, situacao: confere ? "confere" : "divergente",
    somaUfs: { sim, nao, total: sim + nao }, diferencaNacionalMenosUfs: diferenca,
    aviso: "A conferência compara o nacional às 27 UFs mais os códigos adicionais. A diferença por si só não identifica votos sem UF.",
  };
}

/**
 * Monta o payload de resposta de `senado_ecidadania_obter_consulta` a partir do
 * detalhe raspado, SEM alterar o objeto gravado no write-through do corpus
 * (o aviso e o comentarios null são só da resposta; mudar o payload persistido
 * mudaria o contentHash de todas as linhas de ecidadania_detalhe).
 * OBS-9: a página de consulta não tem recurso de comentários — o 0 raspado é
 * espúrio; serve null (indisponível) em vez de sugerir "zero comentários".
 */
export function buildConsultaDetalheResult(r: Record<string, unknown>): Record<string, unknown> {
  conferirVotos(r);
  return { ...comPercentuaisDaConsulta(r), comentarios: null, aviso: OBTER_CONSULTA_DATAS_AVISO };
}

/** URL canônica do item raspado (nível 3) quando o scraper a expõe; senão o caminho de fallback. */
function urlDoItem(item: unknown, fallbackPath: string): string {
  const url = (item as { url?: unknown } | null)?.url;
  return typeof url === "string" && url.startsWith("http") ? url : fallbackPath;
}

/**
 * Sub-fonte lida do corpus em D1 (`resolveList`): o instante é o `lastScrapedAt` da meta, o
 * mesmo que `provLista` põe no topo das listas; o D1 não é cache, então `served_from_cache`
 * fica de fora (sai `null`).
 */
export function subFonteDoCorpus(pathOrUrl: string, dataset_id: string, meta: unknown, fields: string[]): FieldSource {
  const ts = (meta as { lastScrapedAt?: unknown } | null)?.lastScrapedAt;
  return {
    fields,
    source_url: provenanceEcidadania(pathOrUrl).source_url,
    dataset_id,
    ...(typeof ts === "string" && ts ? { retrieved_at: ts } : {}),
  };
}

/**
 * A página estática do evento não fornece a contagem de comentários. Quando o corpus
 * ou os destaques a publicam, manter as duas origens com as respectivas coletas.
 */
export function provenanceEventoDetalhe(
  item: Record<string, unknown>,
  id: number,
  leitura: { fetchedAt: string; fromCache: boolean },
  corpusMeta?: Pick<ReadMeta, "fonte" | "lastScrapedAt">,
): Provenance {
  const dataset_id = `evento=${id}`;
  const prov = provenanceEcidadania(urlDoItem(item, `/visualizacaoaudiencia?id=${id}`), {
    dataset_id,
    retrieved_at: leitura.fetchedAt,
  });
  if (corpusMeta === undefined) return prov;
  return withFieldSources(prov, [
    {
      fields: Object.keys(item).filter((k) => k !== "comentarios"),
      source_url: prov.source_url,
      dataset_id,
      ...leituraDoCache(leitura),
    },
    subFonteDoCorpus(corpusMeta.fonte === "ao-vivo" ? "/restcolecaomaisaudiencia" : "/principalaudiencia",
      "eventos", corpusMeta, ["comentarios"]),
  ]);
}

/**
 * Contract v1.3 `derived` on e-Cidadania responses. Every consulta carries percentages the server
 * computes (`buildConsultaResumo`), and `totalVotos` too when the source sends no total; the
 * analysis and the poll suggestion add their own polarisation/consensus metrics and ranking on top;
 * an idea's creation date is an estimate; the historical archive's national totals are summed from
 * the per-UF rows of the CSV.
 */
export const NOTA_DERIVACAO_ANALISE_CONSULTAS = `${NOTA_DERIVACAO_RANKING_ECIDADANIA} ${NOTA_DERIVACAO_PERCENTUAIS}`;
export const provenanceDasConsultas = (prov: Provenance): Provenance => derivado(prov, NOTA_DERIVACAO_PERCENTUAIS);

/**
 * E1.d: as matérias oficiais entram no bloco como sub-fontes (uma por matéria lida, com a URL da API
 * oficial e o instante da leitura) e o bloco ganha a nota do vínculo, somada à que já tinha. Sem
 * matéria (canal stdio, item sem vínculo), o bloco volta intacto.
 */
export function provenanceComVinculos(prov: Provenance, oficiais: readonly MateriaOficial[] | null): Provenance {
  if (!oficiais || oficiais.length === 0) return prov;
  const fontes: FieldSource[] = oficiais
    .filter((m) => m.conferidoEm)
    .map((m) => ({ fields: ["materiasOficiais"], source_url: m.fonte, retrieved_at: m.conferidoEm!, served_from_cache: null }));
  const p = comMaisFontes(prov, fontes);
  return derivado(p, [p.derivation_note, NOTA_DERIVACAO_VINCULOS].filter(Boolean).join(" "));
}

/** O campo das matérias oficiais na resposta: ausente quando os vínculos não estão no banco. */
export function campoDasMateriasOficiais(oficiais: MateriaOficial[] | null) {
  if (!oficiais) return {};
  // A fila de autoria não revisita matérias já lidas. A coleta do resumo pode ser posterior.
  const lida = oficiais.some(m => m.situacao === "lida");
  return {
    materiasOficiais: oficiais,
    ...(lida ? {
      avisoVinculos: "A autoria em materiasOficiais pode ter mudado. No Senado, conferidoEm indica quando foi consultada a lista de processos. Os autores podem ter sido lidos em data diferente. Para confirmar a composição atual, consulte a fonte oficial da matéria.",
    } : {}),
  };
}
export const provenanceDaAnaliseDeConsultas = (prov: Provenance): Provenance => derivado(prov, NOTA_DERIVACAO_ANALISE_CONSULTAS);
export const provenanceDasIdeias = (prov: Provenance, ideias: ReadonlyArray<{ dataCriacaoEstimada?: string | null }>): Provenance =>
  derivadoSe(prov, ideias.some((i) => i.dataCriacaoEstimada != null), NOTA_DERIVACAO_DATA_ESTIMADA);
/**
 * Proveniência de `senado_ecidadania_obter_ideia`. O detalhe é lido ao vivo; a situação vem do corpus
 * em D1 (categoria do portal, lida noutro instante → sub-fonte, topo = o mais antigo) ou, fora do
 * corpus, é derivada da linha do tempo. A data estimada é sempre derivada quando há data limite.
 */
export function provenanceDaIdeia(
  prov: Provenance,
  detalhe: Record<string, unknown>,
  statusDoCorpus: { scrapedAt: string } | null,
  leitura: { fetchedAt: string; fromCache: boolean },
): Provenance {
  const comFontes = statusDoCorpus
    ? withFieldSources(prov, [
        { fields: Object.keys(detalhe).filter((k) => k !== "status"), source_url: prov.source_url, dataset_id: `ideia=${detalhe.id}`, ...leituraDoCache(leitura) },
        subFonteDoCorpus("/principalideia", "ideias", { lastScrapedAt: statusDoCorpus.scrapedAt }, ["status"]),
      ])
    : prov;
  const notas = [
    ...(detalhe.dataCriacaoEstimada != null ? [NOTA_DERIVACAO_DATA_ESTIMADA] : []),
    ...(statusDoCorpus ? [] : [NOTA_DERIVACAO_STATUS_IDEIA]),
  ];
  return notas.length ? derivado(comFontes, notas.join(" ")) : comFontes;
}

/** Mantém a ordem dos campos. A contagem ausente fica nula, a meta segue independente. */
export function montarDetalheDaIdeia(id: number, d: IdeiaDetalhe, statusDoCorpus: string | null) {
  const apoios = apoiosPublicados(d);
  const avisos = [...d.avisos, ...(apoios === null ? ["a página não publica a contagem de apoios desta ideia"] : [])];
  const status = statusDoCorpus ?? (d.linhaDoTempo.some(t => t.tipo !== "naoReconhecido") ? statusDaLinhaDoTempo(d) : null);
  if (!status) avisos.push("Situação não identificada na listagem ou na linha do tempo.");
  const autor = d.autorNome ? `${d.autorNome}${d.autorUf ? ` (${d.autorUf})` : ""}` : null;
  return {
    id,
    titulo: d.titulo,
    descricao: d.descricao ?? "",
    apoios,
    dataPublicacao: d.prazoApoios,
    status,
    origemStatus: !status ? null : statusDoCorpus ? "categoria do portal (listagem)" : "derivado da linha do tempo",
    autor,
    url: `${ECIDADANIA_BASE}/visualizacaoideia?id=${id}`,
    problema: null,
    solucao: null,
    // OBS-9: a página de ideia não tem recurso de comentários — null, não um 0 espúrio.
    comentarios: null,
    dataEncerramento: d.encerramento?.data ?? null,
    plConvertido: detalheParaCorpus(d).plConvertido,
    dataCriacaoEstimada: estimarCriacaoIdeia(d.prazoApoios),
    avisoDatas: AVISO_DATAS_IDEIA_DETALHE,
    autorNome: d.autorNome,
    autorUf: d.autorUf,
    dataProposta: d.dataProposta,
    prazoApoios: d.prazoApoios,
    dataMeta: d.dataMeta,
    meta: d.meta,
    sugestao: d.sugestao,
    decisaoCdh: d.decisaoCdh,
    encerramento: d.encerramento,
    oficina: d.oficina,
    proposicoes: d.proposicoes,
    linhaDoTempo: d.linhaDoTempo,
    avisos,
  };
}

export const provenanceDosVotosHistoricos =(prov: Provenance): Provenance => derivado(prov, NOTA_DERIVACAO_SOMAS);

/**
 * Proveniência de um item lido da camada 3 (D3): cada bloco de página (resumo, detalhe, comentários)
 * foi lido num instante próprio (`coletadoEm<Bloco>`), então cada bloco vira uma sub-fonte com os seus
 * campos e o topo é o mais antigo (contrato §3). Bloco sem instante (nunca lido) não entra.
 */
export function provenanceDoItemC3(
  url: string,
  dataset_id: string,
  o: OrigensDoBloco,
  blocos: Partial<Record<"Resumo" | "Detalhe" | "Comentarios", string[]>>,
  geradoEm: string | null,
): Provenance {
  const prov = provenanceEcidadania(url, { dataset_id, retrieved_at: geradoEm ?? undefined });
  const fontes: FieldSource[] = [];
  for (const [bloco, fields] of Object.entries(blocos) as Array<["Resumo" | "Detalhe" | "Comentarios", string[]]>) {
    const em = o[`coletadoEm${bloco}`];
    if (em) fontes.push({ fields, source_url: prov.source_url, dataset_id, retrieved_at: em });
  }
  return withFieldSources(prov, fontes);
}

/** Aviso fixo das respostas lidas da camada 3. */
export const AVISO_CAMADA3 =
  "Dados da cópia diária do dataset (camada 3): cada bloco diz de onde veio (`origem…`: listagem/detalhe/arquivo = página guardada no arquivo do projeto; corpus = banco do projeto, para o que o arquivo ainda não leu) e quando foi coletado (`coletadoEm…`). Os destaques que o portal atualiza ao longo do dia podem aparecer com até 1 dia de atraso.";

/**
 * Séries no tempo do `obter_ideia` (decisão 2 da D3): apoios e situação, mudanças de valor ou de ressalva sobre zero, com
 * teto e aviso de corte. Corpus antes de 18/10/2026 com 0 apoios pode ser contagem ausente (ressalva
 * da C3), dita no aviso quando aparece.
 */
export function seriesDaIdeia(apoios: Parameters<typeof pontosDeApoios>[0], situacoes: Parameters<typeof situacoesNoTempo>[0]) {
  const a = cortar(pontosDeApoios(apoios), TETO_SERIE, "apoios", "ideias/serie-apoios");
  const s = situacoesNoTempo(situacoes);
  const p = cortar(s.portal, TETO_SERIE, "situação no portal", "ideias/historico-situacao");
  const c = cortar(s.corpus, TETO_SERIE, "status no corpus", "ideias/historico-situacao");
  const zeroAmbiguo = a.pontos.some(zeroDeApoiosAmbiguo);
  const avisos = [
    a.aviso, p.aviso, c.aviso,
    zeroAmbiguo ? "apoios 0 de origem corpus antes de 18/10/2026 pode ser contagem AUSENTE lida como 0 (não necessariamente zero apoios)." : null,
  ].filter((x): x is string => x !== null);
  return {
    serieApoios: a.pontos,
    situacaoNoTempo: { portal: p.pontos, corpus: c.pontos },
    ...(avisos.length ? { avisoSeries: avisos } : {}),
  };
}

/**
 * Ideia da camada 3 cujo detalhe o arquivo ainda não leu: o corpus não guarda linha do tempo, autor nem
 * data da proposta, então o `obter_ideia` lê a página ao vivo (decisão do dono de 22/11/2026, depois da
 * D3: evita a regressão contra o que a ferramenta dava antes). Vale até a B3 chegar à ideia.
 */
export const precisaDoDetalheAoVivo = (l: OrigensDoBloco): boolean => l.origemDetalhe !== "arquivo";

/**
 * Junta o detalhe lido ao vivo com a cópia: título e apoios ficam os da cópia (bloco resumo, com o
 * instante dele); o resto vem da página. Sem leitura ao vivo, fica o detalhe da cópia.
 */
export function juntarDetalhe(
  daCopia: IdeiaDetalhe,
  linha: OrigensDoBloco & { titulo: string | null; apoios: number | null },
  aoVivo: IdeiaDetalhe | null,
  fetchedAt: string | null,
): { detalhe: IdeiaDetalhe; origens: OrigensDoBloco } {
  const origens = origensDa(linha);
  if (!aoVivo) return { detalhe: daCopia, origens };
  return {
    detalhe: { ...aoVivo, titulo: linha.titulo ?? aoVivo.titulo, apoios: linha.apoios ?? aoVivo.apoios },
    origens: { ...origens, origemDetalhe: "ao-vivo", coletadoEmDetalhe: fetchedAt },
  };
}

/** Série de votos do `obter_consulta`: pares SIM/NÃO nos pontos de mudança, com teto e aviso. */
export function serieDaConsulta(linhas: Parameters<typeof pontosDeVotos>[0]) {
  const v = cortar(pontosDeVotos(linhas), TETO_SERIE, "votos", "consultas/serie-votos");
  return { serieVotos: v.pontos, ...(v.aviso ? { avisoSeries: [v.aviso] } : {}) };
}

/** Detalhe da consulta lido da camada 3, nos campos de `obter_consulta` + origens + série. */
export function consultaDetalheDaC3(c: Parameters<typeof consultaDaC3>[0], serie: Parameters<typeof pontosDeVotos>[0] | null): Record<string, unknown> {
  const r = consultaDaC3(c);
  conferirVotos(r);
  return {
    id: r.id, materia: r.materia, ementa: r.ementa, votosSim: r.votosSim, votosNao: r.votosNao, totalVotos: r.totalVotos,
    percentualSim: r.percentualSim, percentualNao: r.percentualNao, status: r.status, url: r.url,
    autor: c.autoria, relator: c.relator, comissao: null, dataAbertura: null, dataEncerramento: null, comentarios: null, linkMateria: null,
    aviso: OBTER_CONSULTA_DATAS_AVISO,
    ...origensDa(c),
    ...(serie === null
      ? { avisoSeries: ["Série de votos indisponível. A apuração vem do resumo da consulta."] }
      : serieDaConsulta(serie)),
    avisoCamada3: AVISO_CAMADA3,
  };
}
type OrigemDeEnquete = { fonte?: string; lastScrapedAt?: string | null } | null;

/** Só as leituras que participaram dos totais. O topo usa o instante mais antigo disponível. */
export function provenanceSugestaoEnquete(consultas: OrigemDeEnquete, ideias: OrigemDeEnquete): Provenance {
  const campos = ["sugestoes", "count", "totalAnalisados", "totalQualificados", "baseDosTotais"];
  const fontes: FieldSource[] = [];
  if (consultas) fontes.push(subFonteDoCorpus(
    consultas.fonte === "ao-vivo" ? "/restcolecaomaismateria" : "/principalmateria", "consultas", consultas, campos));
  if (ideias) fontes.push(subFonteDoCorpus(
    ideias.fonte === "ao-vivo" ? "/restcolecaomaisideia" : "/principalideia", "ideias", ideias, campos));
  const prov = provenanceEcidadania(fontes[0].source_url, {
    dataset_id: fontes.map(f => f.dataset_id).join("+"),
    retrieved_at: fontes[0].retrieved_at,
  });
  return derivado(withFieldSources(prov, fontes),
    consultas ? NOTA_DERIVACAO_ANALISE_CONSULTAS : NOTA_DERIVACAO_RANKING_ECIDADANIA);
}

/** Só uma falha de leitura identificada pode produzir uma seleção parcial. */
async function lerParaEnquete<T>(ler: () => Promise<T>) {
  try {
    return { dados: await ler(), falha: null };
  } catch (e) {
    if (!(e instanceof Error && "retryable" in e && typeof e.retryable === "boolean")) throw e;
    const http = e.message.match(/HTTP (\d{3})\b/)?.[1];
    if (!http && !e.retryable) throw e;
    return { dados: null, falha: { erro: e, http, retryable: e.retryable } };
  }
}

// ══════════════════════════════════════════════════════════════════════════
// Tool registration
// ══════════════════════════════════════════════════════════════════════════

/**
 * O cabeçalho de página das listas do e-Cidadania. Na amostra ao vivo (`meta.amostraParcial`: o acervo não
 * pôde ser lido) o `total` é o da AMOSTRA, não o do conjunto: vai `null`, e o aviso da amostra sobe para o
 * topo da resposta. Logo depois do deploy da 3.33.0 (30/11/2026) uma falha do D1 fez consultas e ideias
 * responderem "Exibindo 3 de 5" — com o aviso enterrado em `meta`, "5" passava por universo.
 */
export function cabecalhoDaLista(
  meta: unknown,
  total: number,
  count: number,
  limite: number,
  pagina: number,
  rotulo: string,
  dica?: string,
): { total: number | null; count: number; pagina: number; aviso?: string } {
  const m = meta as { amostraParcial?: boolean; aviso?: string } | null;
  if (m?.amostraParcial) {
    // O tamanho após os filtros serve só para navegar nos destaques disponíveis.
    const mais = count > 0 && pagina * limite < total;
    const aviso = [m.aviso, mais && `Use pagina=${pagina + 1} com os mesmos filtros e limite para continuar na amostra.`]
      .filter(Boolean).join(" ");
    return { total: null, count, pagina, ...(aviso ? { aviso } : {}) };
  }
  return cabecalhoDePagina(total, count, limite, pagina, rotulo, dica);
}

/** O ID torna o desempate independente da ordem da projeção e dos destaques. */
export function porVolume<T extends Pick<ConsultaResumo, "id" | "totalVotos">>(itens: T[], minimo: number): T[] {
  return itens.filter(c => c.totalVotos != null && c.totalVotos >= minimo).sort((a, b) => compararContagem(a.totalVotos, b.totalVotos, false) || a.id - b.id);
}

/** Páginas de evento lidas por chamada da lista (as que a listagem não resolve: 2 em 15/12/2026). */
const TETO_PAGINAS_DE_EVENTO = 10;
const TETO_LISTAGEM = 2;

// Uma leitura direta não comprova que a fila autorizou a consulta ao portal.
function viaDoPortal() {
  return transporteSenado.getStore()?.fila ? "fila" : "direta";
}
const CAMPOS_DA_PAGINA_DO_EVENTO = ["descricao", "data", "hora", "comissaoNomeCompleto", "local", "pauta", "convidados", "videoUrl"];

function comPercentuais(c: ConsultaResumo): c is ConsultaResumo & { votosSim: number; votosNao: number; totalVotos: number; percentualSim: number; percentualNao: number } {
  return c.votosSim != null && c.votosNao != null && c.totalVotos != null && c.totalVotos > 0 &&
    c.percentualSim != null && c.percentualNao != null;
}

function avisoAdicional(pagina: { aviso?: string }, aviso: string) {
  pagina.aviso = [pagina.aviso, aviso].filter(Boolean).join(" ");
}

const AVISO_DESTAQUES = "A coleção de destaques serve de amostra para a busca de abertas. O portal não confirma a situação individual nessa lista.";

// O portal pode destacar o mesmo registro duas vezes. Sem saber qual é a
// contagem correta, não publicar um ranking nem deduplicar por ordem de chegada.
function conferirDestaques(itens: { id: number }[]) {
  const ids = new Set<number>();
  for (const { id } of itens) {
    if (ids.has(id)) throw ecidadaniaFetchError("Destaque repetido na mesma fonte da enquete.", false, "fonte");
    ids.add(id);
  }
}

function resumoDeEnquete(item: OrigensDoBloco & { status: string | null }, meta: MetaC3 | ReadMeta) {
  const destaque = meta.fonte === "ao-vivo";
  return {
    status: item.status ?? null,
    origemResumo: destaque ? "ao-vivo" : item.origemResumo ?? null,
    coletadoEmResumo: destaque ? meta.lastScrapedAt : item.coletadoEmResumo ?? null,
  };
}

function baseDeEnquete(meta: MetaC3 | ReadMeta | null, analisados: number, qualificados: number,
  falha: { http?: string; retryable: boolean } | null) {
  if (!meta) return {
    fonte: "indisponivel" as const, destaques: null, analisados: null, qualificados: null,
    atualizadoEm: null, possivelDesatualizacao: null, retryable: falha?.retryable, http: falha?.http,
  };
  return {
    fonte: meta.fonte, destaques: meta.fonte === "ao-vivo", analisados, qualificados,
    atualizadoEm: meta.lastScrapedAt, possivelDesatualizacao: meta.possivelDesatualizacao,
    ...(meta.motivo ? { motivo: meta.motivo } : {}),
  };
}

export function registerECidadaniaTools(server: SenadoToolHost, _baseUrl: string, env: Env, ctx?: ExecutionContext) {
  const db = env.ECIDADANIA_DB;
  // All three e-Cidadania entities are now weekly full corpora, not 2h highlight sets, so they get a
  // much larger staleness window —
  // otherwise possivelDesatualizacao would trip ~6h after every weekly load. See store.resolveList.
  const corpusStaleMaxMin = () => {
    const n = parseInt(env.ECIDADANIA_CORPUS_STALE_MAX_MIN ?? "", 10);
    return Number.isFinite(n) && n > 0 ? n : 14400; // ~10 days
  };
  // Corpus entities (consultas, eventos, ideias) must never collapse to the ~5-item live highlight
  // scrape on staleness (that was the original coverage bug); serve the corpus from D1 flagged
  // instead. Live is reserved for an empty D1 (cold start, before the first weekly corpus run).
  const CORPUS_RESOLVE = { fallbackOnStale: false } as const;

  // D3: as listas leem a camada 3 (cópia do dataset no D1); sem ela (tabela ainda não criada, cópia
  // vazia, canal stdio) o caminho de antes: o corpus em D1 / a leitura ao vivo.
  async function consultasOuCorpus(pagina?: { status: string; offset: number; limite: number }, comOrigemResumo = false): Promise<{ items: ConsultaResumo[]; total?: number; meta: MetaC3 | Awaited<ReturnType<typeof resolveList>>["meta"] }> {
    const c3 = await consultasDaC3(db, corpusStaleMaxMin(), pagina);
    if (c3) return c3;
    const r = await resolveList(db, "consultas", corpusStaleMaxMin(), () => listarConsultasInternal({ limite: Number.MAX_SAFE_INTEGER }), undefined, { ...CORPUS_RESOLVE, comOrigemResumo });
    if (r.meta.amostraParcial) avisoAdicional(r.meta, AVISO_DESTAQUES);
    // Corpus e leitura ao vivo gravam o percentual inteiro; a resposta sai com uma casa, como a camada 3.
    return { ...r, items: r.items.map(comPercentuaisDaConsulta) };
  }

  // Listas vêm do D1 (resolveList): o retrieved_at fiel é o lastScrapedAt da meta — a idade
  // real do dado, não o instante desta chamada. `pathOrUrl` é a página de seção do portal.
  function provLista(pathOrUrl: string, dataset_id: string, meta: unknown) {
    const ts = (meta as { lastScrapedAt?: unknown } | null)?.lastScrapedAt;
    return provenanceEcidadania(pathOrUrl, {
      dataset_id,
      retrieved_at: typeof ts === "string" && ts ? ts : undefined,
    });
  }

  // Detalhes são raspados ao vivo (via cachedFetch): use a URL canônica do próprio item quando
  // o scraper a expõe (nível 3), com o fetchedAt do cache como retrieved_at.
  function provDetalhe(item: unknown, fallbackPath: string, dataset_id: string, fetchedAt: string) {
    return provenanceEcidadania(urlDoItem(item, fallbackPath), { dataset_id, retrieved_at: fetchedAt });
  }

  function ecidadaniaError(e: unknown) {
    return errorFrom(e, "Erro ao acessar e-Cidadania");
  }

  async function lerVotos(uf?: string, codigo?: number) {
    const c3 = await acervoDaC3(db, corpusStaleMaxMin(), uf, codigo);
    const { items, meta } = c3 ?? await resolveList(
      db, "consultas_votos", corpusStaleMaxMin(), async () => [],
      undefined, { ...CORPUS_RESOLVE, entityId: codigo },
    );
    return { items: items as ConsultaVotoResumo[], meta, c3 };
  }

  // A consulta ao vivo não lê o placar histórico. Só orientar o leitor quando o código
  // constar no arquivo. O erro, sua classe e a política de repetição continuam os da origem.
  async function orientarConsulta(id: number, motivo: "sem-banco" | "falha" | "sem-projecao" | "sem-item") {
    const causa = {
      "sem-banco": "Este canal não tem a cópia local.",
      "falha": "A leitura da cópia local falhou.",
      "sem-projecao": "A cópia diária está incompleta ou sem metadados.",
      "sem-item": "A consulta não consta na cópia diária.",
    }[motivo];
    const inicio = `Detalhe da consulta ${id} indisponível. ${causa}`;
    if (motivo === "sem-banco" || motivo === "falha") return inicio;
    const { items, meta } = await lerVotos(undefined, id);
    const voto = items[0];
    if (!voto || voto.totalVotos == null || !voto.referencePeriod || !/^\d{4}-\d{2}-\d{2}$/.test(voto.referencePeriod)) {
      return inicio + " Não foi possível confirmar votos históricos com data de referência.";
    }
    conferirVotosHistoricos(voto);
    const rota = server.toolProfile === "openai-app" ? "No catálogo completo, use" : "Use";
    return inicio + ` Há votos históricos de ${voto.referencePeriod}. ` +
      (meta.possivelDesatualizacao ? "A cópia pode estar desatualizada. " : "") +
      `${rota} senado_ecidadania_consultas_votos com materia="${id}". O arquivo não confirma autoria, situação ou placar atual.`;
  }

  // G1. senado_ecidadania_listar_consultas
  server.tool(
    "senado_ecidadania_listar_consultas",
    "Comece por esta lista do acervo antes de consultar detalhes individuais. Lista consultas públicas do e-Cidadania (acervo ou amostra de destaques com situação individual desconhecida), em que cidadãos votam sim/não. Retorna `{ total, count, pagina, aviso?, consultas }` (`total` = consultas no status pedido), cada consulta com `id`, `materia`, `ementa`, `votosSim`/`votosNao`/`totalVotos`, `percentualSim`/`percentualNao`, `status` e `url`. Campos ausentes ficam nulos. Quando a matéria sai de tramitação ela passa a `encerrada` (o conjunto `encerrada`/`todas` cresce com o tempo). Consultas encerradas antes da 1ª ingestão não são capturadas. Aceita `limite` (padrão 20). Para o detalhe de uma consulta chame `senado_ecidadania_obter_consulta` com o `id`; para recortes analíticos (volume de votos, consenso ou polarização) use `senado_ecidadania_consultas_analise`. Percentuais com uma casa decimal ou nulos sem base de cálculo. Lida da cópia diária do dataset do projeto: cada item diz de onde e de quando veio cada bloco (`origemResumo`/`coletadoEmResumo`, `origemDetalhe`/`coletadoEmDetalhe`; `corpus` = banco do projeto, para o que a cópia ainda não tem).",
    {
      status: z.enum(["aberta", "encerrada", "todas"]).optional().default("aberta").describe("Filtrar por status (padrão: aberta). encerrada lista consultas cuja matéria saiu de tramitação desde a ingestão (cresce com o tempo); fechadas antes da 1ª carga não são capturadas."),
      limite: z.number().int().min(1).max(100).optional().default(20).describe("Número máximo de resultados"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página de resultados"),
    },
    async (params) => {
      try {
        const status = params.status ?? "aberta";
        const limite = params.limite ?? 20;
        const offset = ((params.pagina ?? 1) - 1) * limite;
        const { items, meta, total } = await consultasOuCorpus({ status, limite, offset });
        const filtered = total !== undefined || status === "todas" || (meta.fonte === "ao-vivo" && status === "aberta") ? items : items.filter(c => c.status === status);
        const out = total !== undefined ? items : filtered.slice(offset, offset + limite);
        out.forEach(conferirVotos);
        const pagina = cabecalhoDaLista(meta, total ?? filtered.length, out.length, limite, params.pagina ?? 1, "consultas");
        if (out.some(c => !comPercentuais(c) || c.status == null))
          avisoAdicional(pagina, "Situação e contagens desconhecidas ficam nulas. Percentuais exigem total positivo.");
        return resultWithProvenance(
          { ...pagina, consultas: tagUntrustedList("consultas", out as unknown as Record<string, unknown>[]), meta },
          provenanceDasConsultas(provLista("/principalmateria", "consultas", meta)),
        );
      } catch (e) { return ecidadaniaError(e); }
    },
  );

  // G2. senado_ecidadania_obter_consulta
  server.tool(
    "senado_ecidadania_obter_consulta",
    "Use o id de senado_ecidadania_listar_consultas ou senado_ecidadania_consultas_analise. Ideias e eventos têm chaves próprias. Retorna matéria, ementa, autor, URL, status, votosSim, votosNao, totalVotos e percentuais com uma casa ou nulos sem base. O portal não informa abertura, encerramento, comissão, link da matéria, comentários ou relator. Para relatoria, use senado_obter_materia com codigoMateria igual ao id. A consulta vem do acervo ou, se ausente, do portal ao vivo. Confira origemResumo, coletadoEmResumo, origemDetalhe e coletadoEmDetalhe. serieVotos guarda até 60 mudanças recentes do placar. Veja avisoSeries. Em materiasOficiais confira casa, codigo, situacao e autores. Separe iniciativa de autoria do texto e códigos do Senado e da Câmara.",
    { id: z.number().int().positive().describe("Use o id da consulta pública da lista de consultas.") },
    async (params) => {
      try {
        // D3: a consulta da camada 3, com a série de votos; fora dela, a leitura ao vivo de antes.
        const [c3, oficiais] = await Promise.all([
          consultaInteiraDaC3(db, params.id, corpusStaleMaxMin()),
          materiasOficiaisDaC3(db, "consultas", params.id),
        ]);
        if ("linha" in c3) {
          const detalhe = { ...consultaDetalheDaC3(c3.linha, c3.serie), ...campoDasMateriasOficiais(oficiais) };
          const avisos = [
            !c3.linha.origemDetalhe && "Detalhe parcial. A cópia diária contém apenas o resumo desta consulta.",
            c3.meta.possivelDesatualizacao && "A cópia diária pode estar desatualizada.",
          ].filter(Boolean);
          if (avisos.length) Object.assign(detalhe, { avisoDetalhe: avisos.join(" ") });
          return resultWithProvenance(
            tagUntrustedFields("consultas", detalhe),
            provenanceComVinculos(provenanceDasConsultas(provenanceDoItemC3(c3.linha.url, `consulta=${params.id}`, c3.linha, {
              Resumo: ["materia", "ementa", "votosSim", "votosNao", "totalVotos", "percentualSim", "percentualNao"],
              Detalhe: ["autor"],
            }, c3.meta.lastScrapedAt)), oficiais),
          );
        }
        const leitura = await cachedFetchWithMeta("ecidadania_consulta_v2", { id: params.id, via: viaDoPortal() }, CACHE_ON_DEMAND, () =>
          obterConsultaInternal(params.id),
        ).catch(async (erro: unknown) => {
          const dica = await orientarConsulta(params.id, c3.motivo).catch(() => undefined);
          return errorFrom(erro, "Erro ao acessar e-Cidadania", "", dica);
        });
        if ("isError" in leitura) return leitura;
        const { value: r, fetchedAt } = leitura;
        const detalhe = {
          ...buildConsultaDetalheResult(r as Record<string, unknown>), ...campoDasMateriasOficiais(oficiais),
          origemResumo: "ao-vivo", coletadoEmResumo: fetchedAt,
          origemDetalhe: "ao-vivo", coletadoEmDetalhe: fetchedAt,
          avisoColeta: "Os votos vêm da página da consulta. A lista e o ranking podem ter outra coleta. Compare as datas antes de comparar os valores.",
        };
        // Só gravar após validar a apuração, sem substituir o registro por leitura incompleta.
        if (r.status && r.totalVotos != null) writeDetalheThrough(db, ctx, "consultas", params.id, r);
        return resultWithProvenance(
          tagUntrustedFields("consultas", detalhe),
          provenanceComVinculos(provenanceDasConsultas(provDetalhe(r, `/visualizacaomateria?id=${params.id}`, `consulta=${params.id}`, fetchedAt)), oficiais),
        );
      } catch (e) { return ecidadaniaError(e); }
    },
  );

  // G3. senado_ecidadania_consultas_analise (modo: consenso | polarizada | volume)
  server.tool(
    "senado_ecidadania_consultas_analise",
    "Analisa as consultas públicas disponíveis no e-Cidadania. Sem acervo, cobre apenas os destaques indicados na resposta. Para as mais votadas use `modo=volume` (total de votos decrescente, desempate por id crescente). " +
      "`consenso` → consultas com alta concentração de votos numa direção, ordenadas da maior para a menor concentração; usa `percentualMinimo` (padrão 85%). " +
      "`polarizada` → consultas com votação equilibrada (~50/50), ordenadas da menor para a maior diferença sim/não; usa `margemPolarizacao` (padrão 15 pontos). " +
      "Analisa por padrão consultas `aberta` (opinião pública atual). Quando a matéria sai de tramitação a consulta passa a `encerrada`, então `status: \"encerrada\"`/`\"todas\"` cobrem o conjunto que foi encerrado desde a ingestão (cresce com o tempo); fechadas antes da 1ª carga não são capturadas. " +
      "Todos os modos aceitam `minimoVotos` (padrão 0 em volume e 1000 nos demais), `limite` (padrão 10) e `pagina`. Retorna `{ modo, criterio, total, count, pagina, aviso?, consultas }` — `total` é quantas consultas atendem ao critério. " +
      "A análise exige a métrica solicitada. Nos destaques, abertas são candidatas sem confirmação individual. O ranking atual não oferece recorte histórico por UF. " +
      "Para o detalhe de uma consulta use `senado_ecidadania_obter_consulta`.",
    {
      modo: z.enum(["consenso", "polarizada", "volume"]).optional().default("consenso").describe("volume (mais votadas), consenso (alta concordância) ou polarizada (~50/50)"),
      status: z.enum(["aberta", "encerrada", "todas"]).optional().default("aberta").describe("Recorte do conjunto (padrão: aberta = opinião atual). encerrada cobre consultas que saíram de tramitação desde a ingestão (cresce com o tempo); fechadas antes da 1ª carga não são capturadas."),
      percentualMinimo: z.number().int().min(50).max(100).optional().default(85).describe("Modo consenso: percentual mínimo numa direção"),
      margemPolarizacao: z.number().int().min(0).max(50).optional().default(15).describe("Modo polarizada: considera polarizado se diferença ≤ este percentual"),
      minimoVotos: z.number().int().min(0).optional().describe("Mínimo de votos. Padrão 0 em volume e 1000 nos demais modos"),
      limite: z.number().int().min(1).max(50).optional().default(10).describe("Número máximo de resultados"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página de resultados"),
    },
    async (params) => {
      try {
        const modo = params.modo ?? "consenso";
        const statusFiltro = params.status ?? "aberta";
        const minimoVotos = params.minimoVotos ?? (modo === "volume" ? 0 : 1000);
        const limite = params.limite ?? 10;
        const margem = params.margemPolarizacao ?? 15;
        const percentualMinimo = params.percentualMinimo ?? 85;
        const numPagina = params.pagina ?? 1;
        const criterio = modo === "volume" ? `Total de votos decrescente, desempate por ID crescente, mínimo ${minimoVotos} votos`
          : modo === "polarizada" ? `Diferença sim/não ≤ ${margem} pontos percentuais, mínimo ${minimoVotos} votos, antes de arredondar`
          : `≥${percentualMinimo}% numa direção, mínimo ${minimoVotos} votos, antes de arredondar`;
        const ranking = await rankingConsultasDaC3(db, corpusStaleMaxMin(), {
          modo, status: statusFiltro, minimo: minimoVotos, margem, percentual: percentualMinimo, limite, pagina: numPagina,
        });
        if (ranking?.inconsistente) placarInconsistente("As parcelas do recorte não conferem com o total.");
        async function semProjecao() {
          const { items, meta } = await consultasOuCorpus();
          const all = (items as ConsultaResumo[]).filter(
            (c) => statusFiltro === "todas" || c.status === statusFiltro || (meta.fonte === "ao-vivo" && statusFiltro === "aberta"),
          );
          let filtered: ConsultaResumo[];
          if (modo === "volume") {
            filtered = porVolume(all, minimoVotos);
          } else {
            for (const c of all) {
              if (c.totalVotos != null && c.totalVotos >= minimoVotos) conferirVotos(c);
            }
            const consenso = modo === "consenso";
            const medidos = all.filter(comPercentuais).filter(c => c.totalVotos >= minimoVotos).map(c => ({
              c, parte: consenso ? Math.max(c.votosSim, c.votosNao) : Math.abs(c.votosSim - c.votosNao),
            }));
            filtered = medidos.filter(({ c, parte }) => consenso
              ? 100 * parte >= percentualMinimo * c.totalVotos
              : 100 * parte <= margem * c.totalVotos)
              .sort((a, b) => (consenso ? -1 : 1) * (a.parte / a.c.totalVotos - b.parte / b.c.totalVotos) || b.c.id - a.c.id)
              .map(({ c }) => c);
          }
          return { items: filtered.slice((numPagina - 1) * limite, numPagina * limite),
            total: filtered.length, universo: items.length, meta,
            lacunas: items.filter(c => c.status == null || c.totalVotos == null || (modo !== "volume" && !comPercentuais(c))).length };
        }
        const { items: itens, meta, total, universo, lacunas } = ranking ?? await semProjecao();
        itens.forEach(conferirVotos);
        const pagina = cabecalhoDaLista(meta, total, itens.length, limite, numPagina, "consultas", "ou aperte o critério");
        if (lacunas) avisoAdicional(pagina, `${lacunas} registro(s) com dados incompletos antes dos filtros. O ranking exige a métrica solicitada.`);
        const cobertura = "amostraParcial" in meta && meta.amostraParcial
          ? `Amostra parcial de ${universo} destaques do portal antes dos filtros. O ranking vale apenas para essa amostra.`
          : `Acervo disponível (${meta.fonte}) antes dos filtros, com ${universo} consultas.`;
        return resultWithProvenance(
          { modo, criterio, cobertura, ...pagina, consultas: tagUntrustedList("consultas", itens as unknown as Record<string, unknown>[]), meta },
          provenanceDaAnaliseDeConsultas(provLista("/principalmateria", "consultas", meta)),
        );
      } catch (e) { return ecidadaniaError(e); }
    },
  );

  // G5. senado_ecidadania_listar_ideias
  server.tool(
    "senado_ecidadania_listar_ideias",
    'Lista ideias legislativas do e-Cidadania. Para as propostas mais recentes, envie {"ordenarPor":"data","ordem":"desc","limite":3}. ' +
      'Use ordenarPor="data" para ordenar por dataProposta, o campo de resposta com a data real. Para as mais apoiadas, use ordenarPor="apoios". ' +
      "Sem critério, ordena por ID. Valores ausentes ficam nulos e no fim. Empates usam ID decrescente. Confira ordenacao e aviso, pois comentários estão indisponíveis e pode faltar a data. " +
      "prazoApoios é a data limite dos 20.000 apoios. Se faltar dataProposta, dataCriacaoEstimada pode vir calculada a partir do prazo. " +
      "Filtre por status. Use limite de 1 a 100 e mantenha filtros, ordenação e limite ao mudar pagina. O total vale para o acervo disponível e fica nulo na amostra de destaques. " +
      "A lista traz id, título, apoios, status, url e, quando disponíveis, descrição, autorUf e proposicoes. plConvertido identifica a Sugestão da CDH. Para o detalhe e a linha do tempo use senado_ecidadania_obter_ideia com o id.",
    {
      status: z.enum(["aberta", "encerrada", "convertida", "removida", "todas"]).optional().describe("Aberta inclui Na comissão e Aguardando envio à CDH. Encerrada inclui as sem apoio suficiente e não acatadas. Convertida indica transformação em proposição e removida indica retirada do portal."),
      ordenarPor: z.enum(["apoios", "data", "comentarios"]).optional().describe('Use "data" para ordenar por dataProposta ou "apoios" para ordenar por contagem. "comentarios" não produz ranking.'),
      ordem: z.enum(["asc", "desc"]).optional().describe("Direção do critério escolhido ou do ID. Padrão desc."),
      limite: z.number().int().min(1).max(100).optional().default(20).describe("Ideias por página, de 1 a 100. Padrão 20."),
      pagina: z.number().int().min(1).optional().default(1).describe("Página a partir de 1. Preserve filtros, ordenação e limite."),
    },
    async (params) => {
      try {
        const limite = params.limite ?? 20;
        const offset = ((params.pagina ?? 1) - 1) * limite;
        const status = params.status && params.status !== "todas" ? params.status : undefined;
        const pedido = ordemDasIdeias(params.ordenarPor, params.ordem);
        const c3 = await paginaDeIdeiasDaC3(db, corpusStaleMaxMin(), { status, ordenacao: pedido, limite, offset });
        let arr: IdeiaDaLista[];
        let temValor: boolean;
        let total: number;
        let meta: MetaC3 | Awaited<ReturnType<typeof resolveList>>["meta"];
        if (c3) {
          arr = c3.items;
          temValor = c3.temValor;
          total = c3.total ?? c3.items.length;
          meta = c3.meta;
        } else {
          const r = await resolveList(
            db, "ideias", corpusStaleMaxMin(),
            () => listarIdeiasInternal({ limite: Number.MAX_SAFE_INTEGER }),
            undefined, CORPUS_RESOLVE,
          );
          meta = r.meta;
          arr = r.items as IdeiaDaLista[];
          if (status) arr = arr.filter(i => i.status === status);
          arr = [...arr].sort(ordenarIdeias(pedido).comparar);
          temValor = arr[0]?.[pedido.campo] != null;
          total = arr.length;
          arr = arr.slice(offset, offset + limite);
        }
        // A biblioteca exige retrieved_at. Se faltar a referência da fonte,
        // registrar a leitura desta página sem preencher a data da coleta.
        const prov = provLista("/principalideia", "ideias", meta);
        const ideias = arr.map(ideiaNaLista);
        const num = params.pagina ?? 1;
        const pagina = cabecalhoDaLista(meta, total, ideias.length, limite, num, "ideias");
        const avisos = [pagina.aviso];
        let ordenacao = pedido;
        if (params.ordenarPor === "comentarios") {
          avisos.push("A fonte não publica comentários de ideias. Critério sem efeito, lista em ID decrescente.");
        } else if (pedido.campo !== "id" && total && !temValor) {
          ordenacao = ordemDasIdeias();
          avisos.push(`Sem ${pedido.campo} neste recorte. Critério sem efeito, lista em ID decrescente.`);
        } else if (pedido.campo !== "id") {
          avisos.push(`Ordem por ${pedido.campo}. Valores ausentes ficam no fim e empates seguem ID decrescente.`);
        }
        if (ideias.some(i => i.apoios == null || i.status == null)) avisos.push("Apoios ou situações ausentes ficam nulos.");
        if (meta.possivelDesatualizacao) avisos.push("A cópia do acervo pode estar desatualizada.");
        const aviso = avisos.filter(Boolean).join(" ");
        return resultWithProvenance(
          {
            ...pagina,
            ordenacao: ordenacao.campo === "id" ? ordenacao : { ...ordenacao, desempate: { campo: "id", ordem: "desc" } },
            ...(aviso ? { aviso } : {}),
            ideias: tagUntrustedList("ideias", ideias as unknown as Record<string, unknown>[]),
            avisoDatas: avisoDatasDaLista(meta),
            meta: { ...meta, respostaGeradaEm: new Date().toISOString() },
          },
          provenanceDasIdeias(prov, ideias),
        );
      } catch (e) { return ecidadaniaError(e); }
    },
  );

  // G6. senado_ecidadania_obter_ideia
  server.tool(
    "senado_ecidadania_obter_ideia",
    "Use o id de senado_ecidadania_listar_ideias. O detalhe do e-Cidadania informa título, descrição, autor abreviado, apoios, status e URL. Confira origemStatus (categoria do portal ou inferência da linha do tempo). Use dataProposta para a proposta e prazoApoios para o limite dos 20.000 apoios. dataCriacaoEstimada é estimativa. A linhaDoTempo começa pelo evento mais recente. Veja meta, sugestao, decisaoCdh, encerramento, oficina, proposicoes e avisos. Comentários, problema e solução ficam nulos. Consulte serieApoios e situacaoNoTempo (portal e corpus, até 60 pontos recentes por série). Confira avisoSeries, origemResumo, coletadoEmResumo, origemDetalhe e coletadoEmDetalhe. O detalhe pode vir do arquivo, ao vivo ou do corpus parcial (avisoDetalhe). Em materiasOficiais confira casa, codigo, situacao e autores. Distinga iniciativa de autoria do texto. O vínculo usa o link publicado. Para SF leve codigo a senado_obter_materia como codigoMateria. Para CD é o id da Câmara.",
    { id: z.number().int().positive().describe("ID da ideia legislativa") },
    async (params) => {
      try {
        // D3: a ideia da camada 3 (detalhe do arquivo, ou do corpus enquanto o arquivo não a leu), com as
        // séries de apoios e de situação. Fora da camada 3 (ideia nova, cópia ausente): a leitura ao vivo.
        const [c3, oficiais] = await Promise.all([
          ideiaInteiraDaC3(db, params.id, corpusStaleMaxMin()),
          materiasOficiaisDaC3(db, "ideias", params.id),
        ]);
        if (c3) {
          // Detalhe que o arquivo ainda não leu (vem do corpus, sem linha do tempo/autor/data da
          // proposta): lido ao vivo, como antes da D3, até o arquivo chegar à ideia. A cópia segue
          // dando título, apoios e séries. Portal fora (ou ideia removida): fica o detalhe do corpus.
          let lida: IdeiaDetalhe | null = null;
          let fetchedAt: string | null = null;
          let avisoDetalhe: string | null = null;
          if (precisaDoDetalheAoVivo(c3.linha)) {
            try {
              const r = await cachedFetchWithMeta("ecidadania_ideia_v2", { id: params.id, via: viaDoPortal() }, CACHE_ON_DEMAND, () => obterIdeiaInternal(params.id));
              lida = r.value;
              fetchedAt = r.fetchedAt;
            } catch (e) {
              avisoDetalhe = `a leitura ao vivo do detalhe falhou (${e instanceof Error ? e.message.slice(0, 160) : String(e)}); o detalhe vem do corpus, sem linha do tempo, autor e data da proposta.`;
            }
          }
          const j = juntarDetalhe(c3.detalhe, c3.linha, lida, fetchedAt);
          const base = montarDetalheDaIdeia(params.id, j.detalhe, c3.linha.status);
          if (lida && base.apoios != null && base.status) writeDetalheThrough(db, ctx, "ideias", params.id, base);
          const detalhe = {
            ...base,
            url: c3.linha.url,
            ...j.origens,
            ...seriesDaIdeia(c3.serieApoios, c3.situacoes),
            ...(avisoDetalhe ? { avisoDetalhe } : {}),
            ...campoDasMateriasOficiais(oficiais),
            avisoCamada3: c3.meta.possivelDesatualizacao
              ? "A cópia pode estar desatualizada. " + AVISO_CAMADA3 : AVISO_CAMADA3,
          };
          // Se o resumo não traz o valor, juntarDetalhe pode obtê-lo da página.
          // A contagem também pode vir do encerramento. Zero publicado é um valor.
          const resumo = [
            ...(!lida || c3.linha.titulo != null ? ["titulo"] : []),
            ...(c3.linha.apoios != null || base.apoios == null ? ["apoios"] : []),
          ];
          const prov = provenanceDoItemC3(c3.linha.url, `ideia=${params.id}`, j.origens, {
            ...(resumo.length ? { Resumo: resumo } : {}),
            Detalhe: Object.keys(base).filter((k) => !resumo.includes(k) && k !== "status" && k !== "origemStatus"),
          }, c3.meta.lastScrapedAt);
          const notas = [
            ...(base.dataCriacaoEstimada != null ? [NOTA_DERIVACAO_DATA_ESTIMADA] : []),
            ...(c3.linha.status ? [] : [NOTA_DERIVACAO_STATUS_IDEIA]),
          ];
          return resultWithProvenance(tagUntrustedFields("ideias", detalhe), provenanceComVinculos(notas.length ? derivado(prov, notas.join(" ")) : prov, oficiais));
        }
        // v2: a chave muda com o formato — o L1 guardaria a leitura do leitor antigo.
        const { value: lida, fetchedAt, fromCache } = await cachedFetchWithMeta("ecidadania_ideia_v2", { id: params.id, via: viaDoPortal() }, CACHE_ON_DEMAND, () =>
          obterIdeiaInternal(params.id),
        );
        // A situação é a categoria do portal guardada no corpus (bucket da listagem), lida a cada chamada.
        const doCorpus = await readCurrentStatus(db, "ideias", params.id);
        const detalhe = montarDetalheDaIdeia(params.id, lida, doCorpus?.status ?? null);
        if (detalhe.apoios != null && detalhe.status) writeDetalheThrough(db, ctx, "ideias", params.id, detalhe);
        return resultWithProvenance(
          tagUntrustedFields("ideias", { ...detalhe, ...campoDasMateriasOficiais(oficiais) }),
          provenanceComVinculos(provenanceDaIdeia(
            provDetalhe(detalhe, `/visualizacaoideia?id=${params.id}`, `ideia=${params.id}`, fetchedAt),
            detalhe,
            doCorpus,
            { fetchedAt, fromCache },
          ), oficiais),
        );
      } catch (e) { return ecidadaniaError(e); }
    },
  );

  type EventoDaLista = Omit<EventoResumo, "pauta" | "convidados"> & OrigensDoBloco & {
    statusLidoEm?: string;
    comissaoLidaEm?: string;
    situacaoNaoConfirmada?: boolean;
  };
  type Atualizacao = {
    novos: number; semConfirmacao: number; foraDoLimite: number; falhou: boolean; listagemEm?: string;
    paginasLidas: number; maiorPaginaIndicada: number; repetidos: number; parcial: boolean; falhaPagina?: number;
  };

  /** Cada página consultada tem origem e hora próprias. Nunca seguir um URL recebido no HTML. */
  async function comoEstaAgora(
    eventos: EventoDaLista[], status?: string, comissao?: string,
  ): Promise<{ eventos: EventoDaLista[]; fontes: FieldSource[]; atualizacao: Atualizacao; repetir?: boolean }> {
    // O cliente só deve repetir se houve falha transitória. Uma recusa ou
    // o teto de detalhes não se resolve com outra chamada idêntica.
    let transitoria = false, recusa = false;
    function registrarFalha(erro: unknown) {
      if (erro instanceof Error && "retryable" in erro && erro.retryable === true) transitoria = true;
      else recusa = true;
    }
    const atualizacao: Atualizacao = {
      novos: 0, semConfirmacao: 0, foraDoLimite: 0, falhou: false,
      paginasLidas: 0, maiorPaginaIndicada: 0, repetidos: 0, parcial: false,
    };
    const noRecorte = (e: EventoDaLista) => !comissao || daComissao(e.comissao, comissao);
    function incerto(e: EventoDaLista) {
      atualizacao.semConfirmacao++;
      return { ...e, situacaoNaoConfirmada: true };
    }
    const listados = new Map<number, EventoListingItem & { lidoEm: string }>();
    const unidos = new Map(eventos.map(e => [e.id, e]));
    const fields = ["status", "data", "hora"];
    const fontes: FieldSource[] = [];
    const via = viaDoPortal();
    for (let p = 1; p <= TETO_LISTAGEM; p++) {
      let leitura;
      try {
        leitura = await cachedFetchWithMeta("ecidadania_eventos_listagem_v4", { pagina: p, via }, CACHE_ON_DEMAND, () => lerSituacoesDeAgora(p));
      } catch (e) {
        if (p === 1 && status === "em andamento") {
          if (e instanceof Error && "retryable" in e && e.retryable === false && !("hint" in e)) {
            throw ecidadaniaFetchError(e.message, false, "fonte",
              "A página 1 do portal está indisponível. Informe que os eventos em andamento ficaram sem confirmação.");
          }
          throw e;
        }
        registrarFalha(e);
        atualizacao.falhaPagina = p;
        atualizacao.falhou = p === 1;
        if (p === 1) {
          atualizacao.parcial = true;
          return { eventos: eventos.filter(noRecorte).map(e => eventoEmAberto(e.status) ? incerto(e) : e), fontes: [], atualizacao };
        }
        break;
      }
      const { value, fetchedAt } = leitura;
      atualizacao.listagemEm ??= fetchedAt;
      atualizacao.paginasLidas++;
      atualizacao.maiorPaginaIndicada = Math.max(atualizacao.maiorPaginaIndicada, value.maiorPagina);
      const antes = atualizacao.novos;
      for (const e of value.itens) {
        if (listados.has(e.id)) {
          atualizacao.repetidos++;
          continue; // A primeira ocorrência prevalece se o portal mudou entre as leituras.
        }
        listados.set(e.id, { ...e, lidoEm: fetchedAt });
        const copia = unidos.get(e.id);
        if (copia) {
          if (e.comissao && e.comissao !== copia.comissao) unidos.set(e.id, { ...copia, comissao: e.comissao, comissaoLidaEm: fetchedAt });
          continue;
        }
        const novo: EventoDaLista = {
          id: e.id, titulo: e.titulo, comissao: e.comissao, status: e.status, data: e.data, hora: e.hora,
          url: ECIDADANIA_BASE + "/visualizacaoaudiencia?id=" + e.id,
          origemResumo: "ao-vivo", coletadoEmResumo: fetchedAt,
          comentarios: null, local: null, descricao: null, comissaoNomeCompleto: null, videoUrl: null,
        };
        if (noRecorte(novo)) {
          unidos.set(e.id, novo);
          atualizacao.novos++;
        }
      }
      fontes.push({
        fields: [...fields, "comissao", ...(atualizacao.novos > antes ? ["id", "titulo", "url"] : [])],
        source_url: provenanceEcidadania(caminhoDaListagem(p)).source_url,
        dataset_id: "eventos", ...leituraDoCache(leitura),
      });
      if (p >= atualizacao.maiorPaginaIndicada) break;
    }
    atualizacao.parcial = atualizacao.repetidos > 0 || atualizacao.paginasLidas < atualizacao.maiorPaginaIndicada;
    const recorte = [...unidos.values()].filter(noRecorte);
    // Priorizar o estado pedido dentro da comissão. Um ID fixo desempata o orçamento
    // independentemente da ordem da projeção e da página de resposta.
    const pendentes = recorte.filter(e => {
      const atual = listados.get(e.id);
      return atual ? !atual.status || precisaDaPagina(e, atual) : eventoEmAberto(e.status);
    }).sort((a, b) => Number(b.status === status) - Number(a.status === status) || a.id - b.id);
    atualizacao.foraDoLimite = Math.max(0, pendentes.length - TETO_PAGINAS_DE_EVENTO);
    const paginas = new Map<number, { value: EventoDeAgora; fetchedAt: string; fromCache: boolean }>();
    await Promise.all(pendentes.slice(0, TETO_PAGINAS_DE_EVENTO).map(async e => {
      try {
        const p = await cachedFetchWithMeta("ecidadania_evento_de_agora_v2", { id: e.id, via }, CACHE_ON_DEMAND, () => lerEventoDeAgora(e.id));
        paginas.set(e.id, p);
      } catch (erro) { registrarFalha(erro); }
    }));
    const lidos = recorte.map(e => {
      const listado = listados.get(e.id);
      const pagina = paginas.get(e.id);
      // As chaves expiram em instantes distintos. Um detalhe anterior não pode
      // reverter a situação mais nova nem atribuir a ela o horário antigo.
      if (pagina && listado && pagina.fetchedAt < listado.lidoEm) {
        if (!listado.status) return incerto(e);
        return { ...e, status: listado.status, data: listado.data, hora: listado.hora, statusLidoEm: listado.lidoEm };
      }
      if (pagina?.value.status && !(pagina.value.status === EVENTO_REMOVIDO && listado)) {
        const { status, data, hora } = pagina.value;
        fontes.push({
          fields: status === EVENTO_REMOVIDO ? ["status"] : fields,
          source_url: provenanceEcidadania(`/visualizacaoaudiencia?id=${e.id}`).source_url,
          dataset_id: `evento=${e.id}`, ...leituraDoCache(pagina),
        });
        return { ...e, ...(status === EVENTO_REMOVIDO ? { status } : { status, data, hora }), statusLidoEm: pagina.fetchedAt };
      }
      if (!listado) return eventoEmAberto(e.status) ? incerto(e) : e;
      if (!listado.status || precisaDaPagina(e, listado)) return incerto(e);
      const { status, data, hora } = comoNaListagem(e, listado);
      return { ...e, status, data, hora, statusLidoEm: listado.lidoEm };
    });
    return { eventos: lidos, fontes, atualizacao, repetir: transitoria && !recusa };
  }

  function lerDetalheDoEvento(id: number) {
    return cachedFetchWithMeta("ecidadania_evento_v2", { id, via: viaDoPortal() }, CACHE_ON_DEMAND, () => obterEventoInternal(id));
  }

  /** O evento em aberto inteiro, da página dele, agora; `"removido"` se ela não existe mais; null se não deu leitura. */
  async function paginaDoEventoAgora(id: number) {
    try {
      const lida = await lerDetalheDoEvento(id);
      return lida.value.titulo && lida.value.status ? lida : null;
    } catch (e) {
      return ehPaginaRemovida(e) ? "removido" as const : null;
    }
  }

  // G7. senado_ecidadania_listar_eventos
  server.tool(
    "senado_ecidadania_listar_eventos",
    "Lista eventos interativos do e-Cidadania (audiências públicas, sabatinas, lives) — acervo disponível ou amostra de destaques quando a cópia está indisponível. Retorna `{ total, count, pagina, aviso?, eventos }` (`total` = eventos filtrados no acervo ou nulo na amostra), cada evento com `id`, `titulo`, `data`, `hora`, `comissao` (sigla), `comentarios`, `status` (`sem data prevista`/`agendado`/`em andamento`/`encerrado`/`cancelado`/`suspenso`, as palavras do portal, ou `removido` = retirado do portal, com os últimos dados conhecidos) e `url`; aceita filtro por `status` (\"o que está acontecendo agora\" = `em andamento`), por `comissao` (sigla inteira, inclusive em lista conjunta, sem distinguir maiúsculas de minúsculas). Empates em data ou comentários usam ID crescente. Aceita `limite` (padrão 20) e `pagina`. Para um ranking dos mais comentados, ordene por comentários (`ordenarPor: \"comentarios\"`, `ordem: \"desc\"`). Para o detalhe completo de um evento use `senado_ecidadania_obter_evento`. A cópia diária é complementada por ID com até duas páginas do portal e até dez detalhes após o filtro de comissão. Confira em `atualizacao` as páginas lidas, falhas e limites. Os totais valem para o recorte disponível. A busca por eventos em andamento inclui apenas confirmações. Confira `aviso` e `situacaoNaoConfirmada`. Cada bloco informa a origem e a coleta disponíveis, como `origemResumo` e `coletadoEmComentarios`. A leitura da situação tem hora própria em `statusLidoEm` e uma correção da comissão em `comissaoLidaEm`. Em `sem data prevista`, a `data`, quando vem, é a que a página do evento ainda mostra, não um dia marcado.",
    {
      status: z.enum([...SITUACOES_DO_EVENTO, EVENTO_REMOVIDO, "todos"]).optional().describe("Filtrar por status, nas palavras do portal (`removido` = retirado do portal). Para o que ainda vai acontecer, some `agendado`, `sem data prevista` e `suspenso`"),
      comissao: z.string().trim().min(1).optional().describe("Sigla integral da comissão, inclusive em lista conjunta"),
      ordenarPor: z.enum(["data", "comentarios"]).optional().describe("Ordenar por data ou número de comentários"),
      ordem: z.enum(["asc", "desc"]).optional().default("desc").describe("Ordem (padrão desc)"),
      limite: z.number().int().min(1).max(100).optional().default(20).describe("Número máximo de resultados"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página de resultados"),
    },
    async (params) => {
      try {
        const limite = params.limite ?? 20;
        const ordem = params.ordem ?? "desc";
        const c3 = await eventosDaC3(db, corpusStaleMaxMin());
        const { items, meta } = c3 ?? await resolveList(
          db, "eventos", corpusStaleMaxMin(),
          () => listarEventosInternal({ limite: Number.MAX_SAFE_INTEGER }),
          undefined, CORPUS_RESOLVE,
        );
        // A hora dos destaques é a da resposta REST, independente da página de detalhe.
        const destaques = (e: EventoDaLista): EventoDaLista => ({
          ...e, origemResumo: "ao-vivo", coletadoEmResumo: meta.lastScrapedAt,
          ...(e.status && meta.lastScrapedAt ? { statusLidoEm: meta.lastScrapedAt } : { situacaoNaoConfirmada: true }),
          ...(e.comentarios != null ? { origemComentarios: "ao-vivo", coletadoEmComentarios: meta.lastScrapedAt } : {}),
        });
        const { eventos: atuais, fontes: fontesDeAgora, atualizacao, repetir } = meta.fonte === "ao-vivo"
          ? { eventos: (items as EventoDaLista[]).filter(e => !params.comissao || daComissao(e.comissao, params.comissao)).map(destaques),
              fontes: [] as FieldSource[], atualizacao: null, repetir: false }
          : await comoEstaAgora(items, params.status, params.comissao);
        let eventos = atuais.filter((e) => {
          if (params.status === "em andamento" && e.situacaoNaoConfirmada) return false;
          return !params.status || params.status === "todos" || e.status === params.status;
        });
        if (params.status === "em andamento" && !eventos.length && (atualizacao?.falhaPagina || atualizacao?.semConfirmacao)) {
          const motivo = [
            atualizacao.falhaPagina && `A leitura da página ${atualizacao.falhaPagina} do portal falhou.`,
            atualizacao.semConfirmacao && `Eventos sem confirmação de situação — ${atualizacao.semConfirmacao}.`,
            atualizacao.foraDoLimite && `${atualizacao.foraDoLimite} fora do limite de ${TETO_PAGINAS_DE_EVENTO} páginas individuais.`,
          ].filter(Boolean).join(" ");
          throw ecidadaniaFetchError(
            motivo + " Não foi possível confirmar se há eventos em andamento", !!repetir, "fonte",
            repetir ? undefined : "Informe que a cobertura é parcial. Consulte uma comissão específica ou o detalhe do evento se souber o código.",
          );
        }
        if (params.ordenarPor === "comentarios") {
          eventos.sort((a, b) => compararContagem(a.comentarios, b.comentarios, ordem === "asc") || a.id - b.id);
        } else if (params.ordenarPor === "data") {
          eventos.sort((a, b) => {
            const da = a.data || "", dbb = b.data || "";
            return (ordem === "asc" ? da.localeCompare(dbb) : dbb.localeCompare(da)) || a.id - b.id;
          });
        }
        const numPagina = params.pagina ?? 1;
        const totalEventos = eventos.length;
        eventos = eventos.slice((numPagina - 1) * limite, numPagina * limite);
        const pagina = cabecalhoDaLista(meta, totalEventos, eventos.length, limite, numPagina, "eventos", "ou filtre por `status`/`comissao`");
        if (!atualizacao && params.status && params.status !== "todos") {
          const incertos = atuais.filter(e => e.status == null).length;
          if (incertos) avisoAdicional(pagina, incertos === 1
            ? "1 destaque sem situação confirmada ficou fora do filtro de status."
            : `${incertos} destaques sem situação confirmada ficaram fora do filtro de status.`);
        }
        if (atualizacao?.falhou) avisoAdicional(pagina, "A leitura da listagem do portal falhou. Apenas a cópia está disponível e pode haver eventos novos.");
        if (atualizacao?.parcial && !atualizacao.falhou) {
          const falha = atualizacao.falhaPagina ? ` A leitura da página ${atualizacao.falhaPagina} falhou.` : "";
          const repetidos = atualizacao.repetidos ? ` IDs repetidos na listagem: ${atualizacao.repetidos}.` : "";
          avisoAdicional(pagina, `Atualização parcial. Páginas lidas no portal: ${atualizacao.paginasLidas}. Maior página indicada: ${atualizacao.maiorPaginaIndicada}.${falha}${repetidos} Pode haver outros eventos.`);
        }
        if (atualizacao?.novos) avisoAdicional(pagina, `${atualizacao.novos} evento(s) da listagem do portal ainda fora da cópia no recorte da comissão. Contagem de comentários indisponível para eles.`);
        if (atualizacao?.semConfirmacao) avisoAdicional(pagina, `${atualizacao.semConfirmacao} evento(s) sem confirmação de situação antes do filtro de status. Os totais refletem os dados disponíveis. A busca em andamento só inclui confirmações.`);
        if (atualizacao?.foraDoLimite) avisoAdicional(pagina, `${atualizacao.foraDoLimite} fora do limite de ${TETO_PAGINAS_DE_EVENTO} páginas individuais.`);
        if (meta.possivelDesatualizacao) avisoAdicional(pagina, "A cópia do acervo pode estar desatualizada.");
        if (eventos.some(e => e.comentarios == null || e.status == null))
          avisoAdicional(pagina, "Situações ou comentários ausentes ficam nulos. Contagens desconhecidas ficam ao fim da ordenação por comentários.");
        // A lista pode misturar coletas de várias idades. Conservar o instante mais
        // antigo da página devolvida, além do horário de cada bloco de cada item.
        const coletas = eventos.flatMap(e => [e.coletadoEmResumo, e.coletadoEmComentarios, e.coletadoEmDetalhe])
          .filter((em): em is string => !!em && Number.isFinite(Date.parse(em)));
        if (coletas.length) {
          const inicio = coletas.reduce((a, b) => Date.parse(a) <= Date.parse(b) ? a : b);
          fontesDeAgora.unshift(subFonteDoCorpus(meta.fonte === "ao-vivo" ? "/restcolecaomaisaudiencia" : "/principalaudiencia",
            "eventos", { lastScrapedAt: inicio }, ["eventos"]));
        }
        const compactos = eventos.map((e) => ({
          id: e.id,
          titulo: e.titulo,
          data: e.data,
          hora: e.hora,
          comissao: e.comissao,
          comentarios: e.comentarios,
          status: e.status,
          ...(e.situacaoNaoConfirmada ? { situacaoNaoConfirmada: true } : {}),
          ...(e.statusLidoEm ? { statusLidoEm: e.statusLidoEm } : {}),
          ...(e.comissaoLidaEm ? { comissaoLidaEm: e.comissaoLidaEm } : {}),
          url: e.url,
          ...origensDa(e),
        }));
        return resultWithProvenance(
          { ...pagina, ...(atualizacao ? { atualizacao } : {}), eventos: tagUntrustedList("eventos", compactos as unknown as Record<string, unknown>[]), meta },
          comMaisFontes(provLista(meta.fonte === "ao-vivo" ? "/restcolecaomaisaudiencia" : "/principalaudiencia", "eventos", meta), fontesDeAgora),
        );
      } catch (e) { return ecidadaniaError(e); }
    },
  );

  // G9. senado_ecidadania_obter_evento
  server.tool(
    "senado_ecidadania_obter_evento",
    "Obtém o detalhe completo de um evento interativo do e-Cidadania (audiência, sabatina, live). Retorna um objeto com `id`, `titulo`, `descricao`, `data`, `hora`, `comissao` e `comissaoNomeCompleto`, `local`, `status` (`sem data prevista`/`agendado`/`em andamento`/`encerrado`/`cancelado`/`suspenso`, as palavras do portal, ou `removido` = retirado do portal, com os últimos dados conhecidos), `comentarios`, `url`, mais `pauta` (até 15 itens), `convidados` e `videoUrl` (embed do YouTube quando houver, senão `null`) — campos não preenchidos vêm `null` e `id` inexistente retorna erro. O detalhe combina a cópia diária com a página do evento, quando disponível. Confira `origemResumo`, `origemDetalhe`, `origemComentarios` e os respectivos campos `coletadoEm…`. A situação tem hora própria em `statusLidoEm` e a sigla lida na página em `comissaoLidaEm`. Se vier `situacaoNaoConfirmada`, confira o aviso e compare com a leitura mais recente da lista. Comentários ausentes ficam nulos. Em `sem data prevista`, a `data`, quando vem, é a que a página ainda mostra, não um dia marcado. Obtenha o `id` antes via `senado_ecidadania_listar_eventos`. Para apenas listar/rankear eventos (sem descrição/pauta/convidados) use `senado_ecidadania_listar_eventos`, não esta.",
    { id: z.number().int().positive().describe("Identificador do evento (campo `id` de senado_ecidadania_listar_eventos)") },
    async (params) => {
      try {
        // D3: o evento da camada 3 (pauta e convidados na ordem da página, contagem canônica de
        // comentários); fora dela, a leitura ao vivo de antes.
        const c3 = await eventoInteiroDaC3(db, params.id, corpusStaleMaxMin());
        if (c3) {
          const l = c3.linha;
          // Evento em aberto: a página dele, agora (situação, data, local e convidados ainda mudam).
          const agora = eventoEmAberto(l.status) ? await paginaDoEventoAgora(params.id) : null;
          const removido = agora === "removido";
          const lida = agora === "removido" ? null : agora;
          const lidoEm = removido ? new Date().toISOString() : lida?.fetchedAt;
          const d = lida?.value ?? { ...l, descricao: l.descricao ?? "", pauta: c3.pauta, convidados: c3.convidados };
          // Sem a tag da sigla, o leitor devolve o nome por extenso em comissao.
          const sigla = lida?.value.comissao;
          const usarSigla = lida && sigla && sigla !== lida.value.comissaoNomeCompleto &&
            (!l.coletadoEmResumo || Date.parse(lida.fetchedAt) >= Date.parse(l.coletadoEmResumo));
          const avisos: string[] = [];
          if (!lidoEm) avisos.push(eventoEmAberto(l.status)
            ? "Situação sem confirmação no portal. Os dados são da cópia."
            : "Situação registrada na cópia, sem nova leitura do portal. Confira se a lista tem uma leitura mais recente.");
          if (c3.meta.possivelDesatualizacao) avisos.push("A cópia pode estar desatualizada. Confira a coleta de cada bloco.");
          const detalhe = {
            id: l.id, titulo: l.titulo ?? "", descricao: d.descricao, data: d.data, hora: d.hora,
            comissao: usarSigla ? sigla : l.comissao,
            ...(usarSigla ? { comissaoLidaEm: lida.fetchedAt } : {}),
            comissaoNomeCompleto: d.comissaoNomeCompleto, local: d.local, comentarios: l.comentarios,
            status: removido ? EVENTO_REMOVIDO : lida?.value.status ?? l.status,
            ...(lidoEm ? { statusLidoEm: lidoEm } : { situacaoNaoConfirmada: true }),
            ...(avisos.length ? { aviso: avisos.join(" ") } : {}),
            url: l.url, pauta: d.pauta, convidados: d.convidados, videoUrl: d.videoUrl, documentos: [] as string[],
            ...origensDa(lida ? { ...l, origemDetalhe: "ao-vivo", coletadoEmDetalhe: lida.fetchedAt } : l),
            avisoCamada3: AVISO_CAMADA3,
          };
          return resultWithProvenance(
            tagUntrustedFields("eventos", detalhe),
            comMaisFontes(provenanceDoItemC3(l.url, `evento=${params.id}`, l, {
              Resumo: ["titulo", ...(usarSigla ? [] : ["comissao"]), ...(lidoEm ? [] : ["status"])],
              ...(lida ? {} : { Detalhe: CAMPOS_DA_PAGINA_DO_EVENTO }),
              Comentarios: ["comentarios"],
            }, c3.meta.lastScrapedAt), lidoEm ? [{
              fields: lida ? ["status", ...(usarSigla ? ["comissao"] : []), ...CAMPOS_DA_PAGINA_DO_EVENTO] : ["status"],
              source_url: provenanceEcidadania(`/visualizacaoaudiencia?id=${params.id}`).source_url,
              dataset_id: `evento=${params.id}`,
              ...(lida ? leituraDoCache(lida) : { retrieved_at: lidoEm }),
            }] : []),
          );
        }
        const leitura = await lerDetalheDoEvento(params.id);
        const r = leitura.value;
        if (r.status) writeDetalheThrough(db, ctx, "eventos", params.id, r);
        // A página estática não confirma a contagem carregada por AJAX. Buscar o
        // mesmo ID em todos os destaques já recebidos, sem pedir outra página.
        let comentarios: number | null = null;
        let origem: ReadMeta | undefined;
        const avisos: string[] = [];
        if (!r.status) avisos.push("O portal não informou uma situação reconhecida para o evento.");
        try {
          const { items, meta } = await resolveList(
            db, "eventos", corpusStaleMaxMin(),
            () => listarEventosInternal({ limite: Number.MAX_SAFE_INTEGER }),
            undefined, CORPUS_RESOLVE,
          );
          const item = (items as EventoDaLista[]).find(e => e.id === params.id);
          comentarios = item?.comentarios ?? null;
          if (comentarios !== null) {
            origem = meta.fonte === "ao-vivo" ? meta : { ...meta, lastScrapedAt: item?.coletadoEmComentarios ?? null };
            if (meta.possivelDesatualizacao) avisos.push("A contagem de comentários vem de uma cópia que pode estar desatualizada.");
          } else {
            avisos.push("A contagem de comentários não está disponível para este evento.");
          }
        } catch {
          avisos.push("Não foi possível consultar a contagem de comentários.");
        }
        const detalhe = {
          ...r, comentarios, origemDetalhe: "ao-vivo", coletadoEmDetalhe: leitura.fetchedAt,
          ...(r.status ? { statusLidoEm: leitura.fetchedAt } : { situacaoNaoConfirmada: true }),
          ...(origem ? {
            origemComentarios: origem.fonte === "ao-vivo" ? "ao-vivo" : "corpus",
            coletadoEmComentarios: origem.lastScrapedAt,
          } : {}),
          ...(avisos.length ? { aviso: avisos.join(" ") } : {}),
        };
        return resultWithProvenance(
          tagUntrustedFields("eventos", detalhe),
          provenanceEventoDetalhe(r, params.id, leitura, origem),
        );
      } catch (e) { return ecidadaniaError(e); }
    },
  );

  // G8. senado_ecidadania_sugerir_tema_enquete
  server.tool(
    "senado_ecidadania_sugerir_tema_enquete",
    "Sugere até dez temas para uma enquete mensal. Veja aviso e baseDosTotais por origem. totalAnalisados conta os registros disponíveis após o filtro de situação, totalQualificados conta os que passam nos critérios antes do corte e count indica quantos voltaram. Uma origem pode trazer só destaques ou ficar indisponível (contagens nulas, seleção parcial). Ordena por votos nas consultas e apoios nas ideias. Em empate vêm consultas por ID crescente, depois ideias por ID decrescente. Por padrão exige 500 participações e considera abertas, incluindo destaques de consultas com situação individual desconhecida. Para consultas, exige percentuais calculáveis. Evita diferença inferior a 20 pontos ou concentração acima de 85%. O índice polarizacao é 100 menos a diferença absoluta entre SIM e NÃO. Confira tipo e id juntos em sugestoes. Use senado_ecidadania_obter_consulta para consulta e senado_ecidadania_obter_ideia para ideia. Compare a coleta do resumo com a do detalhe.",
    {
      criterios: z.object({
        evitarPolarizacao: z.boolean().optional().default(true).describe("Exclui consultas com diferença inferior a 20 pontos percentuais"),
        evitarConsenso: z.boolean().optional().default(true).describe("Exclui consultas com mais de 85% em um dos lados"),
        minimoParticipacao: z.number().int().min(0).optional().default(500).describe("Mínimo de votos/apoios"),
        apenasEmTramitacao: z.boolean().optional().default(true).describe("Apenas abertas, com a ressalva dos destaques de consultas"),
      }).optional().describe("Critérios de seleção do tema (polarização, consenso, participação mínima, tramitação)"),
    },
    async (params) => {
      try {
        const criterios = params.criterios || {
          evitarPolarizacao: true, evitarConsenso: true,
          minimoParticipacao: 500, apenasEmTramitacao: true,
        };

        const apenasEmTramitacao = criterios.apenasEmTramitacao ?? true;
        const minimo = criterios.minimoParticipacao ?? 500;
        // As dez primeiras ideias da projeção bastam mesmo com empates.
        const leituraConsultas = lerParaEnquete(() => consultasOuCorpus(undefined, true));
        const [cRes, iRes] = await Promise.all([
          leituraConsultas,
          lerParaEnquete(async () => {
            const c3 = await ideiasParaEnqueteDaC3(db, corpusStaleMaxMin(), { apenasAbertas: apenasEmTramitacao, minimo, topo: 10 });
            if (c3) return { c3, meta: c3.meta, itens: c3.topo };
            // Sem a projeção, evite materializar os dois corpora em paralelo.
            // Sem banco, as duas leituras de destaques continuam simultâneas.
            if (db) await leituraConsultas;
            const { items, meta } = await resolveList(
              db, "ideias", corpusStaleMaxMin(), () => listarIdeiasInternal({ limite: Number.MAX_SAFE_INTEGER }),
              undefined, { ...CORPUS_RESOLVE, comOrigemResumo: true },
            );
            const itens = (items as IdeiaResumo[]).filter(i => !apenasEmTramitacao || i.status === "aberta");
            return { c3: null, meta, itens };
          }),
        ]);
        if (cRes.falha && iRes.falha) throw cRes.falha.erro;
        const cMeta = cRes.dados?.meta ?? null;
        const iMeta = iRes.dados?.meta ?? null;
        if (cRes.dados?.meta.fonte === "ao-vivo") conferirDestaques(cRes.dados.items);
        if (iRes.dados?.meta.fonte === "ao-vivo") conferirDestaques(iRes.dados.itens);
        const consultas = (cRes.dados?.items ?? []).filter(c =>
          !apenasEmTramitacao || c.status === "aberta" || (c.status == null && cMeta?.fonte === "ao-vivo"));
        const ideias = iRes.dados?.itens ?? [];
        const iC3 = iRes.dados?.c3;
        const ideiasAnalisadas = iC3 ? iC3.analisadas : ideias.length;
        const zerosAmbiguos = minimo === 0 && (iC3 ? iC3.zerosAmbiguos : ideias.some(zeroNoResumoAntigo));

        type Sugestao = {
          tipo: "consulta" | "ideia"; id: number; titulo: string; motivo: string; url: string;
          metricas: { participacao: number; unidade: "votos" | "apoios"; percentualSim?: number; percentualNao?: number; polarizacao?: number };
          materiaRelacionada?: string;
        } & ReturnType<typeof resumoDeEnquete>;
        const sugestoes: Sugestao[] = [];
        let qualificadas = 0;
        // Conte todas as qualificadas, mas retenha só as dez melhores, inclusive sem a projeção.
        // No empate, consultas antes de ideias, consultas por ID crescente e ideias por ID decrescente.
        function posicao(tipo: Sugestao["tipo"], id: number, participacao: number) {
          qualificadas++;
          const pos = sugestoes.findIndex(s => {
            if (participacao !== s.metricas.participacao) return participacao > s.metricas.participacao;
            if (tipo !== s.tipo) return tipo === "consulta";
            return tipo === "consulta" ? id < s.id : id > s.id;
          });
          if (pos < 0) return sugestoes.length < 10 ? sugestoes.length : -1;
          if (sugestoes.length === 10) sugestoes.pop();
          return pos;
        }

        for (const c of consultas) {
          conferirVotos(c);
          if (!comPercentuais(c) || c.votosSim == null || c.votosNao == null || c.totalVotos < minimo) continue;
          // Os cortes são estritos e usam os votos, mesmo se 85,01% aparecer como 85,0%.
          const diferenca = 100 * Math.abs(c.votosSim - c.votosNao);
          if (criterios.evitarPolarizacao && diferenca < 20 * c.totalVotos) continue;
          if (criterios.evitarConsenso && 100 * Math.max(c.votosSim, c.votosNao) > 85 * c.totalVotos) continue;
          const pos = posicao("consulta", c.id, c.totalVotos);
          if (pos < 0) continue;
          const taxas = comPercentuaisDaConsulta(c);
          const polarizacao = diferenca / c.totalVotos;
          let motivo = "Tema com boa participação cidadã";
          if (polarizacao >= 20 && polarizacao <= 40) motivo = "Tema com divisão moderada de opiniões, ideal para debate";
          else if (polarizacao > 40 && polarizacao <= 70) motivo = "Tema com tendência clara mas ainda com debate significativo";
          sugestoes.splice(pos, 0, {
            tipo: "consulta", id: c.id, titulo: sanitizeScrapedText(c.ementa.substring(0, 200)), motivo,
            ...resumoDeEnquete(c, cMeta!),
            metricas: { participacao: c.totalVotos, unidade: "votos", percentualSim: taxas.percentualSim,
              percentualNao: taxas.percentualNao, polarizacao: Math.round((100 * c.totalVotos - diferenca) * 10 / c.totalVotos) / 10 },
            materiaRelacionada: c.materia ? sanitizeScrapedText(c.materia) : undefined, url: c.url,
          });
        }

        const consultasQualificadas = qualificadas;
        for (const i of ideias) {
          if (!apoioValido(i.apoios) || i.apoios < minimo || zeroNoResumoAntigo(i)) continue;
          const pos = posicao("ideia", i.id, i.apoios);
          if (pos < 0) continue;
          sugestoes.splice(pos, 0, {
            tipo: "ideia", id: i.id, titulo: neutralizeUntrustedText(i.titulo.substring(0, 200)),
            ...resumoDeEnquete(i, iMeta!),
            motivo: `Ideia com ${formatIntBR(i.apoios)} ${i.apoios === 1 ? "apoio" : "apoios"}`,
            metricas: { participacao: i.apoios, unidade: "apoios" }, url: i.url,
          });
        }

        const ideiasQualificadas = iC3 ? iC3.qualificadas : qualificadas - consultasQualificadas;
        const incluiArquivo = !apenasEmTramitacao && iMeta != null && iMeta.fonte !== "ao-vivo";
        const arquivo = db && incluiArquivo ? await coberturaDoArquivo(db) : null;
        const paginaComFalha = arquivo?.paginaComFalha ?? null;
        const paginasARevisitar = arquivo?.paginasARevisitar ?? null;
        const baseDosTotais = {
          consultas: baseDeEnquete(cMeta, consultas.length, consultasQualificadas, cRes.falha),
          ideias: { ...baseDeEnquete(iMeta, ideiasAnalisadas, ideiasQualificadas, iRes.falha), paginaComFalha, paginasARevisitar },
        };
        const avisos = ["Totais e sugestões limitados aos registros disponíveis após o filtro de situação."];
        for (const [nome, base] of Object.entries(baseDosTotais)) {
          if (base.fonte === "indisponivel") {
            avisos.unshift(`Seleção parcial. Fonte de ${nome} indisponível${base.http ? " (HTTP " + base.http + ")" : ""}. Totais e ordem consideram só a outra fonte.`);
            continue;
          }
          avisos.push(base.destaques
            ? `Para ${nome}, apenas a amostra de destaques do portal. Mesmo vazia, ela não exclui outros resultados.`
            : `Para ${nome}, registros do acervo${base.possivelDesatualizacao ? " possivelmente desatualizado" : ""}.`);
          if (base.motivo === "d1-falhou") avisos.push("A leitura do acervo falhou.");
        }
        if (incluiArquivo && !arquivo) avisos.push("Cobertura do arquivo de ideias encerradas desconhecida.");
        if (paginasARevisitar) avisos.push(`Cobertura parcial das ideias encerradas. Páginas puladas ainda a revisitar: ${paginasARevisitar}.`);
        if (baseDosTotais.consultas.destaques) avisos.push(AVISO_DESTAQUES);
        if (consultas.some(c => !comPercentuais(c)) || (iC3 ? iC3.semApoios : ideias.some(i => !apoioValido(i.apoios))))
          avisos.push("Registros com métricas ausentes, inválidas ou sem percentual calculável não entram nas sugestões.");
        if (zerosAmbiguos) avisos.push("Zeros do corpus anteriores a 18/10/2026 ou sem data podem ser contagens ausentes. Foram excluídos das sugestões.");
        if (paginaComFalha) avisos.push(`Cobertura parcial das ideias encerradas. Falha registrada na página ${paginaComFalha} do arquivo.`);
        return resultWithProvenance({
          aviso: avisos.join(" "),
          baseDosTotais,
          criteriosAplicados: criterios,
          totalAnalisados: consultas.length + ideiasAnalisadas,
          // OBS-12(ii): `count` now means "itens retornados" (consistent with the other tools);
          // the full qualified count moves to `totalQualificados`.
          count: sugestoes.length,
          totalQualificados: consultasQualificadas + ideiasQualificadas,
          sugestoes,
          meta: { consultas: cMeta, ideias: iMeta },
        }, provenanceSugestaoEnquete(cMeta, iMeta));
      } catch (e) { return ecidadaniaError(e); }
    },
  );

  // G10. senado_ecidadania_consultas_votos (acervo histórico de votos por UF — CSV Arquimedes)
  server.tool(
    "senado_ecidadania_consultas_votos",
    'Acervo histórico de votos das consultas públicas do e-Cidadania por matéria e UF (CSV Arquimedes). Para o DF, envie {"materia":"134775","uf":"DF","limite":1}. ' +
      'O campo materia aceita também o inteiro 134775. Envie texto para preservar zeros iniciais ou buscar por nome ou ementa. Omita uf para o ranking nacional. Com uf, o ranking usa os votos daquele estado e inclui recorteUf. ' +
      'Use ordenarPor="total", "sim" ou "nao" e limite de 1 a 100. Ao mudar pagina, mantenha filtros, ordenação e limite. ' +
      "O status Descontinuado vem do arquivo. Para as consultas em tramitação mais votadas, use senado_ecidadania_consultas_analise com modo=volume e status=aberta. " +
      "Retorna total de matérias após os filtros, count, pagina, aviso, referencePeriod e consultas. Cada matéria traz id, materia, ementa, autoria, votosSim, votosNao e totalVotos nacionais, " +
      "votosPorUf (sim e nao por UF), url, origem (csv ou corpus) e coletadoEm. Por código, cite a data em resumoVotos.referencePeriod, não a coleta. reconciliacaoUf compara as 27 UFs e os códigos adicionais com o nacional da mesma referência. A ausência de uma UF não comprova zero votos.",
    {
      ordenarPor: z.enum(["total", "sim", "nao"]).optional().default("total").describe("Métrica do ranking. Padrão total de votos."),
      ordem: z.enum(["asc", "desc"]).optional().default("desc").describe("Direção do ranking. Padrão desc."),
      uf: z.string().length(2).optional().describe('Sigla de duas letras, como "DF". Filtra e ordena pelos votos na UF.'),
      materia: materiaDosVotos,
      limite: z.number().int().min(1).max(100).optional().default(20).describe("Matérias por página, de 1 a 100. Padrão 20."),
      pagina: z.number().int().min(1).optional().default(1).describe("Página a partir de 1. Preserve filtros, ordenação e limite."),
    },
    async (params) => {
      try {
        const ordenarPor = params.ordenarPor ?? "total";
        const ordem = params.ordem ?? "desc";
        const limite = params.limite ?? 20;
        const uf = params.uf?.toUpperCase();
        const q = params.materia?.trim() ?? "";
        const codigo = /^\d+$/.test(q) ? Number(q) : undefined;
        if (codigo !== undefined && !Number.isSafeInteger(codigo)) {
          return toolError("Código da matéria inválido por exceder o intervalo de inteiros seguros.", "contrato");
        }
        const { items, meta, c3 } = await lerVotos(uf, codigo);
        let arr = items;
        if (q && codigo === undefined) {
          const needle = q.toLowerCase();
          arr = arr.filter((v) => v.materia.toLowerCase().includes(needle) || v.ementa.toLowerCase().includes(needle));
        }

        // Ranking metric: by UF when `uf` is set (and drop matérias without votes there), else aggregate.
        const valueOf = (v: ConsultaVotoResumo): number | null => {
          if (uf) {
            const u = v.votosPorUf[uf];
            if (!u) return Number.NEGATIVE_INFINITY;
            return ordenarPor === "sim" ? u.sim : ordenarPor === "nao" ? u.nao : totalDaUf(u);
          }
          return ordenarPor === "sim" ? v.votosSim : ordenarPor === "nao" ? v.votosNao : v.totalVotos;
        };
        if (uf) arr = arr.filter((v) => v.votosPorUf[uf]);
        const semMetrica = arr.filter(v => valueOf(v) == null).length;
        arr = arr.filter(v => valueOf(v) != null).sort((a, b) => compararContagem(valueOf(a), valueOf(b), ordem === "asc") || a.id - b.id);

        const numPagina = params.pagina ?? 1;
        const fatia = arr.slice((numPagina - 1) * limite, numPagina * limite);
        const daPagina = c3 ? await c3.completar(fatia as Parameters<typeof c3.completar>[0]) : fatia;
        const out = daPagina.map((v) => {
          conferirVotosHistoricos(v);
          const item = codigo === undefined ? v : {
            resumoVotos: { referencePeriod: v.referencePeriod ?? null,
              brasil: { sim: v.votosSim, nao: v.votosNao },
              ...(uf && { uf, recorte: { sim: v.votosPorUf[uf].sim, nao: v.votosPorUf[uf].nao } }) },
            reconciliacaoUf: reconciliarVotos(v), ...v,
          };
          if (!uf) return item;
          const u = v.votosPorUf[uf]!;
          return { ...item, recorteUf: { uf, votosSim: u.sim, votosNao: u.nao, totalVotos: contagemDeVotos(totalDaUf(u)) } };
        });

        const referencePeriod = (items[0] as ConsultaVotoResumo | undefined)?.referencePeriod ?? null;
        const consultasTagged = tagUntrustedList("consultas_votos", out as unknown as Record<string, unknown>[]);
        const payload: Record<string, unknown> = {
          ...cabecalhoDaLista(meta, arr.length, out.length, limite, numPagina, "matérias", "ou filtre por `materia`/`uf`"),
          referencePeriod,
          consultas: consultasTagged,
          meta,
        };
        if (semMetrica) avisoAdicional(payload, `${semMetrica} registro(s) com contagem ausente ficaram fora da classificação.`);
        const motivoVotos = (meta as { motivo?: string }).motivo;
        if (out.length === 0 && motivoVotos === "d1-indisponivel") {
          // Canal stdio: o acervo de votos por UF só existe no D1 (vem de um CSV de ~33 MB que o
          // job semanal ingere); dizer "primeira carga pendente" aqui era falso — não há carga.
          payload.aviso =
            "Este canal (pacote npm / stdio) não tem o acervo histórico de votos por UF: a lista vazia NÃO " +
            `significa que não houve votos. O acervo é servido pelo servidor hospedado (${SERVIDOR_HOSPEDADO_MCP}).`;
        } else if (motivoVotos === "d1-falhou") {
          payload.aviso = "A leitura do acervo de votos por UF falhou. Tente novamente. A ausência de resultados não comprova ausência de votos.";
        } else if (motivoVotos === "d1-vazio") {
          payload.aviso = "O acervo de votos por UF está vazio. A ausência de registros não comprova ausência de votos.";
        }
        return resultWithProvenance(
          payload,
          provenanceDosVotosHistoricos(provenanceArquimedesVotos({
            reference_period: referencePeriod ?? undefined,
            retrieved_at: typeof meta.lastScrapedAt === "string" && meta.lastScrapedAt ? meta.lastScrapedAt : undefined,
          })),
        );
      } catch (e) { return ecidadaniaError(e); }
    },
  );
}
