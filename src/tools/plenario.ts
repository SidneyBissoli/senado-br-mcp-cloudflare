/**
 * Group F — Plenary (7 tools)
 * senado_agenda_plenario, senado_resultado_plenario, senado_orientacao_bancada,
 * senado_vetos, senado_resultado_veto, senado_encontro_plenario,
 * senado_tabelas_plenario
 *
 * Mix of legacy endpoints (PascalCase wrappers, YYYYMMDD dates) and the flat
 * camelCase orientacaoBancada endpoint.
 */

import type { SenadoToolHost } from "../tool-host.js";
import { paginar } from "../utils/paginar.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { toolError, errorFrom, ensureArray, safeInt } from "../utils/validation.js";
import { provenanceFor, resultWithProvenance } from "../utils/provenance.js";
import { CACHE_DYNAMIC, CACHE_ON_DEMAND, CACHE_STATIC } from "../types.js";
import { carimboDaJanela, carimboDoDia, carimboDoMes, paraISO, recusarJanelaInvertida } from "../utils/janela.js";

function formatDateYMD(d: Date): string {
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Strip legacy response noise: unwrap a single top-level wrapper key and drop
 * Metadados / metadados / noNamespaceSchemaLocation.
 */
export function stripWrapper(response: any): any {
  if (response == null || typeof response !== "object" || Array.isArray(response)) return response;
  const drop = new Set(["Metadados", "metadados", "noNamespaceSchemaLocation"]);
  let obj = response;
  // Unwrap only while the object is a pure single-key wrapper around another object
  for (let i = 0; i < 4; i++) {
    const keys = Object.keys(obj);
    if (keys.length === 1 && obj[keys[0]] !== null &&
        typeof obj[keys[0]] === "object" && !Array.isArray(obj[keys[0]])) {
      obj = obj[keys[0]];
    } else {
      break;
    }
  }
  if (Array.isArray(obj)) return obj;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!drop.has(k)) clean[k] = v;
  }
  return clean;
}

/** Find the first nested array within an object (depth-limited). */
export function firstArrayDeep(obj: any, depth = 4): any[] {
  if (Array.isArray(obj)) return obj;
  if (obj == null || typeof obj !== "object" || depth <= 0) return [];
  for (const v of Object.values(obj)) {
    const found = firstArrayDeep(v, depth - 1);
    if (found.length > 0 || Array.isArray(v)) return found;
  }
  return [];
}

/** Extract Sessoes.Sessao[] from any ResultadoPlenario* wrapper. */
export function extractSessoesResultado(response: any): any[] {
  const body = stripWrapper(response);
  return ensureArray(body?.Sessoes?.Sessao ?? body?.Sessao);
}

/** Parse a session from the plenary agenda (AgendaPlenario.Sessoes.Sessao[]). */
export function parseSessaoAgenda(s: any) {
  const materias = ensureArray(s.Materias?.Materia);
  // TipoSessao/SituacaoSessao are plain strings in this dataset (were mapped from
  // non-existent nested fields -> null).
  const tipo = typeof s.TipoSessao === "string" ? s.TipoSessao.trim()
    : s.TipoSessao?.DescricaoTipoSessao || s.DescricaoTipoSessao || null;
  const situacao = typeof s.SituacaoSessao === "string" ? s.SituacaoSessao
    : s.SituacaoSessao?.DescricaoSituacaoSessao || null;
  return {
    codigo: safeInt(s.CodigoSessao || s.Codigo) || null,
    data: s.DataSessao || s.Data || null,
    hora: s.Hora || s.HoraInicioSessao || null,
    tipo: tipo || null,
    situacao: situacao || null,
    pauta: materias.length > 0
      ? materias.map((m: any) => ({
          materia:
            m.DescricaoIdentificacaoMateria ||
            (m.SiglaMateria ? `${m.SiglaMateria} ${safeInt(m.NumeroMateria)}/${m.AnoMateria}` : null),
          ementa: m.Ementa || m.EmentaMateria || null,
          autor: m.NomeAutor || null,
          parecer: typeof m.Parecer === "string" ? m.Parecer.trim() : null,
        }))
      : undefined,
  };
}

