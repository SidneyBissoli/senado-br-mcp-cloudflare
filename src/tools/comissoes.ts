/**
 * Group E — Committees (7 tools)
 * senado_listar_comissoes, senado_obter_comissao (enum `secao`: resumo | membros),
 * senado_reunioes_comissao, senado_agenda_comissoes, senado_reuniao_comissao,
 * senado_requerimentos_cpi, senado_distribuicao_materias
 *
 * Endpoints:
 *   /comissao/lista/colegiados  — list all active committees
 *   /comissao/{codigo}          — committee detail (numeric code, not sigla)
 *   /composicao/comissao/{codigo} — committee members
 *   /comissao/agenda/{data}     — agenda for a single date
 *   /comissao/agenda/{dataInicio}/{dataFim} — agenda for date range
 */

import type { SenadoToolHost } from "../tool-host.js";
import { z } from "zod";
import { dataAgendaFalas } from "./data-agenda-falas.js";
import { AGENDA_RESUMO, cachedFetch, cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch, UpstreamError } from "../throttle/upstream.js";
import { codigoPositivo, toolError, errorFrom, ensureArray, safeInt, toBool, normalizeText } from "../utils/validation.js";
import { colecaoOficial, digObjectRoot, RootNotFoundError } from "../utils/upstream-parse.js";
import { paginarPorTamanho } from "../utils/paginar-tamanho.js";
import { anexarClasse } from "../call-shape.js";
import { avisoSemReuniao, ultimaRealizada, resumoDaReuniao, escolherReuniao, ehReuniaoInexistente, mensagemCodigoInexistente } from "./resolver-reuniao.js";
import { NOTA_DERIVACAO_SOMAS, derivado, derivadoSe, provenanceFor, resultWithProvenance, type Provenance } from "../utils/provenance.js";
import { CACHE_SEMI_STATIC, CACHE_DYNAMIC, CACHE_ON_DEMAND, MAX_RESPONSE_SIZE_LARGE } from "../types.js";
import {
  avisoDeFatiasNaoLidas, carimboDaJanela, carimboDoDia, dataBR, diasEntre, fatiar, hojeEmBrasilia, lerFatias, maisAntigo,
  paraCompacta, paraISO, recusarDataInvalida, recusarJanelaInvertida, somarDias, type Fatia,
} from "../utils/janela.js";

export function formatDateYMD(d: Date): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Aviso emitido quando o upstream de requerimentos de CPI devolve lista vazia.
 * O endpoint `/comissao/cpi/{sigla}/requerimentos` costuma responder HTTP 200
 * com corpo vazio mesmo para CPIs em atividade (OBS-7), e não há fonte
 * alternativa limpa na API para esse dado — por isso distinguimos o caso
 * degenerado da simples ausência de resultados com um aviso explícito.
 */
export const REQUERIMENTOS_CPI_AVISO_VAZIO =
  "Nenhum requerimento retornado. O endpoint de requerimentos de CPI do Senado costuma " +
  "responder vazio mesmo para CPIs em atividade, e não há fonte alternativa limpa na API " +
  "para esse dado. A ausência de resultados aqui não significa necessariamente que a CPI " +
  "não possua requerimentos.";

const TAMANHO_CPI = 20;
const PAGINA_MAX_CPI = 2_147_483_647; // int32 na API do Senado

class ColecaoCpiAusente extends RootNotFoundError {
  constructor() {
    super("requerimentos da CPI", "Estrutura inesperada da fonte oficial. Coleção de requerimentos ausente.");
  }
}

// O esquema da rota não descreve os campos dos itens. Não tomar a primeira
// lista arbitrária (p.ex., documentos ou mensagens) como a página.
function paginaDeRequerimentos(data: unknown) {
  const envelope = (valor: unknown): valor is Record<string, unknown> =>
    !!valor && typeof valor === "object" && !Array.isArray(valor) && !("erro" in valor || "error" in valor);
  let lista = data;
  if (envelope(lista)) {
    if (!("requerimentos" in lista || "Requerimentos" in lista)) throw new ColecaoCpiAusente();
    lista = lista.requerimentos ?? lista.Requerimentos;
  }
  if (envelope(lista)) {
    if (!("requerimento" in lista || "Requerimento" in lista)) throw new ColecaoCpiAusente();
    lista = lista.requerimento ?? lista.Requerimento;
  }
  return colecaoOficial(lista, [""], "requerimentos da CPI", envelope);
}

/** A fonte numera páginas desde zero. As partes locais só dividem uma página
 * extensa e nunca alteram o tamanho ou a posição da consulta na fonte. */
export function buildRequerimentosCpiResult(
  sigla: string, pagina: number, requerimentos: unknown[], tamanho = TAMANHO_CPI, parte = 1,
) {
  const recebidosNaPagina = requerimentos.length;
  const bloco = paginarPorTamanho(requerimentos, Math.max(recebidosNaPagina, 1), parte, "requerimentos");
  const { primeiroRegistro, fragmento, proximaPagina: proximaParte } = bloco;
  const proximaPaginaPossivel = !proximaParte && recebidosNaPagina === tamanho && pagina < PAGINA_MAX_CPI
    ? pagina + 1 : null;
  const payload: Record<string, unknown> = {
    siglaCpi: sigla, pagina, tamanho, recebidosNaPagina, total: null, parte, primeiroRegistro,
    count: bloco.count, requerimentos: bloco.itens, fragmento, proximaParte, proximaPaginaPossivel,
    argumentosProximaParte: proximaParte === null ? null : { siglaCpi: sigla, pagina, tamanho, parte: proximaParte },
    argumentosProximaPagina: proximaPaginaPossivel === null ? null
      : { siglaCpi: sigla, pagina: proximaPaginaPossivel, tamanho, parte: 1 },
  };
  const avisos: string[] = [];
  if (fragmento) {
    avisos.push(`Registro ${primeiroRegistro} em JSON. Concatene fragmento.texto em ordem até fim=total e leia o JSON para obter a íntegra.`);
  }
  if (proximaParte) {
    avisos.push(`Continue a mesma página com pagina=${pagina}, tamanho=${tamanho} e parte=${proximaParte}.`);
  } else if (!recebidosNaPagina) {
    avisos.push(pagina === 0 ? REQUERIMENTOS_CPI_AVISO_VAZIO :
      `A página ${pagina} veio vazia. A fonte pode responder sem dados mesmo para CPIs em atividade. Isso não confirma o fim da lista.`);
  } else if (proximaPaginaPossivel !== null) {
    avisos.push(`A página veio cheia. Pode haver mais requerimentos. Para verificar, tente pagina=${proximaPaginaPossivel} com a mesma sigla, tamanho=${tamanho} e parte=1.`);
  } else if (recebidosNaPagina < tamanho) {
    payload.orientacao = "Vieram menos requerimentos que o tamanho solicitado. Isso não confirma o fim da lista.";
  } else if (recebidosNaPagina > tamanho) {
    avisos.push("A fonte excedeu o tamanho solicitado. Não é possível determinar a próxima página com segurança.");
  } else {
    avisos.push("A página veio cheia e o número da página atingiu o limite da fonte. O total permanece desconhecido.");
  }
  if (avisos.length) payload.aviso = avisos.join(" ");
  return payload;
}

/**
 * Aviso anexado ao resumo de `senado_obter_comissao` quando `finalidade` vem
 * vazia. No upstream `/comissao/{codigo}`, o campo `Finalidade` só existe para
 * colegiados temporários (CPIs, comissões temporárias, comissões de MPV), que
 * têm ato de criação com objeto definido; para comissões permanentes (CCJ,
 * CAE etc.) a chave nem aparece — as competências constam do Regimento
 * Interno, que a API não publica. Verificado ao vivo em 15/07/2026
 * (CCJ/CAE sem a chave; CPIPED/CTECARGILL/CMMPV com texto).
 */
