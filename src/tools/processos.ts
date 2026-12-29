/**
 * Group C — Processes (5 tools)
 * senado_search_processos, senado_obter_processo,
 * senado_processo_detalhe (enum `secao`: emendas | relatorias | prazos),
 * senado_autores_atuais, senado_tabelas_processo
 *
 * All use the v3 /processo family (flat JSON, camelCase, ISO dates),
 * except /autor/lista/atual which still returns a legacy PascalCase wrapper.
 */

import { lerAutoriaResumo } from "../utils/autoria-resumo.js";
import { autoriaDetalhe } from "../utils/autoria-detalhe.js";
import { paginar } from "../utils/paginar.js";
import { AJUDA_PAGINA_PROCESSO, paginaProcesso } from "./pagina-processo.js";
import { orientarDatas, avisoDecisaoVazia, ordenarBusca, recorteApresentacao, filtrosDeliberacao, parametrosDeliberacao, periodoDeliberacao, avisoDeCobertura, avisoDeProcessosNaoLidos, lerFonteProcesso, lerProcessos, planoDeLeitura } from "../utils/processo-fatiado.js";
import type { SenadoToolHost } from "../tool-host.js";
import { lerDetalheProcesso } from "../utils/processo-detalhe.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { toolError, errorFrom, buildParams, ensureArray, safeInt, normalizeText, codigoPositivo } from "../utils/validation.js";
import { digArrayRoot, colecaoOficial, RootNotFoundError } from "../utils/upstream-parse.js";
import { derivadoSe, provenanceFor, resultWithProvenance } from "../utils/provenance.js";
import { CACHE_ON_DEMAND, CACHE_STATIC, CACHE_SEMI_STATIC } from "../types.js";
import { avisoDeCorte, carimboDaJanela, dataBR, hojeEmBrasilia, excedeUmAno, recusarDataInvalida, recusarJanelaInvertida } from "../utils/janela.js";

/** Convert YYYYMMDD → YYYY-MM-DD when needed (v3 endpoints require ISO dates). */
export function ensureISODate(d: string | undefined): string | undefined {
  if (!d) return undefined;
  return /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d;
}

/**
 * Normalize the `tramitando` flag to a boolean (OBS-3). The v3 /processo family
 * returns it as the string "Sim"/"Não" (search and detail), while
 * buscar_materias/obter_materia already expose a boolean — unify on boolean.
 */
export function normalizeTramitando(v: any): boolean | null {
  if (v == null || v === "") return null;
  if (typeof v === "boolean") return v;
  const s = String(v).trim().toLowerCase();
  if (s === "sim" || s === "s" || s === "true") return true;
  if (s === "não" || s === "nao" || s === "n" || s === "false") return false;
  return null;
}

/** O corte local não muda quantos autores a fonte identifica. */
export function compactAutoria(valor: unknown, keep = 3) {
  const { texto, autores, situacaoAutoria } = lerAutoriaResumo(valor);
  const n = autores.length;
  const totalAutores = situacaoAutoria === "completa" ? n : null;
  const sufixo = totalAutores === null ? "identificados e outros" : `(${n} no total)`;
  return {
    autoria: n > keep ? `${autores.slice(0, keep).join(", ")} … e mais ${n - keep} ${sufixo}` : texto || null,
    situacaoAutoria,
    autoresIdentificados: n || null,
    totalAutores,
  };
}

/** Parse a JSON string, returning the original value on failure. */
function safeParseObject(d: any): any {
  if (typeof d !== "string") return d;
  try {
    return JSON.parse(d);
  } catch {
    return d;
  }
}

/** Parse a /processo/emenda item. */
export function parseEmendaProcesso(e: any) {
  return {
    id: e.id ?? null,
    idDocumentoEmenda: e.idDocumentoEmenda ?? null,
    idProcesso: e.idProcesso ?? null,
    codigoColegiado: e.codigoColegiado ?? null,
    identificacao: e.identificacao || null,
    numero: e.numero ?? null,
    tipo: e.tipo || null,
    autoria: e.autoria || null,
    data: e.dataApresentacao || null,
    colegiado: e.siglaColegiado || e.nomeColegiado || null,
    descricao: e.descricaoDocumentoEmenda || null,
    // decisoes[] arrives as objects; the previous fallback JSON.stringify'd them into
    // strings (double-encode, OBS-18). Serve structured objects and trim descricaoTipo
    // (upstream carries a trailing space, e.g. "Rejeitada ").
    decisoes: ensureArray(e.decisoes).map((d: any) => {
      const obj = safeParseObject(d);
      if (!obj || typeof obj !== "object") return { descricao: String(d) };
      return {
        casa: obj.casa ?? null,
        data: obj.data ?? null,
        tipo: typeof obj.descricaoTipo === "string" ? obj.descricaoTipo.trim() : (obj.descricaoTipo ?? obj.tipo ?? null),
        comissao: obj.siglaColegiado ?? null,
        nomeComissao: obj.nomeColegiado ?? null,
      };
    }),
    url: e.urlDocumentoEmenda || null,
  };
}