/** Parse a session from a plenary result response. */
export function parseSessaoResultado(s: any) {
  return {
    codigoSessao: safeInt(s.codigoSessao || s.CodigoSessao),
    numeroSessao: safeInt(s.numeroSessao || s.NumeroSessao),
    data: s.dataSessao || s.DataSessao || null,
    hora: s.horaSessao || s.HoraSessao || null,
    tipo: s.descricaoTipoSessao || s.DescricaoTipoSessao || s.tipoSessao || null,
    casa: s.siglaCasa || s.SiglaCasa || null,
    itens: ensureArray(s.Itens?.Item ?? s.itens).map((i: any) => ({
      codigoMateria: safeInt(i.codigoMateria || i.CodigoMateria) || null,
      identificacao: i.DescricaoIdentificacaoMateria || (i.identificacao || i.Identificacao || "").trim() || null,
      ementa: i.ementaPapeleta || i.ementa || i.Ementa || null,
      // textoResultado is populated once deliberated and an empty string otherwise
      // (distinguishable from a genuinely absent field -> null).
      resultado: ((i.textoResultado ?? i.descricaoResultado ?? i.DescricaoResultado ?? i.resultado) || "").trim() || null,
      parecer: typeof (i.parecer ?? i.Parecer) === "string" ? (i.parecer ?? i.Parecer).trim() : null,
    })),
  };
}

/** Parse an orientacaoBancada votacao item (flat camelCase). */
export function parseOrientacaoVotacao(v: any) {
  return {
    // `codigoVotacaoSve`, com o nome da FONTE, e não `codigoVotacao`. Medido em
    // 24/09/2026: é um TERCEIRO espaço de numeração — as 3 votações de
    // 12/08/2026 são 13059/13159/13161 aqui, 7101/7102/7103 em
    // `senado_votacoes_senador` e a sessão 581816 em `senado_obter_votacao`. O
    // campo `codigoVotacaoSve` não aparece UMA vez em `/votacao`, então nenhuma
    // tool o resolve; chamá-lo de `codigoVotacao` convidava a alimentar o
    // `senado_obter_votacao` com ele e receber `count: 0` calado.
    codigoVotacaoSve: v.codigoVotacaoSve ?? null,
    descricao: v.descricaoVotacao || null,
    materia: v.descricaoMateria ||
      (v.siglaTipoMateria ? `${v.siglaTipoMateria} ${v.numeroMateria}/${v.anoMateria}` : null),
    dataInicio: v.dataInicioVotacao || null,
    // OBS-5: expose fields the upstream provides but the flattener used to drop —
    // useful for discipline/quorum analysis.
    dataTermino: v.dataTerminoVotacao || null,
    sessao: v.descricaoSessao || null,
    totalSim: v.qtdVotosSim ?? null,
    totalNao: v.qtdVotosNao ?? null,
    totalAbstencao: v.qtdVotosAbstencao ?? null,
    obstrucoes: v.qtdObstrucoes ?? null,
    quorumInicial: v.quorumInicial ?? null,
    quorumFinal: v.quorumFinal ?? null,
    orientacoes: ensureArray(v.orientacoesLideranca).map((o: any) => ({
      partido: o.partido || null,
      voto: o.voto || null,
    })),
  };
}