export const OBTER_COMISSAO_FINALIDADE_AVISO =
  "A fonte só publica `finalidade` para colegiados temporários (CPIs, comissões temporárias " +
  "e comissões de medida provisória). Para comissões permanentes o campo vem vazio — as " +
  "competências estão no Regimento Interno do Senado, não disponível nesta API.";

/**
 * Monta o payload da seção `resumo` de `senado_obter_comissao` a partir do
 * Colegiado do detalhe, anexando `aviso` quando `finalidade` é nula (campo
 * condicional do upstream — ver OBTER_COMISSAO_FINALIDADE_AVISO).
 */
export function parseComissaoResumo(colegiado: any, sigla: string, secao: string) {
  const cargos = ensureArray(colegiado.Cargos?.Cargo);
  const presidente = cargos.find((c: any) => c.TipoCargo === "PRESIDENTE");
  const vicePresidente = cargos.find((c: any) => c.TipoCargo === "VICE-PRESIDENTE");
  const finalidade = colegiado.Finalidade || null;
  const payload: Record<string, unknown> = {
    codigo: parseInt(colegiado.CodigoColegiado || "0"),
    secao,
    sigla: colegiado.SiglaColegiado || sigla,
    nome: colegiado.NomeColegiado || "",
    tipo: colegiado.TipoColegiado?.TipoColegiado || null,
    finalidade,
    presidente: presidente
      ? { nome: presidente.NomeParlamentar || "", codigo: parseInt(presidente.CodigoParlamentar || "0"), bancada: presidente.Bancada || null }
      : null,
    vicePresidente: vicePresidente
      ? { nome: vicePresidente.NomeParlamentar || "", codigo: parseInt(vicePresidente.CodigoParlamentar || "0"), bancada: vicePresidente.Bancada || null }
      : null,
    criterioMembros: "O total inclui titulares e suplentes. Para a quantidade de vagas titulares, use titulares.",
    totalMembros: parseInt(colegiado.QuantidadesMembros?.Distribuicao?.Senadores || "0") || null,
    titulares: parseInt(colegiado.QuantidadesMembros?.Distribuicao?.SenadoresTitulares || "0") || null,
    suplentes: parseInt(colegiado.QuantidadesMembros?.Distribuicao?.SenadoresSuplentes || "0") || null,
  };
  if (!finalidade) payload.aviso = OBTER_COMISSAO_FINALIDADE_AVISO;
  return payload;
}

/**
 * Um item de `/comissao/lista/colegiados` na forma que `senado_listar_comissoes`
 * devolve. Exportado porque o índice do Deep Research (`deep-research.ts`) lê a
 * mesma lista e precisa da mesma projeção.
 */
export function parseComissaoItem(c: any) {
  return {
    codigo: parseInt(c.Codigo || "0"),
    sigla: c.Sigla || "",
    nome: c.Nome || "",
    tipo: (c.DescricaoTipoColegiado as string | undefined) || null,
    casa: (c.SiglaCasa as string | undefined) || null,
    ativa: true, // this endpoint only returns active committees
  };
}

export function cadastroColegiados(resposta: unknown) {
  return colecaoOficial(resposta, ["ListaColegiados.Colegiados.Colegiado"], "cadastro de comissões",
    c => codigoPositivo(c.Codigo) !== null && Boolean(c.Sigla));
}

export async function lerColegiados(baseUrl: string) {
  const resposta = await upstreamFetch("/comissao/lista/colegiados", {}, baseUrl);
  cadastroColegiados(resposta);
  return resposta;
}

export function reunioesDaAgenda(resposta: unknown) {
  return colecaoOficial(resposta, ["AgendaReuniao.reunioes.reuniao"], "agenda de comissões",
    r => codigoPositivo(r.codigo) !== null && Boolean(r.colegiadoCriador?.sigla));
}

/** Resolve a committee sigla to its numeric code via the list endpoint. */
export async function resolveComissaoCodigo(sigla: string, baseUrl: string, casa?: string): Promise<number | "ambigua" | null> {
  const item = await resolverColegiado(sigla, baseUrl, casa);
  return item === "ambigua" ? item : item?.codigo ?? null;
}

async function resolverColegiado(sigla: string, baseUrl: string, casa?: string) {
  const response = await cachedFetch("senado_listar_comissoes", { baseUrl }, CACHE_SEMI_STATIC, () => lerColegiados(baseUrl),
  );
  const comissoes = cadastroColegiados(response);
  const upper = sigla.toUpperCase();
  const candidatas = comissoes.map(parseComissaoItem).filter(c =>
    c.sigla.toUpperCase() === upper && (!casa || c.casa === casa));
  if (candidatas.length > 1) return "ambigua";
  return candidatas[0] ?? null;
}

// Compare a identificação, quando publicada, com a mesma entrada que resolveu a sigla.
// Sem identificação, preserve a leitura da coleção explícita de membros.
function membrosDaComissao(resposta: unknown, codigo: number, sigla: string, casa: string | null) {
  const bloco = digObjectRoot(resposta, [
    ["ComposicaoAtivaComissaoSf", "ComposicaoComissao"],
    ["UltimaComposicaoComissaoSf", "ComposicaoComissao"],
  ], "composição da comissão");
  if (bloco.IdentificacaoComissao != null) {
    const ids = colecaoOficial(bloco, ["IdentificacaoComissao"], "identificação da comissão");
    for (const id of ids) {
      if ((id.CodigoComissao != null && codigoPositivo(id.CodigoComissao) !== codigo) ||
          (id.SiglaComissao != null && (typeof id.SiglaComissao !== "string" || id.SiglaComissao.toUpperCase() !== sigla)) ||
          (casa && id.SiglaCasaComissao != null && id.SiglaCasaComissao !== casa)) {
        throw new RootNotFoundError("composição", "A fonte devolveu uma composição divergente do cadastro da comissão.");
      }
    }
  }
  return colecaoOficial(bloco, ["Membros.Membro"], "senado_obter_comissao:membros");
}

/**
 * A leitura da seção `resumo` de `senado_obter_comissao` a partir do código
 * numérico: o Colegiado cru de `/comissao/{codigo}` (ou `undefined` quando a
 * fonte não o traz). Exportada porque o `fetch` do Deep Research
 * (`deep-research.ts`) é este mesmo documento, com o mesmo cache — `path` é o
 * que entra em `provenanceFor`.
 */
export async function fetchComissaoColegiado(codigo: number, baseUrl: string) {
  const path = `/comissao/${codigo}`;
  const { value: [colegiado], fetchedAt } = await cachedFetchWithMeta(
    "senado_obter_comissao", { baseUrl, codigo }, CACHE_SEMI_STATIC,
    async () => colecaoOficial(await upstreamFetch(path, {}, baseUrl),
      ["ComissoesCongressoNacional.Colegiados.Colegiado"],
      "detalhe da comissão", c => codigoPositivo(c.CodigoColegiado) === codigo),
  );
  return { path, fetchedAt, colegiado };
}

/**
 * Janela máxima de `senado_reunioes_comissao`, em dias corridos (fim − início). A fonte documenta
 * "Máximo de 30 dias" para `/comissao/agenda/{di}/{df}` e, acima disso, CORTA CALADA: entrega só
 * ~30 dias a partir do início, com HTTP 200 (medido em 30/10/2026: 01/08→até 01/09, 02/08→até
 * 02/09; início em 01/01 = vazio até abril, porque janeiro é recesso). A ferramenta lê intervalos bem menores.
 */
export const REUNIOES_JANELA_MAX_DIAS = 30;

/**
 * Teto de tamanho de uma leitura da agenda. A agenda traz
 * todas as comissões com a pauta inteira embutida: a maioria dos dias pesa 0,1–1,4 MB, mas dia
 * cheio passa de 5 MB (medido em 30/10/2026: 05/02/2026 = 7,7 MB, 26/02/2026 = 6,8 MB) e, com o
 * teto padrão, saía em `diasNaoLidos`. Um dia não se divide mais; usa o teto dos datasets grandes.
 */