/** Parse a /processo/relatoria item. */
/**
 * A data que ordena cada seção de `senado_processo_detalhe`, para o aviso de corte. Os prazos vêm
 * brutos da API (sem campo de data fixo): sem data, o aviso não afirma período entregue.
 */
export function dataDoDetalhe(secao: string): (item: any) => string | null | undefined {
  if (secao === "emendas") return (e) => e?.data;
  if (secao === "relatorias") return (r) => r?.dataDesignacao;
  return () => undefined;
}

export function parseRelatoriaProcesso(r: any) {
  return {
    idProcesso: r.idProcesso ?? null,
    codigoMateria: r.codigoMateria ?? null,
    processo: r.identificacaoProcesso || null,
    relator: r.nomeParlamentar || r.nomeCompleto || "",
    partido: r.siglaPartidoParlamentar || null,
    uf: r.ufParlamentar || null,
    tipoRelator: r.descricaoTipoRelator || null,
    comissao: r.siglaColegiado || null,
    nomeComissao: r.nomeColegiado || null,
    dataDesignacao: r.dataDesignacao || null,
    dataDestituicao: r.dataDestituicao || null,
    motivoEncerramento: r.descricaoTipoEncerramento || null,
  };
}

/** Parse an /autor/lista/atual entry (legacy PascalCase). */
export function parseAutorAtual(a: any) {
  return {
    codigo: safeInt(a.CodigoParlamentar),
    nome: a.NomeParlamentar || "",
    tratamento: (a.FormaTratamento || "").trim() || null,
    uf: a.UfParlamentar || null,
    quantidadeMaterias: safeInt(a.QuantidadeMaterias),
  };
}

/** Reference tables available via senado_tabelas_processo. */
export const TABELAS_PROCESSO: Record<string, string> = {
  "siglas": "/processo/siglas",
  "assuntos": "/processo/assuntos",
  "classes": "/processo/classes",
  "destinos": "/processo/destinos",
  "entes": "/processo/entes",
  "tipos-situacao": "/processo/tipos-situacao",
  "tipos-decisao": "/processo/tipos-decisao",
  "tipos-autor": "/processo/tipos-autor",
  "tipos-atualizacao": "/processo/tipos-atualizacao",
  "tipos-documento": "/processo/documento/tipos",
  "tipos-conteudo-documento": "/processo/documento/tipos-conteudo",
  "tipos-prazo": "/processo/prazo/tipos",
};

/** Parse a process item from the search endpoint (flat camelCase). */
export function parseProcessoResumo(p: any) {
  return {
    id: p.id || null,
    codigoMateria: p.codigoMateria || null,
    identificacao: p.identificacao || null,
    ementa: p.ementa || null,
    tipoDocumento: p.tipoDocumento || null,
    dataApresentacao: p.dataApresentacao || null,
    dataDeliberacao: p.dataDeliberacao || null,
    siglaTipoDeliberacao: p.siglaTipoDeliberacao || null,
    ...compactAutoria(p.autoria),
    tramitando: normalizeTramitando(p.tramitando),
    normaGerada: p.normaGerada || null,
  };
}