/** Parse a veto list item (legacy PascalCase). */
export function parseVeto(v: any) {
  const mat = v.Materia || {};
  const vetada = v.MateriaVetada || {};
  return {
    codigo: safeInt(v.Codigo) || null,
    identificacao: mat.Sigla ? `${mat.Sigla} ${mat.Numero}/${mat.Ano}` : null,
    ementa: mat.Ementa || null,
    emTramitacao: mat.EmTramitacao === "Sim",
    materiaVetada: vetada.Sigla ? {
      codigo: safeInt(vetada.Codigo) || null,
      identificacao: `${vetada.Sigla} ${vetada.Numero}/${vetada.Ano}`,
    } : null,
    // Real fields: Total ("Sim"=veto total / "Nao"=parcial) and DataSobrestacaoPauta
    // (constitutional agenda-obstruction deadline), not TipoVeto/DataLimiteVotacao.
    dataLimiteVotacao: v.DataSobrestacaoPauta || v.DataLimiteVotacao || v.PrazoVotacao || null,
    tipo: v.Total ? (v.Total === "Sim" ? "total" : "parcial") : (v.TipoVeto || v.DescricaoTipoVeto || null),
    assunto: v.Assunto || null,
  };
}

/**
 * Tira os `usosPalavra` (quem falou, com resumo) de um encontro, em qualquer profundidade, e conta
 * as falas DISTINTAS (as dos itens de pauta repetem as do encontro). Varredura de lacunas de
 * 30/11/2026: `secao: resultado` da sessão de 08/11/2023 dava 722 mil caracteres — 127 falas, de
 * novo dentro de cada item —, acima do que o cliente recebe; sem elas, 16 mil. As falas têm tool
 * própria, paginada: `senado_discursos_plenario`.
 */
export function podarUsosPalavra(o: unknown, codigos: Set<string> = new Set()): { podado: unknown; codigos: Set<string> } {
  const podar = (x: unknown): unknown => {
    if (Array.isArray(x)) return x.map(podar);
    if (x && typeof x === "object") {
      const r: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(x)) {
        if (k === "usosPalavra") {
          for (const u of ensureArray((v as any)?.usoPalavra ?? v)) {
            const c = (u as any)?.codigo;
            if (c != null) codigos.add(String(c));
          }
          continue;
        }
        r[k] = podar(v);
      }
      return r;
    }
    return x;
  };
  return { podado: podar(o), codigos };
}