export const AGENDA_MAX_BYTES = MAX_RESPONSE_SIZE_LARGE;

export const AVISO_AGENDA_PREVISTA =
  "Reuniões marcadas para depois de hoje: são previsão e podem mudar (ser canceladas, suspensas ou " +
  "remarcadas — em set/2026, 9 de 37 reuniões marcadas não ocorreram como previsto). A fonte só traz o " +
  "que já foi agendado; ausência aqui não quer dizer que não haverá reunião.";

/** Reunião de `/comissao/agenda/{data}` no formato da tool. */
export function parseReuniaoDaAgenda(re: any) {
  return {
    codigo: Number(re.codigo),
    descricao: re.descricao || re.titulo || "",
    data: re.dataInicio ? String(re.dataInicio).split("T")[0] : "",
    hora: re.dataInicio ? String(re.dataInicio).split("T")[1]?.slice(0, 5) || null : null,
    local: re.local || null,
    tipo: re.tipo?.descricao || null,
    situacao: re.situacao || null,
  };
}

/** Quatro fatias na janela máxima (31 datas), deixando uma ida para conferir a sigla. */
export function fatiasDaAgenda(di: string, df: string): Fatia[] {
  const dias = fatiar(di, df, "dia");
  const fatias: Fatia[] = [];
  for (let i = 0; i < dias.length; i += 8) {
    fatias.push({ inicio: dias[i].inicio, fim: dias[Math.min(i + 7, dias.length - 1)].fim });
  }
  return fatias;
}

export function caminhoAgenda({ inicio, fim }: Fatia) {
  return `/comissao/agenda/${paraCompacta(inicio)}` + (inicio === fim ? "" : `/${paraCompacta(fim)}`);
}

/** Descarta pautas e documentos ANTES de guardar no L0 e no L1. */
export function projetarAgenda(resposta: unknown) {
  return reunioesDaAgenda(resposta).map((re: any) => ({
    ...parseReuniaoDaAgenda(re),
    comissao: { sigla: String(re.colegiadoCriador?.sigla || ""), nome: re.colegiadoCriador?.nome || "" },
  }));
}

export function lerAgenda(fatia: Fatia, baseUrl: string) {
  const path = caminhoAgenda(fatia);
  // A projeção antiga podia truncar o código da reunião antes de gravá-lo.
  return cachedFetchWithMeta(AGENDA_RESUMO, { path, baseUrl, codigoValidado: true }, CACHE_DYNAMIC, async () =>
    projetarAgenda(await upstreamFetch(path, {}, baseUrl, { maxSize: AGENDA_MAX_BYTES })),
  );
}

/** Limita também o número de pautas grandes em memória. Só 413 justifica abrir a fatia
 * em dias. Uma recusa da fila (503) já esperou a vez e vira lacuna explícita. */
export async function lerPeriodoAgenda(di: string, df: string, baseUrl: string) {
  const ler = (f: Fatia) => lerAgenda(f, baseUrl);
  const { lidas, falhas } = await lerFatias(fatiasDaAgenda(di, df), ler, 2);
  const faltas: Array<{ fatia: Fatia; erro: unknown }> = [];
  for (const { fatia, erro } of falhas) {
    const dias = fatiar(fatia.inicio, fatia.fim, "dia");
    if (dias.length > 1 && erro instanceof UpstreamError && erro.status === 413) {
      const diarios = await lerFatias(dias, ler, 2);
      lidas.push(...diarios.lidas);
      faltas.push(...diarios.falhas);
    } else {
      faltas.push(...dias.map(fatia => ({ fatia, erro })));
    }
  }
  if (!lidas.length && faltas.length) throw faltas[0].erro;
  lidas.sort((a, b) => a.fatia.inicio.localeCompare(b.fatia.inicio));
  return {
    reunioes: lidas.flatMap(l => l.valor.value),
    fetchedAt: maisAntigo(lidas.map(l => l.valor.fetchedAt)),
    falhas: faltas,
  };
}

/** Só a comissão criadora. Uma continuação em outro dia conserva o código. */
export function reunioesDaSigla(agenda: ReturnType<typeof projetarAgenda>, sigla: string) {
  const vistas = new Set<number>();
  return agenda
    .filter(r => r.comissao.sigla.toUpperCase() === sigla)
    .filter(r => (vistas.has(r.codigo) ? false : (vistas.add(r.codigo), true)))
    .map(({ comissao, ...reuniao }) => reuniao)
    .sort((a, b) => `${a.data} ${a.hora ?? ""}`.localeCompare(`${b.data} ${b.hora ?? ""}`));
}

export function montarReunioesComissao(
  sigla: string,
  periodo: { dataInicio: string; dataFim: string },
  agenda: Awaited<ReturnType<typeof lerPeriodoAgenda>>,
  hoje: string,
) {
  const { falhas } = agenda;
  const todas = reunioesDaSigla(agenda.reunioes, sigla);
  const reunioes = todas.filter((r) => !r.data || r.data <= hoje);
  const previstas = todas.filter((r) => r.data && r.data > hoje);
  const temFuturo = paraISO(periodo.dataFim) > hoje;
  return {
    sigla,
    periodo,
    count: reunioes.length,
    reunioes,
    ...(temFuturo
      ? { agendaPrevista: { count: previstas.length, reunioes: previstas, aviso: AVISO_AGENDA_PREVISTA } }
      : {}),
    ...(falhas.length ? { diasNaoLidos: falhas.map((f) => f.fatia.inicio), aviso: avisoDeFatiasNaoLidas(falhas, "dias") } : {}),
  };
}

/** O link cobre a janela solicitada. O instante é o da fatia mais antiga. */
export function provenanceReunioesComissao(
  baseUrl: string, sigla: string, di: string, df: string, fetchedAt: string | undefined, hoje: string,
) {
  const janela = { inicio: paraISO(di), fim: paraISO(df) };
  return provenanceFor("SENADO_LEGIS", baseUrl, caminhoAgenda(janela), {
    dataset_id: `comissao=${sigla}; agenda de ${janela.inicio} a ${janela.fim}`,
    reference_period: carimboDaJanela(di, df, hoje),
    retrieved_at: fetchedAt,
  });
}

async function conferirSiglaSemAgenda(sigla: string, baseUrl: string) {
  const codigo = await resolveComissaoCodigo(sigla, baseUrl);
  if (codigo === "ambigua") {
    return toolError("Sigla ambígua. Confira a Casa em senado_listar_comissoes e use o código da reunião.", "contrato");
  }
  return codigo === null ? siglaAusente(sigla) : undefined;
}

function siglaAusente(sigla: string) {
  return toolError(
    `Sigla "${sigla}" não encontrada no cadastro de comissões ativas. Confira em senado_listar_comissoes.`,
    "nao_encontrado",
  );
}

/** Falha na busca complementar não invalida a resposta do dia, mas impede
 * afirmar qual foi a última reunião. O selo cobre o período efetivamente lido. */
