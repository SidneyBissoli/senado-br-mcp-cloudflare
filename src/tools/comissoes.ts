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
import { cachedFetch, cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch, UpstreamError } from "../throttle/upstream.js";
import { toolError, errorFrom, ensureArray, safeInt, toBool, normalizeText } from "../utils/validation.js";
import { digArrayRoot } from "../utils/upstream-parse.js";
import { escolherReuniao, ehReuniaoInexistente, mensagemCodigoInexistente } from "./resolver-reuniao.js";
import { NOTA_DERIVACAO_SOMAS, derivado, derivadoSe, provenanceFor, resultWithProvenance, type Provenance } from "../utils/provenance.js";
import { CACHE_SEMI_STATIC, CACHE_DYNAMIC, CACHE_ON_DEMAND, MAX_RESPONSE_SIZE_LARGE } from "../types.js";
import {
  avisoDeFatiasNaoLidas, carimboDaJanela, carimboDoDia, dataBR, diasEntre, fatiar, hojeEmBrasilia, lerFatias,
  paraCompacta, paraISO, recusarJanelaInvertida, relogioJanela, type Fatia,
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

/**
 * Monta o payload de `senado_requerimentos_cpi`, anexando `aviso` quando a
 * lista vem vazia (upstream degenerado — ver REQUERIMENTOS_CPI_AVISO_VAZIO).
 */
export function buildRequerimentosCpiResult(sigla: string, pagina: number, requerimentos: any[]) {
  const count = requerimentos.length;
  const payload: Record<string, unknown> = { siglaCpi: sigla, pagina, count, requerimentos };
  if (count === 0) payload.aviso = REQUERIMENTOS_CPI_AVISO_VAZIO;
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

/** Resolve a committee sigla to its numeric code via the list endpoint. */
export async function resolveComissaoCodigo(sigla: string, baseUrl: string, casa?: string): Promise<number | "ambigua" | null> {
  const response = await cachedFetch("senado_listar_comissoes", {}, CACHE_SEMI_STATIC, () =>
    upstreamFetch("/comissao/lista/colegiados", {}, baseUrl),
  );
  const comissoes = digArrayRoot(response, [["ListaColegiados", "Colegiados", "Colegiado"]], "cadastro de comissões");
  const upper = sigla.toUpperCase();
  const candidatas = comissoes.map(parseComissaoItem).filter(c =>
    c.sigla.toUpperCase() === upper && (!casa || c.casa === casa));
  if (candidatas.length > 1) return "ambigua";
  return candidatas[0]?.codigo || null;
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
  const { value: response, fetchedAt } = await cachedFetchWithMeta(
    "senado_obter_comissao", { codigo }, CACHE_SEMI_STATIC,
    () => upstreamFetch(path, {}, baseUrl),
  );
  const r = response as any;
  const colegiado = ensureArray(r?.ComissoesCongressoNacional?.Colegiados?.Colegiado)[0];
  return { path, fetchedAt, colegiado };
}

/** Um dia de `/comissao/agenda/{data}` lido por `senado_reunioes_comissao`. */
export interface ParteAgenda {
  /** `AAAA-MM-DD`. */
  data: string;
  fetchedAt: string;
  fromCache: boolean;
}

/**
 * Janela máxima de `senado_reunioes_comissao`, em dias corridos (fim − início). A fonte documenta
 * "Máximo de 30 dias" para `/comissao/agenda/{di}/{df}` e, acima disso, CORTA CALADA: entrega só
 * ~30 dias a partir do início, com HTTP 200 (medido em 30/10/2026: 01/08→até 01/09, 02/08→até
 * 02/09; início em 01/01 = vazio até abril, porque janeiro é recesso). A tool lê dia a dia.
 */
export const REUNIOES_JANELA_MAX_DIAS = 30;

/**
 * Teto de tamanho da leitura de UM dia da agenda (`/comissao/agenda/{data}`). A agenda traz
 * todas as comissões com a pauta inteira embutida: a maioria dos dias pesa 0,1–1,4 MB, mas dia
 * cheio passa de 5 MB (medido em 30/10/2026: 05/02/2026 = 7,7 MB, 26/02/2026 = 6,8 MB) e, com o
 * teto padrão, saía em `diasNaoLidos`. Um dia não se divide mais; usa o teto dos datasets grandes.
 */
export const AGENDA_DIA_MAX_BYTES = MAX_RESPONSE_SIZE_LARGE;

export const AVISO_AGENDA_PREVISTA =
  "Reuniões marcadas para depois de hoje: são previsão e podem mudar (ser canceladas, suspensas ou " +
  "remarcadas — em set/2026, 9 de 37 reuniões marcadas não ocorreram como previsto). A fonte só traz o " +
  "que já foi agendado; ausência aqui não quer dizer que não haverá reunião.";

/** Reunião de `/comissao/agenda/{data}` no formato da tool. */
export function parseReuniaoDaAgenda(re: any) {
  return {
    codigo: parseInt(re.codigo || "0"),
    descricao: re.descricao || re.titulo || "",
    data: re.dataInicio ? String(re.dataInicio).split("T")[0] : "",
    hora: re.dataInicio ? String(re.dataInicio).split("T")[1]?.slice(0, 5) || null : null,
    local: re.local || null,
    tipo: re.tipo?.descricao || null,
    situacao: re.situacao || null,
  };
}

/**
 * Payload de `senado_reunioes_comissao` a partir das agendas diárias já lidas. Filtra pela
 * comissão CRIADORA (uma reunião de outra comissão pode citar esta no conteúdo — medido em
 * 30/10/2026: a 14880 é da CAS e cita a CCJ), separa o que é depois de hoje em `agendaPrevista`
 * (previsão, não fato) e diz os dias que a fonte não entregou.
 */
export function montarReunioesComissao(
  sigla: string,
  periodo: { dataInicio: string; dataFim: string },
  agendas: ReadonlyArray<{ data: string; reunioes: any[] }>,
  falhas: ReadonlyArray<{ fatia: Fatia }>,
  hoje: string,
) {
  const vistas = new Set<number>();
  const todas = agendas
    .flatMap((a) => a.reunioes)
    .filter((re: any) => (re.colegiadoCriador?.sigla || "").toUpperCase() === sigla)
    .map(parseReuniaoDaAgenda)
    // A mesma reunião pode aparecer na agenda de dois dias (continuação); conta uma vez.
    .filter((r) => (vistas.has(r.codigo) ? false : (vistas.add(r.codigo), true)))
    .sort((a, b) => `${a.data} ${a.hora ?? ""}`.localeCompare(`${b.data} ${b.hora ?? ""}`));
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

/**
 * Proveniência de `senado_reunioes_comissao`. A agenda é lida um dia por vez, cada dia numa
 * entrada de cache própria (a mesma de `senado_agenda_comissoes`); o topo leva o instante da
 * leitura MAIS ANTIGA (adaptador, contrato §3) e o `dataset_id` diz que a leitura foi dia a dia.
 * Até a 3.24.0 a janela inteira ia num pedido só e a fonte cortava calada em ~30 dias.
 */
export function provenanceReunioesComissao(
  baseUrl: string,
  sigla: string,
  di: string,
  df: string,
  dias: ParteAgenda[],
  hoje: string,
) {
  const inicio = paraISO(di);
  const fim = paraISO(df);
  const maisAntiga = dias.reduce<ParteAgenda | undefined>(
    (velha, d) => (!velha || Date.parse(d.fetchedAt) < Date.parse(velha.fetchedAt) ? d : velha),
    undefined,
  );
  return provenanceFor("SENADO_LEGIS", baseUrl, `/comissao/agenda/${paraCompacta(inicio)}`, {
    dataset_id: `comissao=${sigla}; agenda lida dia a dia (${dias.length} ${dias.length === 1 ? "dia" : "dias"}, ${inicio} a ${fim})`,
    reference_period: carimboDaJanela(inicio, fim, hoje),
    retrieved_at: maisAntiga?.fetchedAt,
  });
}

/**
 * `senado_distribuicao_materias` (contract v1.3): in `relatoria` the source sends one row per
 * (parlamentar, unidade) and the server sums `Quantidade` per parlamentar — derived; in `autoria`
 * each count is the source's own (ordering only).
 */
export const provenanceDaDistribuicao = (prov: Provenance, tipo: string): Provenance =>
  derivadoSe(prov, tipo === "relatoria", NOTA_DERIVACAO_SOMAS);

/** A decisão e o parecer são campos distintos. As duas chaves também são independentes. */
export function parseItemPauta(i: any, incluirTextoResultado = false) {
  const texto = i.resultado?.texto;
  return {
    identificacao: i.nome || i.nomeFormatadoComOrdem || i.descricao || null,
    ementa: i.doma?.ementa || i.ementa || null,
    autoria: i.doma?.autoria || null,
    relatoria: i.siglaRelatorio || i.relatorio || null,
    resultado: (typeof i.resultado === "object" ? i.resultado?.descricao : i.resultado) ||
      i.descricaoResultado || i.siglaResultado || null,
    ...(texto && (incluirTextoResultado ? { textoResultado: texto } : { resultadoResumido: true })),
    codigoMateria: safeInt(i.doma?.codigoMateria) || null,
    idProcesso: safeInt(i.doma?.idProcesso) || null,
  };
}

export function registerComissoesTools(server: SenadoToolHost, baseUrl: string) {
  // E1. senado_listar_comissoes
  server.tool(
    "senado_listar_comissoes",
    "Lista colegiados ativos do Senado (SF) e do Congresso (CN). `count` soma todos os colegiados filtrados e `porCasaETipo` separa as espécies. `tipo` é amplo e inclui subcomissões. Para contar só as comissões permanentes do Senado use casa=SF e especie='Comissão Permanente'. Cada item traz codigo, sigla, nome, tipo, casa e ativa. Use a sigla e a Casa em senado_obter_comissao.",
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
          "senado_listar_comissoes", {}, CACHE_SEMI_STATIC,
          () => upstreamFetch("/comissao/lista/colegiados", {}, baseUrl),
        );
        const r = response as any;
        let comissoes = ensureArray(
          r?.ListaColegiados?.Colegiados?.Colegiado,
        ).map(parseComissaoItem);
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
        const codigo = await resolveComissaoCodigo(sigla, baseUrl, params.casa);
        if (codigo === "ambigua") return toolError("Sigla ambígua. Informe casa=SF ou casa=CN conforme senado_listar_comissoes.", "contrato");
        if (!codigo) return toolError(`Comissão com sigla "${sigla}" não encontrada.`, "nao_encontrado");

        if (secao === "membros") {
          const membrosPath = `/composicao/comissao/${codigo}`;
          const { value: response, fetchedAt } = await cachedFetchWithMeta(
            "senado_membros_comissao", { codigo, ativas: "S" }, CACHE_SEMI_STATIC,
            // Endpoint requires the `ativas` query param (400 otherwise) and answers
            // under ComposicaoAtivaComissaoSf.
            () => upstreamFetch(membrosPath, { ativas: "S" }, baseUrl),
          );
          const membros = digArrayRoot(
            response,
            [
              ["ComposicaoAtivaComissaoSf", "ComposicaoComissao", "Membros", "Membro"],
              ["UltimaComposicaoComissaoSf", "ComposicaoComissao", "Membros", "Membro"],
            ],
            "senado_obter_comissao:membros",
          ).map((m: any) => ({
            codigo: safeInt(m.CodigoMembro || m.CodigoParlamentar) || null,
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
    "Lista reuniões de uma comissão (pela `sigla`) num intervalo `dataInicio`/`dataFim` (YYYYMMDD) de até 30 dias; sem datas, usa os últimos 14 dias. A fonte só entrega 30 dias por pedido (e cortava o resto calada), então janelas maiores são recusadas: divida períodos longos em chamadas de até 30 dias. A agenda é lida um dia por vez; um dia que a fonte não entregar aparece em `diasNaoLidos`, com `aviso`. Retorna `{ sigla, periodo, count, reunioes, agendaPrevista?, diasNaoLidos?, aviso? }`, cada reunião com `codigo`, `descricao`, `data`, `hora`, `local`, `tipo` e `situacao`. `reunioes` traz só as de até hoje; quando o período chega ao futuro, as marcadas para depois de hoje vêm à parte em `agendaPrevista` (`count`, `reunioes`, `aviso`) — são previsão e podem mudar. Descubra a `sigla` via `senado_listar_comissoes`; use o `codigo` retornado em `senado_reuniao_comissao` para os detalhes da pauta.",
    {
      sigla: z.string().min(2).describe("Sigla da comissão"),
      dataInicio: z.string().regex(/^\d{8}$/).optional().describe("Data início (YYYYMMDD)"),
      dataFim: z.string().regex(/^\d{8}$/).optional().describe("Data fim (YYYYMMDD); no máximo 30 dias depois do início"),
    },
    async (params) => {
      try {
        const sigla = params.sigla.toUpperCase();
        const invertida = recusarJanelaInvertida(params.dataInicio, params.dataFim);
        if (invertida) return invertida;
        // Default to the last 14 days when no dates are given.
        const agora = relogioJanela.agora();
        const inicio14 = new Date(agora);
        inicio14.setDate(inicio14.getDate() - 14);
        const di = paraISO(params.dataInicio || formatDateYMD(inicio14));
        const df = paraISO(params.dataFim || formatDateYMD(agora));
        if (diasEntre(di, df) > REUNIOES_JANELA_MAX_DIAS) {
          return toolError(
            `A agenda de comissões aceita até ${REUNIOES_JANELA_MAX_DIAS} dias por consulta (limite da fonte), e o período pedido vai de ${dataBR(di)} a ${dataBR(df)} (${diasEntre(di, df)} dias). Divida em consultas de até ${REUNIOES_JANELA_MAX_DIAS} dias.`,
            "contrato",
          );
        }
        const hoje = hojeEmBrasilia();

        // One day per read: a day of the agenda for ALL committees is the smallest unit the source
        // serves (most days 0.1–1.4 MB, a full day up to ~8 MB — see AGENDA_DIA_MAX_BYTES). The
        // cache entry is the one `senado_agenda_comissoes` uses for that day.
        const { lidas, falhas } = await lerFatias(fatiar(di, df, "dia"), async (f) => {
          const data = paraCompacta(f.inicio);
          const res = await cachedFetchWithMeta(
            "senado_agenda_comissoes",
            { data },
            CACHE_DYNAMIC,
            () => upstreamFetch(`/comissao/agenda/${data}`, {}, baseUrl, { maxSize: AGENDA_DIA_MAX_BYTES }),
          );
          return { ...res, data: f.inicio };
        });
        if (lidas.length === 0 && falhas.length > 0) throw falhas[0].erro;
        const agendas = lidas.map(({ valor }) => ({
          data: valor.data,
          reunioes: ensureArray((valor.value as any)?.AgendaReuniao?.reunioes?.reuniao),
        }));
        const dias: ParteAgenda[] = lidas.map(({ valor }) => ({
          data: valor.data,
          fetchedAt: valor.fetchedAt,
          fromCache: valor.fromCache,
        }));
        const prov = provenanceReunioesComissao(baseUrl, sigla, di, df, dias, hoje);
        return resultWithProvenance(
          montarReunioesComissao(sigla, { dataInicio: paraCompacta(di), dataFim: paraCompacta(df) }, agendas, falhas, hoje),
          prov,
        );
      } catch (e) {
        return errorFrom(e, "Erro ao obter reuniões da comissão");
      }
    },
  );

  // E5. senado_agenda_comissoes
  server.tool(
    "senado_agenda_comissoes",
    "Obtém a agenda de reuniões de todas as comissões numa data (`data` YYYYMMDD; padrão: hoje), com filtro opcional `siglaComissao`. Retorna `{ data, siglaComissao, count, reunioes }`, cada reunião com `codigo`, `comissao` (`sigla`, `nome`), `descricao`, `data`, `hora`, `local`, `tipo` e `situacao`. Para o histórico de uma única comissão por período use `senado_reunioes_comissao`; para detalhes de uma reunião use `senado_reuniao_comissao` com o `codigo`.",
    {
      data: z.string().regex(/^\d{8}$/).optional().describe("Data específica (YYYYMMDD)"),
      siglaComissao: z.string().min(2).optional().describe("Filtrar por comissão específica"),
    },
    async (params) => {
      try {
        const data = params.data || formatDateYMD(new Date());
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_agenda_comissoes", { data }, CACHE_DYNAMIC,
          () => upstreamFetch(`/comissao/agenda/${data}`, {}, baseUrl, { maxSize: AGENDA_DIA_MAX_BYTES }),
        );
        const r = response as any;
        let reunioes = ensureArray(r?.AgendaReuniao?.reunioes?.reuniao).map((re: any) => {
          const com = re.colegiadoCriador || {};
          return {
            codigo: parseInt(re.codigo || "0"),
            comissao: { sigla: com.sigla || "", nome: com.nome || "" },
            descricao: re.descricao || re.titulo || "",
            data: re.dataInicio ? re.dataInicio.split("T")[0] : "",
            hora: re.dataInicio ? re.dataInicio.split("T")[1]?.slice(0, 5) || null : null,
            local: re.local || null,
            tipo: re.tipo?.descricao || null,
            situacao: re.situacao || null,
          };
        });
        if (params.siglaComissao) {
          const s = params.siglaComissao.toUpperCase();
          reunioes = reunioes.filter((r: any) => r.comissao.sigla.toUpperCase() === s);
        }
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
    "Detalha uma reunião de comissão. Aceita DOIS caminhos: o `codigoReuniao` direto, ou `sigla` da comissão mais `data` (YYYYMMDD) — neste segundo caso a ferramenta resolve o código sozinha, e devolve as candidatas quando o dia tem mais de uma reunião. Retorna um objeto com `codigo`, `titulo`, `comissao`, `data`, `hora`, `local`, `situacao`, `realizada`, `secreta`, `tipoPresenca` (presencial/semipresencial), `presidente`, links `urlPauta`/`urlResultado`/`urlAta` e `partes` (cada parte com `evento` e `itens` apreciados: `identificacao`, `ementa`, `autoria`, `relatoria` (proposta), `resultado` (decisão da comissão), `codigoMateria` e `idProcesso`. Use `incluirTextoResultado=true` para ler a deliberação integral disponível). A API NÃO publica lista de presença da reunião (só presidente e eventuais convidados): consulte a ata oficial (`urlAta`, quando publicada). Votos nominais (`senado_votacao_comissao` no perfil completo) e falas (`senado_notas_taquigraficas` com `tipo=reuniao`) dão indícios de participação. Sem código à mão, prefira `sigla` + `data`; o `codigoReuniao` também sai de `senado_reunioes_comissao` ou, no perfil completo, de `senado_agenda_comissoes`.",
    {
      codigoReuniao: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Código da reunião (campo 'codigo' na agenda). Sem ele, informe sigla e data."),
      sigla: z.string().min(2).optional().describe("Sigla da comissão (ex.: CAE) — alternativa ao código"),
      data: z
        .string()
        .regex(/^\d{8}$/)
        .optional()
        .describe("Data da reunião (YYYYMMDD) — usada com `sigla`; sem ela, os últimos 14 dias"),
      incluirTextoResultado: z.boolean().optional().describe("Inclui a deliberação integral disponível em cada item. Use codigoMateria para a matéria e idProcesso para o processo."),
    },
    async (params) => {
      try {
        // Caminho por sigla: resolve o código internamente. Existe porque a
        // ferramenta falhou em 74 de 74 chamadas com o código como única
        // entrada — quem pergunta tem uma sigla e uma data, não um inteiro
        // interno. Ver src/tools/resolver-reuniao.ts.
        let codigo = params.codigoReuniao;
        if (codigo === undefined) {
          const sigla = (params.sigla || "").toUpperCase();
          if (!sigla) {
            return toolError(
              "Informe `codigoReuniao`, ou `sigla` da comissão (com `data`, opcional). " +
                "Sem nenhum dos dois não há o que detalhar.",
              "contrato",
            );
          }
          const hoje = new Date();
          const inicio = new Date(hoje);
          inicio.setDate(inicio.getDate() - 14);
          const di = params.data || formatDateYMD(inicio);
          const df = params.data || formatDateYMD(hoje);
          const agenda = await cachedFetchWithMeta(
            "senado_reuniao_comissao_resolve",
            { sigla, di, df },
            CACHE_DYNAMIC,
            () => upstreamFetch(`/comissao/agenda/${di}/${df}`, {}, baseUrl),
          );
          const candidatas = ensureArray((agenda.value as any)?.AgendaReuniao?.reunioes?.reuniao)
            .filter((re: any) => (re.colegiadoCriador?.sigla || "").toUpperCase() === sigla)
            .map((re: any) => ({
              codigo: parseInt(re.codigo || "0"),
              descricao: re.descricao || re.titulo || "",
              data: re.dataInicio ? String(re.dataInicio).split("T")[0] : "",
              hora: re.dataInicio ? String(re.dataInicio).split("T")[1]?.slice(0, 5) || null : null,
            }));
          const escolha = escolherReuniao(candidatas, sigla, params.data ? di : `${di}–${df}`);
          if (escolha.tipo !== "codigo") return toolError(escolha.mensagem, escolha.classe);
          codigo = escolha.codigo;
        }
        const reuniaoPath = `/comissao/reuniao/${codigo}`;
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_reuniao_comissao",
          { codigo },
          CACHE_ON_DEMAND,
          () => upstreamFetch(reuniaoPath, {}, baseUrl),
        );
        const re = (response as any)?.DetalheReuniao?.reuniao ?? (response as any)?.reuniao ?? response;
        const com = re.colegiadoCriador || {};
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, reuniaoPath, {
          dataset_id: `codigoReuniao=${codigo}`,
          reference_period: re.dataInicio ? String(re.dataInicio).split("T")[0] : undefined,
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          codigo: parseInt(re.codigo || "0"),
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
          avisoResultado: "Relatoria indica a proposta de parecer. Resultado registra a decisão da comissão e não comprova promulgação." +
            (params.incluirTextoResultado ? "" : " Para itens com resultadoResumido, use incluirTextoResultado=true."),
          partes: ensureArray(re.partes?.parte ?? re.partes).map((p: any) => ({
            parte: p.sequencialFormatado || null,
            titulo: p.nome || p.descricaoTipo || null,
            deliberativa: p.isDeliberativa === "true" || p.isDeliberativa === true,
            evento: p.evento ? {
              finalidade: p.evento.finalidade || null,
              resultado: p.evento.resultadoTexto || null,
              convidados: ensureArray(p.evento.convidados).map((c: any) => c.nome).filter(Boolean),
            } : undefined,
            itens: ensureArray(p.itens?.item ?? p.itens).map(i => parseItemPauta(i, params.incluirTextoResultado)),
          })),
        }, prov);
      } catch (e) {
        // Corpo vazio neste endpoint é "não existe", não erro transitório. O
        // upstreamFetch marca vazio como 502 retryable, o que vale para a
        // maioria dos endpoints e mandava o agente repetir uma chamada que
        // nunca ia funcionar.
        if (ehReuniaoInexistente(e)) {
          return toolError(mensagemCodigoInexistente(params.codigoReuniao ?? 0), "nao_encontrado");
        }
        return errorFrom(e, "Reunião de comissão não encontrada");
      }
    },
  );

  // E7. senado_requerimentos_cpi
  // The upstream returns HTTP 200 with an empty body when a CPI has no
  // requerimentos, which upstreamFetch treats as an error — so this tool
  // fetches directly and maps empty to an empty list.
  server.tool(
    "senado_requerimentos_cpi",
    "Lista requerimentos de uma CPI (Comissão Parlamentar de Inquérito) em atividade, pela `siglaCpi`, com paginação por `pagina` (índice baseado em 0, definido pelo upstream). Retorna `{ siglaCpi, pagina, count, requerimentos }`, onde `requerimentos` é a lista de registros brutos da página (campos conforme a API: tipicamente número, data, ementa, autor e situação do requerimento). `count` é o tamanho da página; uma página além do total retorna `count` 0 — use isso para saber que as páginas acabaram. Descubra as siglas via `senado_listar_comissoes` com `tipo=cpi`. Limitação conhecida: o endpoint upstream costuma responder vazio mesmo para CPIs em atividade, e não há fonte alternativa limpa na API; nesses casos o retorno traz `count` 0 e um campo `aviso` explicando — não interprete lista vazia como certeza de que a CPI não possui requerimentos.",
    {
      siglaCpi: z.string().min(3).describe("Sigla da CPI (ex: CPIVD, CPIPED)"),
      pagina: z.number().int().min(0).optional().default(0).describe("Página da lista (padrão: 0)"),
    },
    async (params) => {
      try {
        const sigla = params.siglaCpi.toUpperCase();
        const pagina = params.pagina ?? 0;
        const { value: requerimentos, fetchedAt } = await cachedFetchWithMeta<any[]>(
          "senado_requerimentos_cpi",
          { sigla, pagina },
          CACHE_DYNAMIC,
          async () => {
            // Pelo `upstreamFetch` desde a 3.11.0: antes era um `fetch` cru, sem
            // token bucket, sem retry e fora da contagem do `retrieval`. O corpo
            // vazio que esta rota devolve para CPI sem requerimentos vira `[]`
            // aqui, porque o `upstreamFetch` o trata como resposta vazia (502).
            let data: unknown;
            try {
              data = await upstreamFetch(`/comissao/cpi/${sigla}/requerimentos`, { pagina: String(pagina) }, baseUrl);
            } catch (e) {
              if (e instanceof UpstreamError && /vazia/.test(e.message)) return [];
              throw e;
            }
            if (Array.isArray(data)) return data;
            for (const v of Object.values(data as Record<string, unknown>)) {
              if (Array.isArray(v)) return v;
              if (v && typeof v === "object") {
                for (const v2 of Object.values(v as Record<string, unknown>)) {
                  if (Array.isArray(v2)) return v2;
                }
              }
            }
            return [data];
          },
        );
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, `/comissao/cpi/${sigla}/requerimentos`, {
          dataset_id: `cpi=${sigla}; pagina=${pagina}`, retrieved_at: fetchedAt,
        });
        return resultWithProvenance(
          buildRequerimentosCpiResult(sigla, pagina, requerimentos as any[]),
          prov,
        );
      } catch (e) {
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
      codigoParlamentar: z.number().int().optional().describe("Restringe a um parlamentar — efetivo apenas em tipo=autoria (ignorado em relatoria)"),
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
          const r = response as any;
          const comissao = ensureArray(r?.ParlamentarcomMaterianaComissao?.Comissoes?.Comissao)[0];
          parlamentares = ensureArray((comissao as any)?.Parlamentares?.Parlamentar).map((p: any) => ({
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
          const r = response as any;
          // Upstream emits one row per (parlamentar, UnidadeTramitacaoAtual), so a relator
          // can appear more than once. Aggregate by CodigoParlamentar (sum Quantidade) and
          // strip the honorific so names match the autoria axis.
          const acc = new Map<string, { codigo: number | null; nome: string; partido: string | null; uf: string | null; quantidade: number }>();
          for (const p of ensureArray(r?.DistribuicaodeRelatoria?.Totais?.Parlamentares)) {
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