/** Parse a process detail from the /{id} endpoint (flat camelCase). */
export function parseProcessoDetalhe(p: any) {
  return {
    id: p.id || null,
    codigoMateria: p.codigoMateria || null,
    identificacao: p.identificacao || null,
    sigla: p.sigla || null,
    descricaoSigla: p.descricaoSigla || null,
    numero: p.numero || null,
    ano: p.ano || null,
    objetivo: p.objetivo || null,
    ementa: p.conteudo?.ementa || null,
    tipoConteudo: p.conteudo?.tipo || null,
    dataApresentacao: p.documento?.dataApresentacao || null,
    autoria: p.documento?.resumoAutoria || null,
    origemAutoria: p.documento?.resumoAutoria ? "documento.resumoAutoria" : null,
    ...autoriaDetalhe(p),
    indexacao: p.documento?.indexacao || null,
    urlDocumento: p.documento?.url || null,
    tramitando: normalizeTramitando(p.tramitando),
    // OBS-17: expose where the process is now — high-value fields the upstream
    // provides but the flattener used to discard.
    situacaoAtual: p.situacaoAtual || null,
    siglaSituacaoAtual: p.siglaSituacaoAtual || null,
    dataSituacaoAtual: p.dataSituacaoAtual || null,
    deliberacao: p.deliberacao && Object.keys(p.deliberacao).length > 0
      ? {
          data: p.deliberacao.data ?? null,
          tipo: p.deliberacao.tipoDeliberacao ?? p.deliberacao.siglaTipo ?? null,
          destino: p.deliberacao.destino ?? p.deliberacao.siglaDestino ?? null,
        }
      : null,
    normaGerada: p.normaGerada && Object.keys(p.normaGerada).length > 0 ? p.normaGerada : null,
  };
}

/** Filtros que só existem em algumas seções de `senado_processo_detalhe`. */
const FILTROS_DA_SECAO: Record<"emendas" | "relatorias" | "prazos", ReadonlyArray<string>> = {
  emendas: ["codigoParlamentarAutor", "codigoColegiado"],
  relatorias: ["codigoParlamentar", "codigoColegiado", "dataReferencia"],
  prazos: ["dataReferencia", "codigoColegiado", "idTipoPrazo"],
};

/**
 * Recusa um filtro passado na seção em que ele não vale. Até a 3.31.0 a seção montava o pedido só com
 * os filtros dela e o resto caía em silêncio: `secao: emendas` com `codigoParlamentar` (o filtro de
 * RELATOR) devolvia as 837 emendas da PEC 45/2019 em vez das 32 do senador — e o modelo as apresentava
 * como dele (varredura de lacunas de 30/11/2026, padrão (c)). Erro que NOMEIA o filtro certo o modelo
 * corrige na chamada seguinte; lista inteira com cara de filtrada vira número errado.
 */
export function filtroForaDaSecao(
  secao: "emendas" | "relatorias" | "prazos",
  params: Record<string, unknown>,
): string | null {
  const todos = new Set(Object.values(FILTROS_DA_SECAO).flat());
  const fora = [...todos].filter((k) => params[k] !== undefined && params[k] !== null && !FILTROS_DA_SECAO[secao].includes(k));
  if (fora.length === 0) return null;
  if (secao === "emendas" && fora.includes("codigoParlamentar")) {
    return "Em secao=emendas o filtro de parlamentar é `codigoParlamentarAutor` (o AUTOR da emenda); `codigoParlamentar` é o RELATOR e só vale em secao=relatorias. Refaça a chamada com codigoParlamentarAutor.";
  }
  if (secao === "relatorias" && fora.includes("codigoParlamentarAutor")) {
    return "Em secao=relatorias o filtro de parlamentar é `codigoParlamentar` (o RELATOR); `codigoParlamentarAutor` é o autor de emendas e só vale em secao=emendas. Refaça a chamada com codigoParlamentar.";
  }
  const onde = fora.map((k) => {
    const secoes = (Object.keys(FILTROS_DA_SECAO) as Array<keyof typeof FILTROS_DA_SECAO>).filter((s) => FILTROS_DA_SECAO[s].includes(k));
    return `\`${k}\` (só em secao=${secoes.join("/")})`;
  });
  return `Filtro que não existe em secao=${secao}: ${onde.join(", ")}. Ele seria ignorado e a resposta viria sem esse recorte; retire-o ou troque de seção.`;
}