export async function ausenciaNoDia(sigla: string, dia: string, baseUrl: string, fetchedAt?: string) {
  const inicio = somarDias(dia, -14);
  const fim = somarDias(dia, -1);
  const anterior = await lerPeriodoAgenda(inicio, fim, baseUrl).catch((erro: unknown) => {
    if (!(erro instanceof UpstreamError || erro instanceof RootNotFoundError)) throw erro;
    return undefined;
  });
  const completa = anterior && !anterior.falhas.length;
  const ultima = completa ? ultimaRealizada(reunioesDaSigla(anterior.reunioes, sigla)) : undefined;
  const periodoAnterior = { dataInicio: paraCompacta(inicio), dataFim: paraCompacta(fim) };
  const diasNaoLidos = anterior ? anterior.falhas.map(f => f.fatia.inicio)
    : fatiar(inicio, fim, "dia").map(f => f.inicio);
  // O trecho ainda não lido vai do início do mês até a véspera da janela.
  // Com lacuna, refazer a janela para também recuperar as realizadas dos dias lidos.
  const ate = paraCompacta(somarDias(inicio, -1));
  const argumentosReunioesAnteriores = ultima ? null : completa
    ? { sigla, dataInicio: ate.slice(0, 6) + "01", dataFim: ate }
    : { sigla, ...periodoAnterior };
  const aviso = avisoSemReuniao(sigla, `em ${dataBR(dia)}`) + (!completa
    ? " Não foi possível consultar todos os 14 dias anteriores. Para localizar a última realizada, cubra primeiro os diasNaoLidos."
    : ultima ? " Para detalhar a última realizada registrada nessa janela, use codigoReuniao com o código indicado."
      : " Também não há reunião realizada registrada nos 14 dias anteriores.") +
    (ultima ? "" : " Se precisar da reunião anterior, use argumentosReunioesAnteriores em senado_reunioes_comissao.");
  const prov = provenanceReunioesComissao(baseUrl, sigla, completa ? inicio : dia, dia,
    maisAntigo([fetchedAt, completa && anterior.fetchedAt].filter((t): t is string => !!t)), hojeEmBrasilia());
  return anexarClasse(resultWithProvenance({
    encontrada: false, sigla, data: dia, aviso, periodoAnterior, argumentosReunioesAnteriores,
    ...(diasNaoLidos.length ? { diasNaoLidos } : {}),
    ...(ultima ? { ultimaReuniao: resumoDaReuniao(ultima) } : {}),
  }, prov), { classe: "nao_encontrado" });
}

/**
 * `senado_distribuicao_materias` (contract v1.3): in `relatoria` the source sends one row per
 * (parlamentar, unidade) and the server sums `Quantidade` per parlamentar — derived; in `autoria`
 * each count is the source's own (ordering only).
 */
export const provenanceDaDistribuicao = (prov: Provenance, tipo: string): Provenance =>
  derivadoSe(prov, tipo === "relatoria", NOTA_DERIVACAO_SOMAS);

// Rótulos completos de resultado. Não procurar palavras na proposta de parecer
// ou na narrativa, que pode mencionar várias decisões e até pedidos negados.
const ESTADOS_PAUTA = new Map([
  ["adiado", "adiado"], ["vista concedida", "vista_concedida"],
  ["aprovado", "aprovado"], ["aprovado com emendas", "aprovado_com_emendas"],
  ["aprovado o relatorio", "relatorio_aprovado"], ["aprovado o substitutivo", "substitutivo_aprovado"],
  ["aprovada a apresentacao para o plenario do senado", "apresentacao_aprovada"],
  ["retirado de pauta", "retirado_de_pauta"], ["prejudicado", "prejudicado"], ["rejeitado", "rejeitado"],
]);

function estadoPauta(resultado: unknown, texto: unknown, sigla: unknown, situacao: unknown) {
  const rotulo = (s: unknown) => typeof s === "string" ? normalizeText(s).trim().replace(/\.$/, "") : "";
  const principal = rotulo(resultado);
  if (!principal && !rotulo(texto)) return "sem_resultado";
  const estado = ESTADOS_PAUTA.get(principal);
  if (!estado) return "incerto";
  for (const campo of [sigla, situacao, texto]) {
    const outro = ESTADOS_PAUTA.get(rotulo(campo));
    if (outro && outro !== estado) return "incerto";
  }
  return estado;
}

// Limitar a inferência aos rótulos completos da decisão. Relatoria não é resultado.
function decisaoPauta(estado: string, sigla: string, apreciado: boolean | null) {
  const incerta = { objetoDecisao: null, atoDecisao: null };
  if (estado === "adiado") return { objetoDecisao: "apreciacao", atoDecisao: "adiamento" };
  if (estado === "vista_concedida") return { objetoDecisao: "vista", atoDecisao: "concessao" };
  if (apreciado === false) return incerta;
  if (estado === "relatorio_aprovado") return { objetoDecisao: "relatorio", atoDecisao: "aprovacao" };
  if (estado === "substitutivo_aprovado") return { objetoDecisao: "substitutivo", atoDecisao: "aprovacao" };
  if (estado === "apresentacao_aprovada") return { objetoDecisao: "apresentacao", atoDecisao: "aprovacao" };
  const objetoDecisao = ["PL", "PLP", "PLS"].includes(sigla) ? "projeto" : sigla === "REQ" ? "requerimento" : null;
  if (!objetoDecisao) return incerta;
  if (estado === "aprovado") return { objetoDecisao, atoDecisao: "aprovacao" };
  if (estado === "aprovado_com_emendas") return { objetoDecisao, atoDecisao: "aprovacao_com_emendas" };
  if (estado === "rejeitado") return { objetoDecisao, atoDecisao: "rejeicao" };
  return incerta;
}

/** A decisão e o parecer são campos distintos. As duas chaves também são independentes. */
export function parseItemPauta(i: any, incluirTextoResultado = false) {
  const texto = i.resultado?.texto;
  const resultado = (typeof i.resultado === "object" ? i.resultado?.descricao : i.resultado) ||
    i.descricaoResultado || i.siglaResultado || null;
  const sigla = typeof i.doma?.sigla === "string" ? i.doma.sigla.trim().toUpperCase() : "";
  const flag = typeof i.apreciado === "string" ? i.apreciado.trim().toLowerCase() : i.apreciado;
  const apreciado = flag === true || flag === "true" ? true : flag === false || flag === "false" ? false : null;
  const ementa = i.doma?.ementa || i.ementa || null;
  // Evidência textual. Não criar um vínculo formal pelo simples encontro na pauta.
  const mencoes = sigla === "REQ" && typeof ementa === "string"
    ? Array.from(ementa.matchAll(/\b(PLP|PLS|PLC|PL|PEC|PDL|PRS|MPV|PLN)\s*(\d{1,7})\s*\/\s*(\d{4})\b/gi),
        m => ({ materia: m[1].toUpperCase() + " " + m[2] + "/" + m[3], trecho: m[0] }))
    : [];
  const estadoResultado = estadoPauta(resultado, texto, i.siglaResultado, i.situacao?.descricaoTipoResultado);
  return {
    identificacao: i.nome || i.nomeFormatadoComOrdem || i.descricao || null,
    especie: /^[A-Z]{2,12}$/.test(sigla) ? sigla : null,
    ementa,
    ...(mencoes.length && { mencoesNaEmenta: mencoes }),
    autoria: i.doma?.autoria || null,
    relatoria: i.siglaRelatorio || i.relatorio || null,
    resultado,
    estadoResultado,
    ...decisaoPauta(estadoResultado, sigla, apreciado),
    apreciado,
    ...(texto && (incluirTextoResultado ? { textoResultado: texto } : { resultadoResumido: true })),
    codigoMateria: codigoPositivo(i.doma?.codigoMateria),
    idProcesso: codigoPositivo(i.doma?.idProcesso),
  };
}

/** Há objetos únicos, listas e envelopes com coleção nula. O envelope não conta como item. */
function colecaoPauta(valor: any, chave: "parte" | "item") {
  const lista = valor && typeof valor === "object" && chave in valor ? valor[chave] : valor;
  return ensureArray(lista).filter(x => x && typeof x === "object" && Object.keys(x).length);
}