export function registerPlenarioTools(server: SenadoToolHost, baseUrl: string) {
  // F1. senado_agenda_plenario
  server.tool(
    "senado_agenda_plenario",
    "Obtém a agenda de sessões de plenário (Senado ou Congresso Nacional), por dia ou mês, com a pauta de matérias a votar. Retorna `{ data, escopo, total, count, pagina, aviso?, sessoes }` — `total` é o nº de sessões do período, `count` o da página (`limite` padrão 10, `pagina`) —, onde cada sessão traz `codigo`, `data`, `hora`, `tipo`, `situacao` e `pauta` (matéria, ementa, autor, parecer). Use `escopo` dia/mes/cn; sem `data` assume hoje. Para o resultado já apreciado use `senado_resultado_plenario`; detalhes de uma sessão via `senado_encontro_plenario`.",
    {
      data: z.string().regex(/^\d{8}$/).optional().describe("Data específica (YYYYMMDD; padrão: hoje)"),
      escopo: z.enum(["dia", "mes", "cn"]).optional().default("dia").describe("dia = SF+CN no dia; mes = mês inteiro; cn = plenário do Congresso"),
      dataFim: z.string().regex(/^\d{8}$/).optional().describe("Data fim para período do CN (YYYYMMDD; apenas escopo=cn)"),
      limite: z.number().int().min(1).max(15).optional().default(10).describe("Máximo de sessões por página (padrão 10, máx. 15) — um mês passa de 20 sessões"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página de sessões (padrão 1)"),
    },
    async (params) => {
      try {
        const data = params.data || formatDateYMD(new Date());
        const escopo = params.escopo ?? "dia";
        const invertida = escopo === "cn" ? recusarJanelaInvertida(data, params.dataFim) : null;
        if (invertida) return invertida;
        let path: string;
        if (escopo === "mes") {
          path = `/plenario/agenda/mes/${data}`;
        } else if (escopo === "cn") {
          path = params.dataFim
            ? `/plenario/agenda/cn/${data}/${params.dataFim}`
            : `/plenario/agenda/cn/${data}`;
        } else {
          path = `/plenario/agenda/dia/${data}`;
        }
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_agenda_plenario", { path }, CACHE_DYNAMIC,
          () => upstreamFetch(path, {}, baseUrl),
        );
        const r = response as any;
        const sessoes = ensureArray(
          r?.Agenda?.Sessoes?.Sessao ??
          r?.AgendaPlenario?.Sessoes?.Sessao ??
          r?.Sessoes?.Sessao ??
          firstArrayDeep(stripWrapper(r)),
        ).map(parseSessaoAgenda);
        // The agenda is forward-looking (sessions scheduled ahead are its point), so the stamp is
        // not cut at today; `mes` covers the whole month the given day falls in.
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          reference_period: escopo === "mes"
            ? carimboDoMes(data)
            : escopo === "cn" && params.dataFim ? `${paraISO(data)}/${paraISO(params.dataFim)}` : carimboDoDia(data),
          retrieved_at: fetchedAt,
        });
        const { itens, ...pagina } = paginar(sessoes, params.limite ?? 10, params.pagina ?? 1, "sessões");
        return resultWithProvenance({ data, escopo, ...pagina, sessoes: itens }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao obter agenda do plenário");
      }
    },
  );

  // F2. senado_resultado_plenario
  server.tool(
    "senado_resultado_plenario",
    "Resultado das sessões plenárias numa data: itens de pauta apreciados, pareceres e resultados. Retorna `{ data, escopo, total, count, pagina, aviso?, sessoes }` — `total` é o nº de sessões, `count` o da página (`limite` padrão 10, `pagina`; um mês passa de 20) —, com cada sessão trazendo `codigoSessao`, `numeroSessao`, `data`, `hora`, `tipo`, `casa` e `itens` (`codigoMateria`, `identificacao`, `ementa`, `resultado`, `parecer` — `resultado`/`parecer` podem vir `null` em itens ainda não deliberados). Sem sessão na data, `total` é 0 e `sessoes` vem vazio. `escopo`: sf (Senado), cn (Congresso) ou mes (resumo do mês). Para a pauta prévia use `senado_agenda_plenario`; orientação de bancada via `senado_orientacao_bancada`.",
    {
      data: z.string().regex(/^\d{8}$/).describe("Data da sessão (YYYYMMDD); para escopo=mes, qualquer dia do mês"),
      escopo: z.enum(["sf", "cn", "mes"]).optional().default("sf").describe("sf = Senado no dia; cn = Congresso no dia; mes = resumo do mês"),
      limite: z.number().int().min(1).max(15).optional().default(10).describe("Máximo de sessões por página (padrão 10, máx. 15) — um mês passa de 20 sessões"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página de sessões (padrão 1)"),
    },
    async (params) => {
      try {
        const escopo = params.escopo ?? "sf";
        const path = escopo === "cn"
          ? `/plenario/resultado/cn/${params.data}`
          : escopo === "mes"
            ? `/plenario/resultado/mes/${params.data}`
            : `/plenario/resultado/${params.data}`;
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_resultado_plenario", { path }, CACHE_ON_DEMAND,
          () => upstreamFetch(path, {}, baseUrl),
        );
        const sessoes = extractSessoesResultado(response).map(parseSessaoResultado);
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          reference_period: escopo === "mes" ? carimboDoMes(params.data) : carimboDoDia(params.data),
          retrieved_at: fetchedAt,
        });
        const { itens, ...pagina } = paginar(sessoes, params.limite ?? 10, params.pagina ?? 1, "sessões");
        return resultWithProvenance({ data: params.data, escopo, ...pagina, sessoes: itens }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao obter resultado do plenário");
      }
    },
  );

  // F3. senado_orientacao_bancada
  server.tool(
    "senado_orientacao_bancada",
    "Orientação de bancada nas votações de plenário: como cada liderança partidária orientou o voto, com placar — essencial para análise de disciplina partidária. Retorna `{ count, votacoes }`, com cada votação trazendo `codigoVotacaoSve`, `descricao`, `materia`, `dataInicio`, `dataTermino`, `sessao`, totais (`totalSim`, `totalNao`, `totalAbstencao`, `obstrucoes`), `quorumInicial`/`quorumFinal` e `orientacoes` (`partido`, `voto`). Informe `data` (um dia) ou o período `dataInicio`/`dataFim`. O `codigoVotacaoSve` é o identificador interno do sistema de votação eletrônica e pertence a um espaço de numeração próprio: NÃO serve como entrada de `senado_obter_votacao` (use a `data` com `senado_search_votacoes` para chegar ao código da votação). Para o resultado das sessões use `senado_resultado_plenario`.",
    {
      data: z.string().regex(/^\d{8}$/).optional().describe("Data da sessão (YYYYMMDD)"),
      dataInicio: z.string().regex(/^\d{8}$/).optional().describe("Data início do período (YYYYMMDD)"),
      dataFim: z.string().regex(/^\d{8}$/).optional().describe("Data fim do período (YYYYMMDD)"),
    },
    async (params) => {
      try {
        const invertida = recusarJanelaInvertida(params.dataInicio, params.dataFim);
        if (invertida) return invertida;
        let path: string;
        if (params.dataInicio && params.dataFim) {
          path = `/plenario/votacao/orientacaoBancada/${params.dataInicio}/${params.dataFim}`;
        } else if (params.data) {
          path = `/plenario/votacao/orientacaoBancada/${params.data}`;
        } else {
          return toolError("Informe 'data' ou o período 'dataInicio'/'dataFim'.", "contrato");
        }
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_orientacao_bancada", { path }, CACHE_ON_DEMAND,
          () => upstreamFetch(path, {}, baseUrl),
        );
        const r = response as any;
        const votacoes = ensureArray(r?.votacoes ?? r).map(parseOrientacaoVotacao);
        const periodo = params.dataInicio && params.dataFim
          ? `${params.dataInicio}/${params.dataFim}`
          : params.data;
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          dataset_id: `orientacaoBancada; ${periodo}`,
          reference_period: params.dataInicio && params.dataFim
            ? carimboDaJanela(params.dataInicio, params.dataFim)
            : carimboDoDia(params.data!),
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance({ count: votacoes.length, votacoes }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao obter orientação de bancada");
      }
    },
  );

  // F4. senado_vetos
  server.tool(
    "senado_vetos",
    "Lista vetos presidenciais em apreciação pelo Congresso Nacional, por ano ou por status de tramitação. Retorna `{ total, count, pagina, aviso?, vetos }`, com cada veto trazendo `codigo`, `identificacao`, `ementa`, `emTramitacao`, `materiaVetada`, `tipo` (total/parcial), `assunto` e `dataLimiteVotacao` (prazo de sobrestamento de pauta). Paginado por `limite` (padrão 50, máx. 80) e `pagina` (`aviso` indica que há mais). Informe `ano` OU `status` (tramitando/antes-rcn/encerrados). Para o resultado da votação de um veto use `senado_resultado_veto`.",
    {
      ano: z.number().int().min(1990).max(2100).optional().describe("Vetos do ano informado"),
      status: z.enum(["tramitando", "antes-rcn", "encerrados"]).optional().describe("tramitando = pós-RCN 1/2013 em tramitação (padrão); antes-rcn = anteriores à RCN; encerrados = tramitação encerrada"),
      limite: z.number().int().min(1).max(80).optional().default(50).describe("Máximo de vetos por página (padrão 50, máx. 80)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const path = params.ano
          ? `/materia/vetos/${params.ano}`
          : params.status === "antes-rcn"
            ? "/materia/vetos/antesrcn"
            : params.status === "encerrados"
              ? "/materia/vetos/encerrados"
              : "/materia/vetos/aposrcn";
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_vetos", { path }, CACHE_ON_DEMAND,
          () => upstreamFetch(path, {}, baseUrl),
        );
        const body = stripWrapper(response);
        const todos = ensureArray((body as any)?.Vetos?.Veto ?? firstArrayDeep(body)).map(parseVeto);
        const { itens: vetos, ...pagina } = paginar(todos, params.limite ?? 50, params.pagina ?? 1, "vetos");
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          reference_period: params.ano ? String(params.ano) : undefined,
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          ...pagina,
          vetos,
        }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao listar vetos");
      }
    },
  );

  // F5. senado_resultado_veto
  server.tool(
    "senado_resultado_veto",
    "Obtém o resultado da apreciação de um veto presidencial. Retorna `{ codigo, tipo, resultado }`, onde `resultado` é o objeto bruto da API (sem wrappers), com campos variáveis — tipicamente identificação do veto, situação por dispositivo (ex.: \"Rejeitado\"/\"Mantido\") e link do PDF do resultado nominal (`PdfsResultadoVotacao`). A API **não** fornece placar numérico (sim/não) aqui — o detalhamento nominal está no PDF; vem **objeto vazio** quando o veto ainda não foi votado e **retorna erro** se o `codigo` não existir. `tipo` define o que `codigo` representa: `veto` (código do veto, padrão), `materia` (código do projeto vetado) ou `dispositivo` (dispositivo de veto parcial) — as três chaves apontam para o mesmo veto. Obtenha o código via `senado_vetos`. Para **listar** vetos (não o resultado de um) use `senado_vetos`.",
    {
      codigo: z.number().int().positive().describe("Código do veto, da matéria vetada ou do dispositivo — qual deles depende de `tipo`"),
      tipo: z.enum(["veto", "materia", "dispositivo"]).optional().default("veto").describe("Define a chave em codigo: veto = código do veto (padrão); materia = código do projeto vetado; dispositivo = dispositivo de veto parcial"),
    },
    async (params) => {
      try {
        const tipo = params.tipo ?? "veto";
        const path = tipo === "materia"
          ? `/plenario/resultado/veto/materia/${params.codigo}`
          : tipo === "dispositivo"
            ? `/plenario/resultado/veto/dispositivo/${params.codigo}`
            : `/plenario/resultado/veto/${params.codigo}`;
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_resultado_veto", { path }, CACHE_ON_DEMAND,
          () => upstreamFetch(path, {}, baseUrl),
        );
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          dataset_id: `${tipo}=${params.codigo}`, retrieved_at: fetchedAt,
        });
        return resultWithProvenance({ codigo: params.codigo, tipo, resultado: stripWrapper(response) }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao obter resultado do veto");
      }
    },
  );

  // F6. senado_encontro_plenario
  server.tool(
    "senado_encontro_plenario",
    "Detalhes de um encontro legislativo (sessão de plenário). Retorna `{ codigo, secao, encontro }`, onde `encontro` é o objeto bruto da API (ou array, quando o upstream traz vários) cujos campos variam conforme a `secao` escolhida: `detalhes` (padrão) traz dados gerais da sessão (tipo, data, situação, presença); `pauta` traz as matérias previstas; `resultado` traz os itens apreciados e seus resultados; `resumo` traz uma síntese. Os usos da palavra (quem falou) são omitidos em todas as seções — vêm contados em `usosDaPalavraOmitidos`, com `aviso`, e se listam paginados em `senado_discursos_plenario`. `encontro` pode vir vazio se a seção não tiver dados, e a chamada retorna erro se o `codigo` não existir. Obtenha o `codigo` via `senado_agenda_plenario` ou `senado_resultado_plenario`.",
    {
      codigo: z.number().int().positive().describe("Código do encontro/sessão"),
      secao: z.enum(["detalhes", "pauta", "resultado", "resumo"]).optional().default("detalhes").describe("Qual seção do encontro consultar"),
    },
    async (params) => {
      try {
        const secao = params.secao ?? "detalhes";
        const path = secao === "detalhes"
          ? `/plenario/encontro/${params.codigo}`
          : `/plenario/encontro/${params.codigo}/${secao}`;
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_encontro_plenario", { path }, CACHE_ON_DEMAND,
          () => upstreamFetch(path, {}, baseUrl),
        );
        const body = stripWrapper(response);
        // OBS-15: `detalhes` embeds the full `encontroRealizado` (42+ usos da palavra, pauta
        // duplicada — ~275 KB), which is already served by the pauta/resultado seções. Prune it.
        const encontros = ensureArray((body as any)?.encontros?.encontro ?? body).map((e: any) => {
          if (e && typeof e === "object" && !Array.isArray(e) && "encontroRealizado" in e) {
            const { encontroRealizado: _omit, ...rest } = e;
            return rest;
          }
          return e;
        });
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          dataset_id: `encontro=${params.codigo}; secao=${secao}`, retrieved_at: fetchedAt,
        });
        const { podado, codigos } = podarUsosPalavra(encontros);
        const lista = podado as unknown[];
        return resultWithProvenance({
          codigo: params.codigo,
          secao,
          encontro: lista.length === 1 ? lista[0] : lista,
          ...(codigos.size > 0
            ? {
                usosDaPalavraOmitidos: codigos.size,
                aviso:
                  `${codigos.size} usos da palavra (quem falou e o resumo) foram omitidos — passavam do tamanho que o cliente recebe. ` +
                  "Liste-os, paginados, em senado_discursos_plenario com a data da sessão; o texto integral de cada um sai em senado_discurso_texto.",
              }
            : {}),
        }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao obter encontro do plenário");
      }
    },
  );

  // F7. senado_tabelas_plenario
  server.tool(
    "senado_tabelas_plenario",
    "Consulta tabelas de referência do plenário para resolver códigos/domínios, conforme `tabela`: `tipos-sessao` (espécies de sessão plenária), `tipos-comparecimento` (situações de presença) ou `legislaturas` (períodos legislativos com datas). Retorna `{ tabela, total, count, pagina, aviso?, linhas }` — `count` é o nº da página e `total` o disponível; `count < total` indica corte (`pagina` seguinte; `legislaturas` passa de 50 linhas); `count` 0 quando o `filtro` não casa. Cada linha traz o código/sigla e a descrição do domínio (campos conforme a API). Use para interpretar campos como `tipo` de `senado_agenda_plenario`/`senado_resultado_plenario`. Para tabelas do processo legislativo (assuntos, classes, situações) use `senado_tabelas_processo`. Ex.: `{ tabela: 'legislaturas' }` ou `{ tabela: 'tipos-sessao', filtro: 'deliberativa' }`.",
    {
      tabela: z.enum(["tipos-sessao", "tipos-comparecimento", "legislaturas"]).describe("Domínio a consultar: tipos-sessao (espécies de sessão); tipos-comparecimento (situações de presença); legislaturas (períodos com datas)"),
      filtro: z.string().optional().describe("Busca textual sobre qualquer campo da linha; count 0 se nada casar"),
      limite: z.number().int().min(1).max(50).optional().default(50).describe("Máximo de linhas por página (padrão e máx. 50); count < total sinaliza corte"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const path = params.tabela === "tipos-sessao"
          ? "/plenario/tiposSessao"
          : params.tabela === "tipos-comparecimento"
            ? "/plenario/lista/tiposComparecimento"
            : "/plenario/lista/legislaturas";
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_tabelas_plenario",
          { tabela: params.tabela },
          CACHE_STATIC,
          () => upstreamFetch(path, {}, baseUrl),
        );
        let linhas = firstArrayDeep(stripWrapper(response));
        if (params.filtro) {
          const f = params.filtro.toLowerCase();
          linhas = linhas.filter((l: any) => JSON.stringify(l).toLowerCase().includes(f));
        }
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          dataset_id: `tabela=${params.tabela}`, retrieved_at: fetchedAt,
        });
        const { itens: daPagina, ...pagina } = paginar(linhas, params.limite ?? 50, params.pagina ?? 1, "linhas", "ou use `filtro`");
        return resultWithProvenance({ tabela: params.tabela, ...pagina, linhas: daPagina }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao consultar tabela do plenário");
      }
    },
  );
}