export function registerProcessosTools(server: SenadoToolHost, baseUrl: string) {
  // C1. senado_search_processos
  server.tool(
    "senado_search_processos",
    "Busca processos por filtros estruturados. Para buscar por tema, envie palavraChave a senado_buscar_materias. senado_search_processos não aceita esse parâmetro. Retorna `{ count, total, pagina, aviso?, processos }`, cada item com `id`, `codigoMateria`, `identificacao`, `ementa`, `tipoDocumento`, `dataApresentacao`, `dataDeliberacao`, `siglaTipoDeliberacao`, `autoria` (compactada), `situacaoAutoria`, `autoresIdentificados` (mínimo se parcial), `totalAutores` (nulo se parcial ou indisponível), `tramitando` (boolean) e `normaGerada`. É obrigatório ao menos um filtro (sigla, número, ano, autor ou período). Paginado por `limite` (padrão 20, máx. 100) e `pagina`, com `aviso` ao truncar. Para decisões, use `dataInicioDeliberacao` e `dataFimDeliberacao` (até um ano), com `siglaTipoDeliberacao` opcional. Período de apresentação sem outro filtro vale até 24 meses. " + AJUDA_PAGINA_PROCESSO + " Se houver partesNaoLidas, reinicie na página 1 após a recuperação. Para detalhes, passe o `id` retornado como `idProcesso` em `senado_obter_processo`, por exemplo {\"idProcesso\":8503515}. Ex.: `{ sigla: 'PL', ano: 2025, dataInicioApresentacao: '2025-03-01' }` (datas em YYYYMMDD ou ISO).",
    {
      sigla: z.string().optional().describe("Sigla do tipo de processo (ex: PL, PEC). Para requerimentos use \"requerimentos\": traz TODOS (RQS, REQ, RQN e as siglas históricas de cada comissão, até 2018)."),
      numero: z.number().int().optional().describe("Número do processo"),
      ano: z.number().int().optional().describe("Ano do NÚMERO do processo (o 2023 de 'PL 3993/2023'), não o da apresentação no Senado: matéria vinda da Câmara chega anos depois com o ano em que nasceu lá. Para contar ou listar o que foi APRESENTADO no Senado num período, use `dataInicioApresentacao`/`dataFimApresentacao`"),
      autor: z.string().optional().describe("Nome do autor"),
      codigoParlamentarAutor: z.number().int().optional().describe("Código do parlamentar autor"),
      tramitando: z.enum(["S", "N"]).optional().describe("Em tramitação (S/N)"),
      ...filtrosDeliberacao,
      dataInicioApresentacao: z.string().optional().describe("Data início da apresentação (YYYYMMDD ou YYYY-MM-DD)"),
      dataFimApresentacao: z.string().optional().describe("Data fim da apresentação (YYYYMMDD ou YYYY-MM-DD)"),
      limite: z.number().int().min(1).max(100).optional().default(20).describe("Máximo de processos por página (padrão 20, máx. 100)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1). Copie argumentosProximaPagina até null, preservando filtros e limite."),
    },
    async (params) => {
      try {
        const invalida = recusarDataInvalida(params.dataInicioApresentacao, params.dataFimApresentacao);
        if (invalida) return invalida;
        const invertida = recusarJanelaInvertida(params.dataInicioApresentacao, params.dataFimApresentacao);
        if (invertida) return invertida;
        const qp = buildParams({
          ...parametrosDeliberacao(params),
          sigla: params.sigla,
          numero: params.numero,
          ano: params.ano,
          autor: params.autor,
          codigoParlamentarAutor: params.codigoParlamentarAutor,
          tramitando: params.tramitando,
          dataInicioApresentacao: ensureISODate(params.dataInicioApresentacao),
          dataFimApresentacao: ensureISODate(params.dataFimApresentacao),
        });
        if (Object.keys(qp).length === 0) {
          return toolError("É obrigatório informar pelo menos um parâmetro de busca.", "contrato");
        }
        const plano = planoDeLeitura(qp);
        if (plano.tipo === "recusa") return toolError(plano.mensagem, "contrato");
        const { itens, fetchedAt, naoLidos } = await lerProcessos(qp, plano, baseUrl);
        const todos = itens.map(parseProcessoResumo);
        const corte = ordenarBusca(todos, qp);
        const { itens: processos, ...pagina } = paginaProcesso(todos, params, 20);
        const di = ensureISODate(params.dataInicioApresentacao);
        const df = ensureISODate(params.dataFimApresentacao);
        const recorte = recorteApresentacao(qp, plano);
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/processo", {
          reference_period: periodoDeliberacao(qp) ?? (di && df ? carimboDaJanela(di, df) : params.ano ? String(params.ano) : recorte || di || df || undefined),
          retrieved_at: fetchedAt,
        });
        const avisoAutoria = processos.some(p => p.totalAutores === null)
          ? "Autoria parcial ou indisponível nesta página. A contagem de autores identificados, quando presente, é um mínimo."
          : "";
        const aviso = [recorte, avisoDeProcessosNaoLidos(naoLidos, plano), avisoDeCobertura(plano),
          avisoDecisaoVazia(qp.siglaTipoDeliberacao, todos.length), avisoDeCorte(todos, pagina.limite, corte.data, "processos", pagina.pagina, corte.criterio), avisoAutoria]
          .filter(Boolean).join(" ") || undefined;
        return resultWithProvenance({
          ...pagina,
          ...orientarDatas(qp),
          ...(naoLidos.length ? { partesNaoLidas: naoLidos } : {}),
          ...(aviso ? { aviso } : {}),
          processos,
        }, derivadoSe(prov, processos.length > 0,
          "Contagem pelo texto de autoria publicado, antes da abreviação local. Cada instituição conta como um autor."));
      } catch (e) {
        return errorFrom(e, "Erro na busca de processos");
      }
    },
  );

  // C2. senado_obter_processo
  server.tool(
    "senado_obter_processo",
    "Obtém detalhes do processo usando `idProcesso`. Exemplo para a PEC 45/2019, {\"idProcesso\":8503515}. Retorna um objeto com `id`, `codigoMateria`, `identificacao`, `sigla`, `numero`, `ano`, `objetivo`, `ementa`, `tipoConteudo`, `dataApresentacao`, `autoria`, `indexacao`, `urlDocumento`, `tramitando` (boolean) e o estado atual do processo: `situacaoAtual` (+`siglaSituacaoAtual`/`dataSituacaoAtual`), `deliberacao` (data, tipo, destino) e `normaGerada` (quando o processo virou norma). Use `autoriaIniciativa` para os proponentes e `autoriaDocumento` para o texto. `autoria` é o resumo do documento indicado em `origemAutoria`. Não deduza uma lista ausente da outra. Use o campo id de senado_search_processos ou idProcesso de senado_buscar_materias como idProcesso. Para emendas, relatorias ou prazos use `senado_processo_detalhe` (parâmetro `secao`).",
    {
      idProcesso: z.number().int().positive().describe("Use idProcesso, por exemplo 8503515 para a PEC 45/2019. O código da matéria é outra chave."),
    },
    async (params) => {
      try {
        const { value: response, fetchedAt } = await lerDetalheProcesso(baseUrl, params.idProcesso);
        const detalhe = parseProcessoDetalhe(response as any);
        if (detalhe.id != null && String(detalhe.id) !== String(params.idProcesso)) {
          return toolError("Vínculo indisponível. A fonte devolveu um processo divergente do pedido.", "fonte");
        }
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, `/processo/${params.idProcesso}`, {
          dataset_id: detalhe.codigoMateria
            ? `codigoMateria=${detalhe.codigoMateria}`
            : `idProcesso=${params.idProcesso}`,
          reference_period: detalhe.dataApresentacao || (detalhe.ano ? String(detalhe.ano) : undefined),
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance(detalhe, prov);
      } catch (e) {
        return errorFrom(e, "Processo não encontrado");
      }
    },
  );

  // C3. senado_processo_detalhe (secao: emendas | relatorias | prazos)
  server.tool(
    "senado_processo_detalhe",
    "Detalha um aspecto de processos legislativos conforme o parâmetro `secao`: " +
      "`emendas` → emendas apresentadas (`id` da emenda, `idDocumentoEmenda`, `idProcesso`, `codigoColegiado`, `identificacao`, `numero`, `tipo`, `autoria`, `data`, `colegiado`, `descricao`, `decisoes` (objetos com `casa`/`data`/`tipo`/`comissao`/`nomeComissao`), `url`; aceita `codigoParlamentarAutor` e `codigoColegiado`); " +
      "`relatorias` → relatorias designadas (`idProcesso`, `processo`, `relator`, `partido`, `uf`, `tipoRelator`, `comissao`, `dataDesignacao`, `dataDestituicao`, `motivoEncerramento`; aceita `codigoParlamentar`/`codigoColegiado`/`dataReferencia`); " +
      "`prazos` → prazos regimentais/constitucionais (registros da API com `idProcesso`, `codigoColegiado` e `idTipoPrazo` quando disponíveis. Aceita filtros de colegiado, tipo e `dataReferencia`). " +
      "Todos aceitam `idProcesso` e/ou `codigoMateria` e período `dataInicio`/`dataFim` (YYYYMMDD ou ISO) — informe pelo menos um filtro. Retorna `{ secao, count, total, pagina, aviso?, itens }`, paginado por `limite` (padrão e máx. 100) e `pagina`. " +
      AJUDA_PAGINA_PROCESSO + " Use o id de senado_search_processos como idProcesso. Tipos de prazo em senado_tabelas_processo. Ex.: `{ secao: 'emendas', codigoMateria: 137999 }` ou `{ secao: 'relatorias', codigoParlamentar: 4994, dataReferencia: '2025-06-01' }`.",
    {
      secao: z.enum(["emendas", "relatorias", "prazos"]).describe("Qual aspecto detalhar: emendas, relatorias ou prazos"),
      idProcesso: z.number().int().positive().optional().describe("Use o id de senado_search_processos ou o idProcesso de senado_buscar_materias. Exemplo para a PEC 45/2019, 8503515."),
      codigoMateria: z.number().int().positive().optional().describe("Use o codigo de senado_buscar_materias. Exemplo para a PEC 45/2019, 158930."),
      codigoParlamentarAutor: z.number().int().optional().describe("Só em secao=emendas: código do parlamentar AUTOR da emenda (em outra seção é recusado)"),
      codigoParlamentar: z.number().int().optional().describe("Só em secao=relatorias: código do parlamentar RELATOR (para emendas de um parlamentar use codigoParlamentarAutor; em outra seção é recusado)"),
      codigoColegiado: z.number().int().positive().optional().describe("Código do colegiado da apresentação da emenda, da relatoria ou do prazo"),
      idTipoPrazo: z.number().int().positive().optional().describe("Tipo de prazo de senado_tabelas_processo (tipos-prazo), só em secao=prazos"),
      dataReferencia: z.string().optional().describe("Só em secao=relatorias/prazos: vigentes nesta data (YYYYMMDD ou YYYY-MM-DD; em emendas é recusado)"),
      dataInicio: z.string().optional().describe("A partir desta data (YYYYMMDD ou YYYY-MM-DD)"),
      dataFim: z.string().optional().describe("Até esta data (YYYYMMDD ou YYYY-MM-DD)"),
      limite: z.number().int().min(1).max(100).optional().default(100).describe("Máximo de registros por página (padrão e máx. 100)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1). Copie argumentosProximaPagina até null, preservando filtros e limite."),
    },
    async (params) => {
      try {
        const invertida = recusarJanelaInvertida(params.dataInicio, params.dataFim);
        if (invertida) return invertida;
        const foraDaSecao = filtroForaDaSecao(params.secao, params);
        if (foraDaSecao) return toolError(foraDaSecao, "contrato");
        const invalida = recusarDataInvalida(params.dataInicio, params.dataFim, params.dataReferencia);
        if (invalida) return invalida;
        const di = ensureISODate(params.dataInicio);
        const df = ensureISODate(params.dataFim);
        const dref = ensureISODate(params.dataReferencia);
        if (params.secao === "emendas" && di && df && excedeUmAno(di, df)) {
          // `/processo/emenda` refuses (HTTP 400, generic) a window over 1 year, and a year already
          // weighs ~5 MB (measured 30/10/2026) — split by hand rather than read many MB to list 500.
          return toolError(
            `Emendas aceitam até 1 ano por consulta (limite da fonte), e o período pedido vai de ${dataBR(di)} a ${dataBR(df)}. Divida em consultas de até 1 ano.`,
            "contrato",
          );
        }
        let path: string;
        let qp: Record<string, string>;
        let mapper: (x: any) => any;
        if (params.secao === "relatorias") {
          path = "/processo/relatoria";
          qp = buildParams({
            idProcesso: params.idProcesso,
            codigoMateria: params.codigoMateria,
            codigoParlamentar: params.codigoParlamentar,
            codigoColegiado: params.codigoColegiado,
            dataReferencia: dref,
            dataInicio: di,
            dataFim: df,
          });
          mapper = parseRelatoriaProcesso;
        } else if (params.secao === "prazos") {
          path = "/processo/prazo";
          qp = buildParams({
            idProcesso: params.idProcesso,
            codigoMateria: params.codigoMateria,
            codigoColegiado: params.codigoColegiado,
            idTipoPrazo: params.idTipoPrazo,
            dataReferencia: dref,
            dataInicio: di,
            dataFim: df,
          });
          mapper = (x: any) => x;
        } else {
          path = "/processo/emenda";
          qp = buildParams({
            idProcesso: params.idProcesso,
            codigoMateria: params.codigoMateria,
            codigoParlamentarAutor: params.codigoParlamentarAutor,
            codigoColegiado: params.codigoColegiado,
            dataInicio: di,
            dataFim: df,
          });
          mapper = parseEmendaProcesso;
        }

        if (Object.keys(qp).length === 0) {
          return toolError("Informe pelo menos um filtro (idProcesso, codigoMateria ou período).", "contrato");
        }

        const padrao = params.secao !== "emendas" && !qp.idProcesso && !qp.codigoMateria &&
          !qp.codigoParlamentar && !dref && !(di && df);
        let recorte: string | undefined;
        if (padrao) {
          const hoje = hojeEmBrasilia();
          const escopo = params.secao === "relatorias" ? "relatorias abertas" : "prazos vigentes";
          // Não sobrepor dataReferencia a uma ponta explícita. A fonte pode aplicar seu padrão.
          if (!di && !df) qp.dataReferencia = hoje;
          recorte = di || df
            ? `Com uma só data o total pode se limitar a ${escopo} em ${hoje}, conforme a documentação. Informe o período completo.`
            : `O total cobre ${escopo} em ${hoje}, data de referência padrão.`;
        }

        // A API pode ignorar filtros. Confira o recorte antes de guardar a leitura
        // para que uma resposta inválida não impeça a recuperação na chamada seguinte.
        const conferir = params.secao !== "relatorias" && (qp.codigoColegiado || qp.idTipoPrazo);
        const { value: response, fetchedAt } = conferir
          ? await cachedFetchWithMeta("senado_processo_detalhe", { baseUrl, path, ...qp }, CACHE_ON_DEMAND, async () => {
            let linhas = colecaoOficial(await upstreamFetch(path, qp, baseUrl), [""], "recorte do processo");
            for (const campo of ["idProcesso", "codigoColegiado", "idTipoPrazo"]) {
              if (!qp[campo]) continue;
              if (linhas.some(x => codigoPositivo(x[campo]) === null)) {
                throw new RootNotFoundError("recorte do processo",
                  `Campo indisponível ou inválido na fonte. Não foi possível conferir o filtro ${campo} em todos os registros.`);
              }
              linhas = linhas.filter(x => String(x[campo]) === qp[campo]);
            }
            return linhas;
          })
          : await lerFonteProcesso(baseUrl, path, qp);
        const todos = ensureArray(response as Record<string, unknown>[]).map(mapper);
        // Fixe na continuação a data de referência que esta consulta adotou
        // implicitamente. Preserve a grafia original das datas explícitas.
        const entrada = !dref && qp.dataReferencia ? { ...params, dataReferencia: qp.dataReferencia } : params;
        const { itens, ...pagina } = paginaProcesso(todos, entrada, 100);
        const consulta = new URLSearchParams(qp);
        consulta.sort();
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path + ".json?" + consulta.toString(), {
          dataset_id: params.idProcesso
            ? `idProcesso=${params.idProcesso}`
            : params.codigoMateria
              ? `codigoMateria=${params.codigoMateria}`
              : undefined,
          reference_period: di && df ? carimboDaJanela(di, df) : qp.dataReferencia || recorte || di || df || undefined,
          retrieved_at: fetchedAt,
        });
        const aviso = [recorte, avisoDeCorte(todos, pagina.limite, dataDoDetalhe(params.secao), "registros", pagina.pagina)].filter(Boolean).join(" ");
        return resultWithProvenance({
          secao: params.secao,
          ...pagina,
          ...(aviso ? { aviso } : {}),
          itens,
        }, prov);
      } catch (e) {
        if (e instanceof RootNotFoundError) return toolError(e.message, "fonte");
        return errorFrom(e, "Erro ao obter detalhe do processo");
      }
    },
  );

  // C6. senado_autores_atuais
  server.tool(
    "senado_autores_atuais",
    "Lista parlamentares autores de processos em tramitação, ordenados por produção (maior número de matérias primeiro). Atenção à semântica: 'atual' significa 'com processo AINDA EM TRAMITAÇÃO', não 'mandato vigente' — a lista mistura senadores, deputados e ex-parlamentares, e a mesma pessoa pode aparecer 2× com códigos distintos (ex.: como 'Senador' e como 'Deputado', pelo `tratamento`); não use como lista de senadores em exercício (para isso, `senado_listar_senadores`). Retorna `{ total, count, pagina, aviso?, autores }`, cada autor com `codigo`, `nome`, `tratamento`, `uf` e `quantidadeMaterias`. Filtros opcionais `uf` e `nome` (busca parcial sem acento); `limite` padrão 50 (máx. 400), `pagina` para os demais. Use o `codigo` em `senado_obter_senador` ou `senado_search_processos` (codigoParlamentarAutor).",
    {
      uf: z.string().max(2).optional().describe("Filtrar por UF (ex: SP)"),
      nome: z.string().optional().describe("Filtrar por nome (busca parcial)"),
      limite: z.number().int().min(1).max(400).optional().default(50).describe("Máximo de autores por página (padrão 50, máx. 400)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_autores_atuais",
          {},
          CACHE_SEMI_STATIC,
          () => upstreamFetch("/autor/lista/atual", {}, baseUrl),
        );
        let autores = digArrayRoot(
          response,
          [["ListaAutores", "Autores", "Autor"]],
          "senado_autores_atuais",
        )
          .map(parseAutorAtual)
          .sort((a, b) => b.quantidadeMaterias - a.quantidadeMaterias);
        if (params.uf) {
          const uf = params.uf.toUpperCase();
          autores = autores.filter((a) => a.uf?.toUpperCase() === uf);
        }
        if (params.nome) {
          const alvo = normalizeText(params.nome);
          autores = autores.filter((a) => normalizeText(a.nome).includes(alvo));
        }
        const limite = params.limite ?? 50;
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/autor/lista/atual", {
          retrieved_at: fetchedAt,
        });
        const { itens: daPagina, ...pagina } = paginar(autores, limite, params.pagina ?? 1, "autores", "ou filtre por `uf`/`nome`");
        return resultWithProvenance({ ...pagina, autores: daPagina }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao obter autores");
      }
    },
  );

  // C7. senado_tabelas_processo (consolidated reference tables)
  server.tool(
    "senado_tabelas_processo",
    "Consulta tabelas de referência do processo legislativo para resolver códigos/siglas, conforme `tabela`. Domínios de entidade: `siglas` (siglas de proposição), `assuntos`, `classes`, `destinos`, `entes`. Domínios de tipo (código→descrição): `tipos-situacao`, `tipos-decisao`, `tipos-autor`, `tipos-atualizacao`, `tipos-documento`, `tipos-conteudo-documento`, `tipos-prazo`. Retorna `{ tabela, total, count, pagina, aviso?, linhas }` — `count` é o nº da página e `total` o disponível; `count < total` indica corte (`pagina` seguinte ou `filtro`; `entes` passa de 12 mil linhas); `count` 0 quando o `filtro` não casa. Cada linha traz código/sigla e descrição (campos conforme a API). Use antes de filtrar em `senado_search_processos`/`senado_processo_detalhe`. Para as tabelas do plenário (tipos de sessão, legislaturas) use `senado_tabelas_plenario`. Ex.: `{ tabela: 'tipos-prazo' }` ou `{ tabela: 'siglas', filtro: 'PEC' }`.",
    {
      tabela: z.enum([
        "siglas", "assuntos", "classes", "destinos", "entes",
        "tipos-situacao", "tipos-decisao", "tipos-autor", "tipos-atualizacao",
        "tipos-documento", "tipos-conteudo-documento", "tipos-prazo",
      ]).describe("Tabela a consultar — entidades (siglas, assuntos, classes, destinos, entes) ou tipos (tipos-situacao, tipos-decisao, tipos-autor, tipos-atualizacao, tipos-documento, tipos-conteudo-documento, tipos-prazo)"),
      filtro: z.string().optional().describe("Busca textual sobre sigla/descrição; count 0 se nada casar"),
      limite: z.number().int().min(1).max(240).optional().default(200).describe("Máximo de linhas por página (padrão 200, máx. 240); count < total sinaliza corte"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const path = TABELAS_PROCESSO[params.tabela];
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_tabelas_processo",
          { tabela: params.tabela },
          CACHE_STATIC,
          () => upstreamFetch(path, {}, baseUrl),
        );
        let linhas = ensureArray(response);
        if (params.filtro) {
          const f = params.filtro.toLowerCase();
          linhas = linhas.filter((l: any) => JSON.stringify(l).toLowerCase().includes(f));
        }
        const limite = params.limite ?? 200;
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          dataset_id: `tabela=${params.tabela}`,
          retrieved_at: fetchedAt,
        });
        const { itens: daPagina, ...pagina } = paginar(linhas, limite, params.pagina ?? 1, "linhas", "ou use `filtro`");
        return resultWithProvenance({ tabela: params.tabela, ...pagina, linhas: daPagina }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao consultar tabela de referência");
      }
    },
  );
}