function pautaDaReuniao(re: any, incluirTextoResultado: boolean) {
  const materias = new Set<number>();
  const itensPorEspecie: Record<string, number> = {};
  const itensPorEstado: Record<string, number> = {};
  let totalItensPauta = 0, itensSemCodigoMateria = 0, itensComResultado = 0;
  let itensApreciados: number | null = 0;
  const partes = colecaoPauta(re.partes, "parte").map(p => {
    const itens = colecaoPauta(p.itens, "item").map(i => parseItemPauta(i, incluirTextoResultado));
    totalItensPauta += itens.length;
    for (const item of itens) {
      const especie = item.especie ?? "naoIdentificada";
      itensPorEspecie[especie] = (itensPorEspecie[especie] ?? 0) + 1;
      const estado = item.estadoResultado;
      itensPorEstado[estado] = (itensPorEstado[estado] ?? 0) + 1;
      if (estado !== "sem_resultado") itensComResultado++;
      if (item.codigoMateria === null) itensSemCodigoMateria++;
      else materias.add(item.codigoMateria);
      if (item.apreciado === null) itensApreciados = null;
      else if (itensApreciados !== null && item.apreciado) itensApreciados++;
    }
    return {
      parte: p.sequencialFormatado || null,
      titulo: p.nome || p.descricaoTipo || null,
      deliberativa: p.isDeliberativa === "true" || p.isDeliberativa === true,
      evento: p.evento ? {
        finalidade: p.evento.finalidade || null,
        resultado: p.evento.resultadoTexto || null,
        convidados: ensureArray(p.evento.convidados).map((c: any) => c.nome).filter(Boolean),
      } : undefined,
      totalItens: itens.length, itens,
    };
  });
  return {
    totalItensPauta, itensApreciados, itensAdiados: itensPorEstado.adiado ?? 0,
    vistasConcedidas: itensPorEstado.vista_concedida ?? 0, itensPorEspecie, itensPorEstado, itensComResultado,
    totalMateriasDistintas: itensSemCodigoMateria ? null : materias.size, itensSemCodigoMateria, partes,
  };
}

export function registerComissoesTools(server: SenadoToolHost, baseUrl: string) {
  // E1. senado_listar_comissoes
  server.tool(
    "senado_listar_comissoes",
    "Lista colegiados ativos do Senado (SF) e do Congresso (CN). Envie só os filtros, sem `limite` ou `pagina`. `count` soma todos os colegiados filtrados e `porCasaETipo` separa as espécies. `tipo` é amplo e inclui subcomissões. Para contar só as comissões permanentes do Senado use casa=SF e especie='Comissão Permanente'. Cada item traz codigo, sigla, nome, tipo, casa e ativa. Use a sigla e a Casa em senado_obter_comissao.",
    {
      tipo: z.enum(["permanente", "temporaria", "cpi", "mista"]).optional().describe("Tipo: permanente, temporaria, cpi, mista"),
      casa: z.enum(["SF", "CN"]).optional().describe("SF para Senado, CN para Congresso"),
      especie: z.string().trim().min(1).optional().describe("Descrição exata de tipo, ignorando caixa e acentos. Exemplo: Comissão Temporária Interna"),
      ativa: z.boolean().optional().describe("O cadastro só cobre ativos. Não aceita false."),
    },
    async (params) => {
      if (params.ativa === false) return toolError("A ferramenta não aceita ativa=false. O cadastro só cobre colegiados ativos e não traz histórico.", "contrato");
      try {
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_listar_comissoes", { baseUrl }, CACHE_SEMI_STATIC,
          () => lerColegiados(baseUrl),
        );
        let comissoes = cadastroColegiados(response).map(parseComissaoItem);
        if (params.tipo === "mista") {
          // No DescricaoTipoColegiado equals "mista"; the mistas (CMO, CCAI, CMMC, CMCVM,
          // CMMIR and the CMMPVs) are identifiable by "Mista" in the name.
          comissoes = comissoes.filter((c) => normalizeText(c.nome).includes("mista"));
        } else if (params.tipo) {
          const tipoMap: Record<string, string[]> = {
            permanente: ["permanente"],
            temporaria: ["temporária", "temporaria"],
            cpi: ["cpi", "comissão parlamentar de inquérito"],
          };
          const valid = tipoMap[params.tipo] || [];
          comissoes = comissoes.filter((c) => c.tipo && valid.some((t) => c.tipo!.toLowerCase().includes(t)));
        }
        if (params.casa) comissoes = comissoes.filter(c => c.casa === params.casa);
        if (params.especie) comissoes = comissoes.filter(c => normalizeText(c.tipo) === normalizeText(params.especie));
        const grupos = new Map<string, { casa: string | null; tipo: string | null; count: number }>();
        for (const { casa, tipo } of comissoes) {
          const chave = JSON.stringify([casa, tipo]);
          const grupo = grupos.get(chave) ?? { casa, tipo, count: 0 };
          grupo.count++;
          grupos.set(chave, grupo);
        }
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/comissao/lista/colegiados", {
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          cobertura: "Cadastro de colegiados ativos. count inclui todas as espécies e Casas selecionadas." +
            (params.tipo === "mista" ? " O filtro mista procura a palavra no nome do colegiado." : ""),
          count: comissoes.length, porCasaETipo: [...grupos.values()], comissoes,
        }, derivado(prov, "Contagem de colegiados ativos por Casa e tipo após os filtros."));
      } catch (e) {
        return errorFrom(e, "Erro ao listar comissões");
      }
    },
  );

  // E2. senado_obter_comissao (secao: resumo | membros)
  server.tool(
    "senado_obter_comissao",
    "Obtém dados de uma comissão pela `sigla`, conforme `secao` (padrão `resumo`): " +
      "`resumo` → `{ codigo, sigla, nome, tipo, finalidade, presidente, vicePresidente, totalMembros, titulares, suplentes }` (presidente/vice com `nome`/`codigo`/`bancada`). " +
      "`finalidade` só vem preenchida para colegiados temporários (CPIs, comissões temporárias e de medida provisória); para comissões permanentes (CCJ, CAE etc.) a fonte não a publica e o campo vem nulo com um `aviso` — as competências estão no Regimento Interno. " +
      "`membros` → `{ sigla, secao, count, membros }`, cada membro com `codigo`, `nome`, `tipoVaga` (titular/suplente), `ativo` e `dataInicio`. " +
      "A sigla é resolvida internamente para código numérico; descubra-a via `senado_listar_comissoes`.",
    {
      sigla: z.string().min(2).describe("Sigla da comissão (ex: CCJ, CAE)"),
      casa: z.enum(["SF", "CN"]).optional().describe("Casa do colegiado, necessária para siglas ambíguas como PLEN"),
      secao: z.enum(["resumo", "membros"]).optional().default("resumo").describe("resumo (mesa/totais) ou membros (composição completa)"),
    },
    async (params) => {
      try {
        const sigla = params.sigla.toUpperCase();
        const secao = params.secao ?? "resumo";
        const item = await resolverColegiado(sigla, baseUrl, params.casa);
        if (item === "ambigua") return toolError("Sigla ambígua. Informe casa=SF ou casa=CN conforme senado_listar_comissoes.", "contrato");
        if (!item) return toolError(`Comissão com sigla "${sigla}" não encontrada.`, "nao_encontrado");
        const { codigo, casa } = item;

        if (secao === "membros") {
          const membrosPath = `/composicao/comissao/${codigo}`;
          const { value, fetchedAt } = await cachedFetchWithMeta(
            "senado_membros_comissao", { baseUrl, codigo, sigla, casa, ativas: "S" }, CACHE_SEMI_STATIC,
            async () => membrosDaComissao(await upstreamFetch(membrosPath, { ativas: "S" }, baseUrl), codigo, sigla, casa),
          );
          const membros = value.map((m: any) => ({
            codigo: codigoPositivo(m.CodigoMembro || m.CodigoParlamentar),
            nome: m.NomeMembro || "",
            tipoVaga: m.TipoVaga || null,
            ativo: m.IndicadorVagaAtiva === "Sim",
            dataInicio: m.DataInicioMembroVaga || null,
          }));
          const prov = provenanceFor("SENADO_LEGIS", baseUrl, membrosPath, {
            dataset_id: `comissao=${sigla}; codigo=${codigo}`, retrieved_at: fetchedAt,
          });
          return resultWithProvenance({ sigla, secao, count: membros.length, membros }, prov);
        }

        const { path: resumoPath, fetchedAt, colegiado } = await fetchComissaoColegiado(codigo, baseUrl);
        if (!colegiado) return toolError("Dados da comissão não encontrados.", "nao_encontrado");

        const prov = provenanceFor("SENADO_LEGIS", baseUrl, resumoPath, {
          dataset_id: `comissao=${sigla}; codigo=${codigo}`, retrieved_at: fetchedAt,
        });
        return resultWithProvenance(parseComissaoResumo(colegiado, sigla, secao), prov);
      } catch (e) {
        return errorFrom(e, "Comissão não encontrada");
      }
    },
  );

  // E3. senado_reunioes_comissao
  server.tool(
    "senado_reunioes_comissao",
    "Lista reuniões sem limite ou pagina. Informe sigla e um intervalo de até 31 datas inclusivas. Sem datas, usa 14 dias até hoje em Brasília. Com uma só data, inclui 14 dias a partir do início ou até o fim. Filtra por comissão e separa reunioes até hoje das futuras em agendaPrevista, sujeitas a alteração. Confira periodo, count, diasNaoLidos e aviso antes de concluir que não houve reuniões. Procure sigla em senado_listar_comissoes. Passe codigo de uma reunião em codigoReuniao de senado_reuniao_comissao.",
    {
      sigla: z.string().min(2).describe("Sigla da comissão"),
      dataInicio: dataAgendaFalas.optional().describe("Início em AAAA-MM-DD ou AAAAMMDD, por exemplo 2026-12-01."),
      dataFim: dataAgendaFalas.optional().describe("Fim em AAAA-MM-DD ou AAAAMMDD, até 30 dias após o início."),
    },
    async (params) => {
      try {
        const sigla = params.sigla.toUpperCase();
        const invalida = recusarDataInvalida(params.dataInicio, params.dataFim);
        if (invalida) return invalida;
        const hoje = hojeEmBrasilia();
        const df = params.dataFim ? paraISO(params.dataFim)
          : params.dataInicio ? somarDias(paraISO(params.dataInicio), 13) : hoje;
        const di = params.dataInicio ? paraISO(params.dataInicio) : somarDias(df, -13);
        const erro = recusarDataInvalida(di, df) ?? recusarJanelaInvertida(di, df);
        if (erro) return erro;
        if (diasEntre(di, df) > REUNIOES_JANELA_MAX_DIAS) {
          return toolError(
            `A agenda de comissões aceita até ${REUNIOES_JANELA_MAX_DIAS} dias por consulta (limite da fonte), e o período pedido vai de ${dataBR(di)} a ${dataBR(df)} (${diasEntre(di, df)} dias). Divida em consultas de até ${REUNIOES_JANELA_MAX_DIAS} dias.`,
            "contrato",
          );
        }

        const agenda = await lerPeriodoAgenda(di, df, baseUrl);
        const lista = montarReunioesComissao(sigla, { dataInicio: paraCompacta(di), dataFim: paraCompacta(df) }, agenda, hoje);
        if (!lista.count && !lista.agendaPrevista?.count && !agenda.falhas.length) {
          const erroSigla = await conferirSiglaSemAgenda(sigla, baseUrl);
          if (erroSigla) return erroSigla;
          lista.aviso = avisoSemReuniao(sigla, "no período consultado");
        }
        return resultWithProvenance(lista, provenanceReunioesComissao(baseUrl, sigla, di, df, agenda.fetchedAt, hoje));
      } catch (e) {
        return errorFrom(e, "Erro ao obter reuniões da comissão");
      }
    },
  );

  // E5. senado_agenda_comissoes
  server.tool(
    "senado_agenda_comissoes",
    "Obtém a agenda de reuniões de todas as comissões numa data (padrão hoje em Brasília), com filtro opcional `siglaComissao`. Retorna `{ data, siglaComissao, count, reunioes }`, cada reunião com `codigo`, `comissao` (`sigla`, `nome`), `descricao`, `data`, `hora`, `local`, `tipo` e `situacao`. Para o histórico de uma única comissão por período use `senado_reunioes_comissao`; para detalhes de uma reunião use `senado_reuniao_comissao` com o `codigo`.",
    {
      data: dataAgendaFalas.optional().describe("Dia em AAAA-MM-DD ou AAAAMMDD, por exemplo 2026-12-08."),
      siglaComissao: z.string().min(2).optional().describe("Filtrar por comissão específica"),
    },
    async (params) => {
      try {
        const invalida = recusarDataInvalida(params.data);
        if (invalida) return invalida;
        const data = params.data ?? paraCompacta(hojeEmBrasilia());
        const { value, fetchedAt } = await lerAgenda({ inicio: data, fim: data }, baseUrl);
        const sigla = params.siglaComissao?.toUpperCase();
        const reunioes = sigla ? value.filter(r => r.comissao.sigla.toUpperCase() === sigla) : value;
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, `/comissao/agenda/${data}`, {
          reference_period: carimboDoDia(data), retrieved_at: fetchedAt,
        });
        return resultWithProvenance(
          { data, siglaComissao: params.siglaComissao || null, count: reunioes.length, reunioes },
          prov,
        );
      } catch (e) {
        return errorFrom(e, "Erro ao obter agenda das comissões");
      }
    },
  );

  // E6. senado_reuniao_comissao
  server.tool(
    "senado_reuniao_comissao",
    "Detalha uma reunião de comissão por codigoReuniao ou sigla. Só com sigla, escolhe a última realizada nos últimos 14 dias e lista outrasReunioes. Com sigla e data, pede o código se houver várias. Sem registro no dia, encontrada=false e ultimaReuniao se localizada nos 14 dias anteriores. Se precisar continuar, use argumentosReunioesAnteriores em senado_reunioes_comissao e confira diasNaoLidos. Confira totalItensPauta, itensApreciados, itensAdiados e vistasConcedidas. Em REQ, mencoesNaEmenta indica citação textual, sem presumir vínculo formal. itensPorEspecie e itensPorEstado contam ocorrências. Cada item traz identificacao, especie, ementa, autoria, relatoria (proposta), resultado, estadoResultado, apreciado, codigoMateria e idProcesso. Aprovar relatório não equivale a aprovar a matéria. Confira objetoDecisao e atoDecisao em cada item. Se nulos, leia o resultado sem presumir aprovação. Para ler o texto disponível, use incluirTextoResultado=true. Para presença, consulte a ata (urlAta) quando publicada. A API não fornece a lista de presença. Votos nominais (senado_votacao_comissao no perfil completo) e falas (senado_notas_taquigraficas com tipo=reuniao) dão indícios de participação. Obtenha o código em senado_reunioes_comissao ou, no perfil completo, em senado_agenda_comissoes.",
    {
      codigoReuniao: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Código da reunião (campo 'codigo' na agenda). Sem ele, informe sigla e, opcionalmente, data."),
      sigla: z.string().min(2).optional().describe("Sigla da comissão (ex.: CAE) — alternativa ao código"),
      data: dataAgendaFalas.optional().describe("Com sigla, dia em AAAA-MM-DD ou AAAAMMDD, por exemplo 2026-12-08."),
      incluirTextoResultado: z.boolean().optional().describe("Inclui a deliberação integral disponível em cada item. Use codigoMateria para a matéria e idProcesso para o processo."),
    },
    async (params) => {
      let codigo = params.codigoReuniao;
      try {
        // Caminho por sigla: resolve o código internamente. Existe porque a
        // ferramenta falhou em 74 de 74 chamadas com o código como única
        // entrada — quem pergunta tem uma sigla e uma data, não um inteiro
        // interno. Ver src/tools/resolver-reuniao.ts.
        if (params.codigoReuniao !== undefined && (params.sigla || params.data)) {
          return toolError("Informe codigoReuniao sozinho ou use sigla com data opcional.", "contrato");
        }
        const invalida = recusarDataInvalida(params.data);
        if (invalida) return invalida;
        let outrasReunioes: ReturnType<typeof resumoDaReuniao>[] | undefined;
        let fonteAgenda: { inicio: string; fim: string; fetchedAt: string } | undefined;
        if (codigo === undefined) {
          const sigla = (params.sigla || "").toUpperCase();
          if (!sigla) {
            return toolError(
              "Informe `codigoReuniao`, ou `sigla` da comissão (com `data`, opcional). " +
                "Sem nenhum dos dois não há o que detalhar.",
              "contrato",
            );
          }
          const df = params.data ? paraISO(params.data) : hojeEmBrasilia();
          const di = params.data ? df : somarDias(df, -13);
          const agenda = await lerPeriodoAgenda(di, df, baseUrl);
          if (agenda.falhas.length) throw agenda.falhas[0].erro;
          const candidatas = reunioesDaSigla(agenda.reunioes, sigla);
          if (!candidatas.length) {
            const erroSigla = await conferirSiglaSemAgenda(sigla, baseUrl);
            if (erroSigla) return erroSigla;
          }
          if (params.data) {
            const escolha = escolherReuniao(candidatas, sigla, dataBR(df));
            if (escolha.tipo === "ambigua") return toolError(escolha.mensagem, escolha.classe);
            if (escolha.tipo === "nenhuma") return await ausenciaNoDia(sigla, df, baseUrl, agenda.fetchedAt);
            codigo = escolha.codigo;
          } else {
            const ultima = ultimaRealizada(candidatas);
            outrasReunioes = candidatas.filter(r => r.codigo !== ultima?.codigo).map(resumoDaReuniao);
            if (!ultima) {
              const resumo = candidatas.length ? "Nenhuma reunião consta como realizada nos últimos 14 dias."
                : avisoSemReuniao(sigla, "nos últimos 14 dias");
              const inicioAmpliado = somarDias(df, -REUNIOES_JANELA_MAX_DIAS);
              const aviso = resumo + ` Período consultado de ${dataBR(di)} a ${dataBR(df)}.` +
                ` Para ampliar a busca, use senado_reunioes_comissao com sigla=${sigla},` +
                ` dataInicio=${paraCompacta(inicioAmpliado)} e dataFim=${paraCompacta(df)}.`;
              const prov = provenanceReunioesComissao(baseUrl, sigla, di, df, agenda.fetchedAt, df);
              return anexarClasse(resultWithProvenance({ encontrada: false, sigla, aviso, outrasReunioes }, prov),
                { classe: "nao_encontrado" });
            }
            codigo = ultima.codigo;
            if (agenda.fetchedAt) fonteAgenda = { inicio: di, fim: df, fetchedAt: agenda.fetchedAt };
          }
        }
        const reuniaoPath = `/comissao/reuniao/${codigo}`;
        const { value: re, fetchedAt } = await cachedFetchWithMeta(
          "senado_reuniao_comissao",
          { baseUrl, codigo },
          CACHE_ON_DEMAND,
          async () => {
            const resposta = await upstreamFetch(reuniaoPath, {}, baseUrl);
            const registro: any = digObjectRoot(resposta, [["DetalheReuniao", "reuniao"], ["reuniao"]], "detalhe da reunião");
            if (codigoPositivo(registro.codigo) !== codigo) {
              throw new RootNotFoundError("detalhe da reunião",
                `Estrutura inesperada da fonte. Código ausente ou divergente na reunião ${codigo}.`);
            }
            if (!registro.dataInicio && !registro.descricao && !registro.colegiadoCriador?.sigla) {
              throw new RootNotFoundError("detalhe da reunião");
            }
            return registro;
          },
        );
        const com = re.colegiadoCriador || {};
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, reuniaoPath, {
          dataset_id: `codigoReuniao=${codigo}`,
          reference_period: re.dataInicio ? String(re.dataInicio).split("T")[0] : undefined,
          retrieved_at: fonteAgenda ? maisAntigo([fetchedAt, fonteAgenda.fetchedAt]) : fetchedAt,
          ...(fonteAgenda && { field_sources: [{
            fields: ["outrasReunioes"], source_url: baseUrl.replace(/\/$/, "") + caminhoAgenda(fonteAgenda),
            retrieved_at: fonteAgenda.fetchedAt, dataset_id: "agenda de comissões",
          }] }),
        });
        const pauta = pautaDaReuniao(re, params.incluirTextoResultado ?? false);
        return resultWithProvenance({
          ...(outrasReunioes && { outrasReunioes }),
          codigo,
          titulo: re.titulo || re.descricao || null,
          comissao: { sigla: com.sigla || null, nome: com.nome || null, casa: com.siglaCasa || null },
          data: re.dataInicio ? String(re.dataInicio).split("T")[0] : null,
          hora: re.dataInicio ? String(re.dataInicio).split("T")[1]?.slice(0, 5) || null : null,
          local: re.local || null,
          situacao: re.situacao || null,
          // Upstream sends these as the strings "true"/"false" (some legacy paths use "S").
          realizada: toBool(re.realizada) || re.realizada === "S",
          secreta: toBool(re.secreta) || re.secreta === "S",
          tipoPresenca: re.tipoPresenca || null,
          presidente: re.presidente?.nome || re.presidente || null,
          urlPauta: re.urlUltimaPautaCheiaPublicada || re.urlUltimaPautaSimplesPublicada || null,
          urlResultado: re.urlUltimoResultadoPublicado || null,
          urlAta: re.urlUltimaAtaPublicada || null,
          avisoResultado: "Relatoria indica a proposta. O resultado da comissão não comprova promulgação. Aprovar relatório não implica aprovar a matéria. " +
            "Itens, resultados e itens apreciados não medem o número de deliberações ou votações." +
            (params.incluirTextoResultado ? "" : " Para itens com resultadoResumido, use incluirTextoResultado=true.") +
            (pauta.totalItensPauta ? "" : " A ausência de itens não comprova ausência de atividade. Confira os eventos das partes."),
          ...pauta,
        }, derivado(prov, "Cada ocorrência na pauta conta uma vez, inclusive repetições. A espécie vem da sigla, o estado do rótulo de resultado e a apreciação do campo apreciado. Matérias distintas usam codigoMateria. Totais com dados incompletos ficam nulos."));
      } catch (e) {
        // Corpo vazio neste endpoint é "não existe", não erro transitório. O
        // upstreamFetch marca vazio como 502 retryable, o que vale para a
        // maioria dos endpoints e mandava o agente repetir uma chamada que
        // nunca ia funcionar.
        if (codigo !== undefined && ehReuniaoInexistente(e)) {
          return toolError(mensagemCodigoInexistente(codigo), "nao_encontrado");
        }
        if (e instanceof RootNotFoundError) return toolError(e.message, "fonte");
        return errorFrom(e, "Falha na leitura da reunião de comissão");
      }
    },
  );

  // E7. senado_requerimentos_cpi
  server.tool(
    "senado_requerimentos_cpi",
    "Lista requerimentos pela sigla da CPI em atividade (senado_listar_comissoes com tipo=cpi). Comece em pagina=0 e mantenha tamanho (5 a 30, padrão 20). recebidosNaPagina conta os registros da fonte nessa página e count os itens em requerimentos nesta parte. O total é desconhecido. Copie argumentosProximaParte até null na mesma página. Só então, se houver argumentosProximaPagina, use-os para verificar se há mais registros. Reúna fragmento.texto em ordem para recuperar um registro extenso. Uma página cheia pode ser a última. Em situacaoFonte, sem_corpo significa que não houve coleção para ler e colecao_vazia significa que a página veio vazia. Em ambos os casos, total=null. Não afirme inexistência, fim da lista nem identifique o primeiro requerimento sem registro.",
    {
      siglaCpi: z.string().trim().min(3).regex(/^[A-Za-z0-9-]+$/).describe("Sigla da CPI, como CPIVD ou CPIPED"),
      pagina: z.number().int().min(0).max(PAGINA_MAX_CPI).optional().default(0).describe("Página na fonte, a partir de 0"),
      tamanho: z.number().int().min(5).max(30).optional().default(TAMANHO_CPI).describe("De 5 a 30 por página. Use tamanho=20 e mantenha nas próximas páginas."),
      parte: z.number().int().min(1).optional().default(1).describe("Parte da mesma página, a partir de 1"),
    },
    async (params) => {
      try {
        const sigla = params.siglaCpi.toUpperCase();
        const { pagina, tamanho, parte } = params;
        const path = `/comissao/cpi/${sigla}/requerimentos`;
        const consulta: Record<string, string> = { pagina: String(pagina) };
        if (tamanho !== TAMANHO_CPI) consulta.tamanho = String(tamanho);
        // Só a coleção validada, inclusive [], pode entrar no cache. Um corpo
        // vazio não comprova ausência e precisa permitir uma nova leitura imediata.
        let semCorpo = false;
        const { value: requerimentos, fetchedAt } = await cachedFetchWithMeta(
          "senado_requerimentos_cpi", { baseUrl, sigla, pagina, tamanho, formato: 2 }, CACHE_DYNAMIC,
          async () => paginaDeRequerimentos(await upstreamFetch(path, consulta, baseUrl)),
        ).catch((e: unknown) => {
          if (!(e instanceof UpstreamError && e.message.endsWith("Resposta upstream vazia"))) throw e;
          semCorpo = true;
          return { value: [], fetchedAt: new Date().toISOString() };
        });
        const dados = buildRequerimentosCpiResult(sigla, pagina, requerimentos, tamanho, parte);
        dados.situacaoFonte = semCorpo ? "sem_corpo" : requerimentos.length ? "registros" : "colecao_vazia";
        if (semCorpo) {
          dados.aviso = "A fonte respondeu sem corpo. Isso não significa que a CPI não tenha requerimentos. " +
            "Não é possível confirmar o primeiro requerimento, o total nem a próxima página. " +
            "Consulte a página oficial da comissão ou retome esta página quando a fonte voltar a fornecer registros.";
        }
        if (!semCorpo && parte > 1 && !dados.primeiroRegistro) {
          return toolError(`A página ${pagina} não tem parte ${parte}. Informe parte=1 e siga proximaParte.`, "contrato");
        }
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, `${path}.json?${new URLSearchParams(consulta)}`, {
          dataset_id: `cpi=${sigla}; pagina=${pagina}; tamanho=${tamanho}`, retrieved_at: fetchedAt,
        });
        return resultWithProvenance(dados, derivado(prov,
          "Contagem dos registros recebidos na página e dos itens entregues nesta parte. A sugestão de outra página depende do tamanho solicitado."));
      } catch (e) {
        const situacaoFonte = e instanceof ColecaoCpiAusente ? "colecao_ausente"
          : e instanceof RootNotFoundError ? "colecao_invalida"
          : e instanceof UpstreamError && e.message.endsWith("Resposta upstream não é JSON válido") ? "json_invalido"
          : undefined;
        if (situacaoFonte) {
          const aviso = "Não foi possível ler os requerimentos. O total e a existência da próxima página são desconhecidos.";
          const erro = toolError(e instanceof Error ? e.message : aviso, "fonte", false, aviso);
          Object.assign(erro.structuredContent, { total: null, situacaoFonte, aviso });
          erro.content[0].text = JSON.stringify(erro.structuredContent);
          return erro;
        }
        return errorFrom(e, "Erro ao obter requerimentos da CPI");
      }
    },
  );

  // E8. senado_distribuicao_materias
  server.tool(
    "senado_distribuicao_materias",
    "Ranqueia parlamentares pela quantidade de matérias numa comissão (`siglaComissao`), medindo carga de trabalho legislativo. `tipo` escolhe o eixo: `autoria` (matérias de autoria; padrão) ou `relatoria` (matérias relatadas). Retorna `{ siglaComissao, tipo, count, parlamentares }` ordenado por `quantidade` desc, sem paginação (`count` 0 quando a comissão não tem registros), cada item com `codigo`, `nome`, `partido`, `uf` e `quantidade`. `codigoParlamentar` restringe a um parlamentar e **só tem efeito em `tipo=autoria`** (ignorado em relatoria). Descubra a `sigla` via `senado_listar_comissoes`; use o `codigo` do parlamentar em `senado_obter_senador`. Para a lista das matérias em si (não a contagem) use `senado_buscar_materias`.",
    {
      siglaComissao: z.string().min(2).describe("Sigla da comissão (ex: CCJ, CAE)"),
      tipo: z.enum(["autoria", "relatoria"]).optional().default("autoria").describe("autoria = matérias de autoria por parlamentar (padrão); relatoria = matérias relatadas"),
      codigoParlamentar: z.number().int().positive().optional().describe("Restringe a um parlamentar — efetivo apenas em tipo=autoria (ignorado em relatoria)"),
    },
    async (params) => {
      try {
        const sigla = params.siglaComissao.toUpperCase();
        const tipo = params.tipo ?? "autoria";
        let parlamentares: any[];
        let fetchedAt: string;
        let path: string;
        if (tipo === "autoria") {
          path = "/materia/distribuicao/autoria";
          const qp: Record<string, string> = { siglaComissao: sigla };
          if (params.codigoParlamentar) qp.codParlamentar = String(params.codigoParlamentar);
          const { value: response, fetchedAt: fa } = await cachedFetchWithMeta(
            "senado_distribuicao_materias",
            { tipo, ...qp },
            CACHE_DYNAMIC,
            () => upstreamFetch(path, qp, baseUrl),
          );
          fetchedAt = fa;
          const comissoes = colecaoOficial(response,
            ["ParlamentarcomMaterianaComissao.Comissoes.Comissao"], "distribuição por autoria");
          parlamentares = comissoes.flatMap(c => colecaoOficial(c, ["Parlamentares.Parlamentar"],
            "parlamentares na distribuição por autoria")).map((p: any) => ({
            codigo: parseInt(p.Codigo || "0") || null,
            nome: p.Nome || "",
            partido: p.SiglaPartido || null,
            uf: typeof p.Uf === "string" ? p.Uf : (Array.isArray(p.Uf) ? p.Uf[0] : null),
            quantidade: parseInt(p.Quantidade || "0"),
          }));
        } else {
          path = `/materia/distribuicao/relatoria/${sigla}`;
          const { value: response, fetchedAt: fa } = await cachedFetchWithMeta(
            "senado_distribuicao_materias",
            { tipo, sigla },
            CACHE_DYNAMIC,
            () => upstreamFetch(path, {}, baseUrl),
          );
          fetchedAt = fa;
          // Upstream emits one row per (parlamentar, UnidadeTramitacaoAtual), so a relator
          // can appear more than once. Aggregate by CodigoParlamentar (sum Quantidade) and
          // strip the honorific so names match the autoria axis.
          const acc = new Map<string, { codigo: number | null; nome: string; partido: string | null; uf: string | null; quantidade: number }>();
          for (const p of colecaoOficial(response, ["DistribuicaodeRelatoria.Totais.Parlamentares"], "distribuição de relatorias")) {
            const pp = p as any;
            const codigo = parseInt(pp.CodigoParlamentar || "0") || null;
            const key = String(codigo ?? pp.Parlamentar ?? "");
            const qtd = parseInt(pp.Quantidade || "0");
            const existing = acc.get(key);
            if (existing) {
              existing.quantidade += qtd;
            } else {
              acc.set(key, {
                codigo,
                nome: (pp.Parlamentar || "").replace(/^Senador(a)?\s+/i, "").trim(),
                partido: pp.Partido || null,
                uf: typeof pp.Uf === "string" ? pp.Uf : (Array.isArray(pp.Uf) ? pp.Uf[0] : null),
                quantidade: qtd,
              });
            }
          }
          parlamentares = [...acc.values()];
        }
        parlamentares.sort((a, b) => b.quantidade - a.quantidade);
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          dataset_id: `comissao=${sigla}; tipo=${tipo}`, retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          siglaComissao: sigla,
          tipo,
          count: parlamentares.length,
          parlamentares,
        }, provenanceDaDistribuicao(prov, tipo));
      } catch (e) {
        return errorFrom(e, "Erro ao obter distribuição de matérias");
      }
    },
  );
}
