/**
 * Group B — Bills / Matérias Legislativas (2 tools)
 * senado_buscar_materias,
 * senado_obter_materia (enum `secao`: detalhe | tramitacao | textos)
 * Note: senado_votos_materia is registered in votacoes.ts (Group D) as D4.
 *
 * Migrated to the v3 /processo API — the legacy /materia/* endpoints are
 * deprecated upstream. Tool names and output keys remain stable; codigoMateria
 * is still the primary input (v3 accepts it as a bridge parameter).
 */

import { paginar } from "../utils/paginar.js";
import type { SenadoToolHost } from "../tool-host.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { toolError, errorFrom, buildParams, ensureArray, safeInt } from "../utils/validation.js";
import { provenanceFor, resultWithProvenance, type FieldSource } from "../utils/provenance.js";
import { CACHE_ON_DEMAND, CACHE_DYNAMIC } from "../types.js";
import { avisoDeCorte, carimboDaJanela, recusarJanelaInvertida } from "../utils/janela.js";

/** Convert YYYYMMDD → YYYY-MM-DD when needed (v3 endpoints require ISO dates). */
export function ensureISODate(d: string | undefined): string | undefined {
  if (!d) return undefined;
  return /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d;
}

function datePart(d: string | null | undefined): string {
  return d ? String(d).split("T")[0] : "";
}

/** Parse a /processo search result item (flat camelCase). */
export function parseProcessoResumo(p: any) {
  const m = typeof p.identificacao === "string" ? p.identificacao.match(/^(\S+)\s+(\d+)\/(\d{4})/) : null;
  return {
    sigla: p.sigla || (m ? m[1] : ""),
    numero: safeInt(p.numero ?? (m ? m[2] : 0)),
    ano: safeInt(p.ano ?? (m ? m[3] : 0)),
    identificacao: p.identificacao || null,
    dataApresentacao: p.dataApresentacao || null,
    ementa: p.ementa || null,
    autor: p.autoria || null,
    situacao: p.situacaoAtual || null,
    tramitando: p.tramitando === "Sim" || p.tramitando === "S" ? true
      : p.tramitando === "Não" || p.tramitando === "N" ? false : null,
    url: p.urlDocumento || null,
    codigo: p.codigoMateria ?? null,
    idProcesso: p.id ?? null,
  };
}

/** Parse a /processo/{id} detail response (does not include ementa — that comes from search). */
export function parseProcessoDetalhe(det: any) {
  const autuacoes = ensureArray(det.autuacoes);
  // 2026-08: o upstream moveu a autoria do topo (autoriaIniciativa) para
  // documento.autoria (mesmo shape interno). Lemos as duas — detectado pelo
  // contrato noturno (contract-tests.yml) via monitor do portfólio.
  const autorPrincipal =
    ensureArray(det.documento?.autoria)[0] ?? ensureArray(det.autoriaIniciativa)[0];
  const deliberacao = det.deliberacao && Object.keys(det.deliberacao).length > 0 ? {
    data: det.deliberacao.data || null,
    tipo: det.deliberacao.tipoDeliberacao || det.deliberacao.siglaTipo || null,
    destino: det.deliberacao.destino || null,
  } : null;
  const normaGerada = det.normaGerada && Object.keys(det.normaGerada).length > 0 ? det.normaGerada : null;
  return {
    codigo: det.codigoMateria ?? null,
    idProcesso: det.id ?? null,
    sigla: det.sigla || "",
    numero: safeInt(det.numero),
    ano: safeInt(det.ano),
    identificacao: det.identificacao || null,
    apelido: det.apelido || null,
    autor: autorPrincipal?.autor || null,
    tipoAutor: autorPrincipal?.descricaoTipo || null,
    situacao: det.situacaoAtual || null,
    localAtual: autuacoes[0]?.nomeEnteControleAtual || null,
    dataApresentacao: det.documento?.dataApresentacao || det.dataInicioEfetivo || null,
    dataUltimaAtualizacao: det.dataSituacaoAtual || null,
    indexacao: typeof det.documento?.indexacao === "string" ? det.documento.indexacao.trim() : null,
    url: det.documento?.url || null,
    tramitando: det.tramitando === "Sim" || det.tramitando === "S" ? true
      : det.tramitando === "Não" || det.tramitando === "N" ? false : null,
    classificacoes: ensureArray(det.classificacoes).map((c: any) => c.descricaoHierarquia || c.descricao).filter(Boolean),
    deliberacao,
    normaGerada,
  };
}

/** Pick the current rapporteur from /processo/relatoria results (or the most recent one). */
export function pickRelatorAtual(relatorias: any[]) {
  const list = ensureArray(relatorias);
  if (list.length === 0) return null;
  const atual = list.find((r: any) => !r.dataDestituicao) ??
    list.slice().sort((a: any, b: any) =>
      String(b.dataDesignacao || "").localeCompare(String(a.dataDesignacao || "")))[0];
  return {
    nome: atual.nomeParlamentar || atual.nomeCompleto || "",
    partido: atual.siglaPartidoParlamentar || null,
    uf: atual.ufParlamentar || null,
    tipo: atual.descricaoTipoRelator || null,
    comissao: atual.siglaColegiado || null,
    dataDesignacao: atual.dataDesignacao || null,
    dataDestituicao: atual.dataDestituicao || null,
  };
}

/** Flatten autuacoes[].informesLegislativos into a chronological tramitação list. */
export function parseInformesTramitacao(det: any) {
  const informes: any[] = [];
  for (const aut of ensureArray(det.autuacoes)) {
    for (const inf of ensureArray((aut as any).informesLegislativos)) {
      informes.push({
        data: inf.data || "",
        local: inf.colegiado?.nome || inf.enteAdministrativo?.nome || null,
        descricao: inf.descricao || null,
      });
    }
  }
  informes.sort((a, b) => String(a.data).localeCompare(String(b.data)));
  return informes;
}

/** Parse a /processo/documento item. */
export function parseDocumentoProcesso(d: any) {
  return {
    tipo: d.descricaoTipo || d.siglaTipo || "Documento",
    formato: d.siglaTipo || null,
    identificacao: d.identificacao || null,
    data: d.dataDocumento || null,
    autoria: d.autoria || null,
    url: d.urlDocumento || "",
  };
}

/**
 * Resolve codigoMateria → processo summary item via /processo?codigoMateria=.
 * Devolve também o `fetchedAt` do cache p/ a granularidade por-campo (o resumo dá a `ementa`).
 */
/**
 * Proveniência de `senado_obter_materia` secao=detalhe, que funde 3 endpoints: o detalhe
 * (`/processo/{id}`, fonte de topo), a `ementa` do resumo (`/processo`) e o `relator` da
 * relatoria (`/processo/relatoria`, só quando há relator), cada um com o seu instante real.
 *
 * Os três são lidos em momentos (e de entradas de cache) distintos, então o detalhe
 * também entra como sub-fonte: o `retrieved_at` do topo é derivado pelo adaptador como o
 * MAIS ANTIGO das três (contrato §3) e, sem este item, o instante do detalhe sumiria do
 * bloco quando o resumo fosse mais velho. Antes da 3.17.0 o topo era o fetch do detalhe,
 * feito DEPOIS das sub-fontes — com a regra da v1.2 (que a 1.3 mantém), a lib lançaria e a tool cairia.
 */
export function provenanceMateriaDetalhe(
  baseUrl: string,
  a: {
    codigoMateria: number;
    idProcesso: string | number;
    detalhe: { dataApresentacao?: string | null; ano?: number | null } & Record<string, unknown>;
    detalheFetchedAt: string;
    resumoFetchedAt: string;
    /** Instante da relatoria; omitido quando a resposta não traz relator. */
    relatoriaFetchedAt?: string;
    /** Se cada leitura veio do cache do servidor (`fromCache`); omitido = não distingue. */
    doCache?: { detalhe?: boolean; resumo?: boolean; relatoria?: boolean };
  },
) {
  const base = baseUrl.replace(/\/$/, "");
  const dataset_id = `codigoMateria=${a.codigoMateria}`;
  const fieldSources: FieldSource[] = [
    {
      fields: Object.keys(a.detalhe),
      source_url: `${base}/processo/${a.idProcesso}`,
      dataset_id,
      retrieved_at: a.detalheFetchedAt,
      served_from_cache: a.doCache?.detalhe,
    },
    {
      fields: ["ementa"],
      source_url: `${base}/processo`,
      dataset_id,
      retrieved_at: a.resumoFetchedAt,
      served_from_cache: a.doCache?.resumo,
    },
  ];
  if (a.relatoriaFetchedAt !== undefined) {
    fieldSources.push({
      fields: ["relator"],
      source_url: `${base}/processo/relatoria`,
      dataset_id,
      retrieved_at: a.relatoriaFetchedAt,
      served_from_cache: a.doCache?.relatoria,
    });
  }
  return provenanceFor("SENADO_LEGIS", baseUrl, `/processo/${a.idProcesso}`, {
    dataset_id,
    reference_period: a.detalhe.dataApresentacao || (a.detalhe.ano ? String(a.detalhe.ano) : undefined),
    retrieved_at: a.detalheFetchedAt,
    field_sources: fieldSources,
  });
}

async function resolveProcesso(
  codigoMateria: number,
  baseUrl: string,
): Promise<{ item: any; fetchedAt: string; fromCache: boolean }> {
  const { value: response, fetchedAt, fromCache } = await cachedFetchWithMeta(
    "_processo_por_materia",
    { codigoMateria },
    CACHE_ON_DEMAND,
    () => upstreamFetch("/processo", { codigoMateria: String(codigoMateria) }, baseUrl),
  );
  const item = ensureArray(response)[0];
  if (!item || !(item as any).id) {
    throw new Error(`Matéria ${codigoMateria} não encontrada na API de processos`);
  }
  return { item, fetchedAt, fromCache };
}

/**
 * Zero resultado por palavra-chave não é prova de que o tema não existe: a
 * busca é REMOTA e casa contra as palavras-chave que o próprio Senado indexa,
 * com tesauro dele. Medido na produção em 16/09/2026: "maconha" e "cannabis"
 * acham as mesmas 6 matérias (o tesauro cobre), mas "remédio" acha 0 contra 16
 * de "medicamento" e "carro" acha 5 contra 151 de "veículo". Como o casamento
 * é da fonte, o conserto local é dizer o que fazer em seguida — não uma tabela
 * de tradução, que aqui só repetiria o tesauro do Senado.
 */
export function dicaBuscaVazia(palavraChave: string): string {
  return (
    `Nenhuma matéria indexada com a palavra-chave "${palavraChave}". A busca casa contra as palavras-chave ` +
    "que o Senado atribui a cada processo, no vocabulário dele: tente o termo técnico ou mais geral " +
    "(medicamento, não remédio; veículo, não carro), o singular, um sinônimo, " +
    "ou combine com `ano`/`sigla` em vez da palavra-chave."
  );
}

export function registerMateriasTools(server: SenadoToolHost, baseUrl: string) {
  // B1. senado_buscar_materias
  server.tool(
    "senado_buscar_materias",
    "Busca matérias legislativas por tipo (PEC, PL, PLP, MPV), número, ano, palavras-chave, autor, período de apresentação ou situação de tramitação; informe ao menos um critério. Para pedidos como 'matérias recentes sobre X', use `palavraChave`, `ano` ou `dataInicioApresentacao`/`dataFimApresentacao`, `ordenarPor: 'dataApresentacao'`, `ordem: 'desc'` e `limite` baixo (ex: 10); não é necessário chamar detalhes para listar resultados. Retorna `{ count, total, pagina, aviso?, materias[] }`, cada item com `codigo` (codigoMateria), `sigla`, `numero`, `ano`, `ementa`, `autor`, `situacao`, `dataApresentacao`, `url` e `tramitando`. Use `codigo` em `senado_obter_materia` apenas quando o usuário pedir detalhe/tramitação/textos. `limite` padrão 50 (máx. 80) e `pagina` para os demais; ao truncar inclui `aviso`. Ex.: `{ palavraChave: 'inteligência artificial', ano: 2025, limite: 10 }` ou `{ sigla: 'PEC', numero: 45, ano: 2019 }` (datas em YYYYMMDD ou ISO).",
    {
      sigla: z.string().optional().describe("Tipo: PEC, PL, PLP, MPV, PDL, PRS, etc."),
      numero: z.number().int().positive().optional().describe("Número da matéria"),
      ano: z.number().int().min(1900).max(2100).optional().describe("Ano da matéria"),
      palavraChave: z.string().optional().describe("Termo livre buscado nas palavras-chave do processo"),
      autorNome: z.string().optional().describe("Nome do autor"),
      tramitando: z.boolean().optional().describe("Apenas em tramitação"),
      dataInicioApresentacao: z.string().regex(/^(\d{8}|\d{4}-\d{2}-\d{2})$/).optional().describe("Data inicial de apresentação (YYYYMMDD ou YYYY-MM-DD)"),
      dataFimApresentacao: z.string().regex(/^(\d{8}|\d{4}-\d{2}-\d{2})$/).optional().describe("Data final de apresentação (YYYYMMDD ou YYYY-MM-DD)"),
      ordenarPor: z.enum(["relevancia", "dataApresentacao"]).optional().default("dataApresentacao").describe("Ordenação local; padrão dataApresentacao para favorecer pedidos recentes"),
      ordem: z.enum(["asc", "desc"]).optional().default("desc").describe("Direção da ordenação quando ordenarPor=dataApresentacao"),
      limite: z.number().int().min(1).max(80).optional().default(50).describe("Máximo de matérias por página (padrão 50, máx. 80)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const invertida = recusarJanelaInvertida(params.dataInicioApresentacao, params.dataFimApresentacao);
        if (invertida) return invertida;
        const di = ensureISODate(params.dataInicioApresentacao);
        const df = ensureISODate(params.dataFimApresentacao);
        const qp = buildParams({
          sigla: params.sigla?.toUpperCase(),
          numero: params.numero,
          ano: params.ano,
          termo: params.palavraChave,
          autor: params.autorNome,
          tramitando: params.tramitando !== undefined ? (params.tramitando ? "S" : "N") : undefined,
          dataInicioApresentacao: di,
          dataFimApresentacao: df,
        });
        if (Object.keys(qp).length === 0) {
          return toolError("É obrigatório informar pelo menos um critério de busca.", "contrato");
        }
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_buscar_materias",
          qp,
          CACHE_ON_DEMAND,
          () => upstreamFetch("/processo", qp, baseUrl),
        );
        let todos = ensureArray(response).map(parseProcessoResumo);
        if (di) {
          todos = todos.filter((m) => datePart(m.dataApresentacao) >= di);
        }
        if (df) {
          todos = todos.filter((m) => datePart(m.dataApresentacao) <= df);
        }
        if (params.ordenarPor === "dataApresentacao") {
          const multiplier = (params.ordem ?? "desc") === "asc" ? 1 : -1;
          todos = todos.slice().sort((a, b) =>
            multiplier * datePart(a.dataApresentacao).localeCompare(datePart(b.dataApresentacao)));
        }
        const limite = params.limite ?? 50;
        const pagina = params.pagina ?? 1;
        const materias = todos.slice((pagina - 1) * limite, pagina * limite);
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/processo", {
          reference_period: di && df ? carimboDaJanela(di, df) : params.ano ? String(params.ano) : di || df || undefined,
          retrieved_at: fetchedAt,
        });
        const aviso = avisoDeCorte(todos, limite, (m) => m.dataApresentacao, "resultados", pagina);
        return resultWithProvenance({
          count: materias.length,
          total: todos.length,
          pagina,
          ...(aviso ? { aviso } : {}),
          // Zero calado é beco sem saída (ver dicaBuscaVazia).
          ...(todos.length === 0 && params.palavraChave ? { dica: dicaBuscaVazia(params.palavraChave) } : {}),
          materias,
        }, prov);
      } catch (e) {
        return errorFrom(e, "Erro na busca de matérias");
      }
    },
  );

  // B2. senado_obter_materia (secao: detalhe | tramitacao | textos)
  server.tool(
    "senado_obter_materia",
    "Obtém dados de uma matéria pelo `codigoMateria`, conforme `secao` (padrão `detalhe`): " +
      "`detalhe` → objeto com `identificacao`, `apelido`, `ementa`, `autor`, `situacao`, `localAtual`, `dataApresentacao`, `indexacao`, `classificacoes[]`, `tramitando`, `relator` (nome/partido/uf/comissão), `deliberacao` e `normaGerada`. " +
      "`tramitacao` → histórico de tramitação cronológico em `tramitacoes[]` (`data`, `local`, `descricao`), com `count`/`total` (mantém os mais recentes ao truncar). " +
      "`textos` → documentos da matéria em `textos[]` (`tipo`, `formato`, `identificacao`, `data`, `autoria`, `url`), do mais recente ao mais antigo. " +
      "`limite` (padrão 100 e 50, máx. 120) e `pagina` aplicam-se a tramitacao/textos (ao truncar inclui `aviso`). Obtenha o `codigoMateria` via `senado_buscar_materias`.",
    {
      codigoMateria: z.number().int().positive().describe("Código único da matéria"),
      secao: z.enum(["detalhe", "tramitacao", "textos"]).optional().default("detalhe").describe("detalhe (situação/relator), tramitacao (histórico) ou textos (documentos)"),
      limite: z.number().int().min(1).max(120).optional().describe("Máximo de itens por página em tramitacao/textos (padrão: 100 tramitacao, 50 textos; máx. 120)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página em tramitacao/textos (padrão 1; na tramitação, a página 1 traz os eventos mais recentes)"),
    },
    async (params) => {
      try {
        const secao = params.secao ?? "detalhe";

        if (secao === "tramitacao") {
          const { item: resumo } = await resolveProcesso(params.codigoMateria, baseUrl);
          const { value: detalheRes, fetchedAt } = await cachedFetchWithMeta(
            "senado_tramitacao_materia",
            { idProcesso: resumo.id },
            CACHE_DYNAMIC,
            () => upstreamFetch(`/processo/${resumo.id}`, {}, baseUrl),
          );
          const todas = parseInformesTramitacao(detalheRes as any);
          const limite = params.limite ?? 100;
          const pagina = params.pagina ?? 1;
          // Página 1 = os `limite` eventos mais recentes, em ordem cronológica; a página seguinte recua no tempo.
          const fim = Math.max(0, todas.length - (pagina - 1) * limite);
          const inicio = Math.max(0, fim - limite);
          const tramitacoes = todas.slice(inicio, fim);
          const prov = provenanceFor("SENADO_LEGIS", baseUrl, `/processo/${resumo.id}`, {
            dataset_id: `codigoMateria=${params.codigoMateria}`,
            reference_period: todas[todas.length - 1]?.data || undefined,
            retrieved_at: fetchedAt,
          });
          return resultWithProvenance({
            codigoMateria: params.codigoMateria,
            secao,
            idProcesso: resumo.id,
            count: tramitacoes.length,
            total: todas.length,
            pagina,
            ...(inicio > 0
              ? { aviso: `Exibindo ${tramitacoes.length} de ${todas.length} eventos (página ${pagina}, dos mais recentes para trás). Use pagina=${pagina + 1} para os anteriores.` }
              : {}),
            tramitacoes,
          }, prov);
        }

        if (secao === "textos") {
          const { value: response, fetchedAt } = await cachedFetchWithMeta(
            "senado_textos_materia",
            { codigo: params.codigoMateria },
            CACHE_ON_DEMAND,
            () => upstreamFetch("/processo/documento", { codigoMateria: String(params.codigoMateria) }, baseUrl),
          );
          const todos = ensureArray(response)
            .map(parseDocumentoProcesso)
            .sort((a, b) => String(b.data || "").localeCompare(String(a.data || "")));
          const { itens: textos, ...pagina } = paginar(todos, params.limite ?? 50, params.pagina ?? 1, "documentos");
          const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/processo/documento", {
            dataset_id: `codigoMateria=${params.codigoMateria}`,
            reference_period: todos[0]?.data || undefined,
            retrieved_at: fetchedAt,
          });
          return resultWithProvenance({
            codigoMateria: params.codigoMateria,
            secao,
            ...pagina,
            textos,
          }, prov);
        }

        // secao === "detalhe" (padrão) — funde 3 endpoints numa só resposta, então a
        // proveniência ganha granularidade por-campo (field_sources): a fonte de topo é o
        // detalhe (/processo/{id}); a `ementa` vem do resumo (/processo) e o `relator` da
        // relatoria (/processo/relatoria), cada um com o seu retrieved_at real; o do topo é
        // o mais antigo dos três (ver `provenanceMateriaDetalhe`).
        const [resumoRes, relatoriasRes] = await Promise.all([
          resolveProcesso(params.codigoMateria, baseUrl),
          cachedFetchWithMeta(
            "_processo_relatoria",
            { codigoMateria: params.codigoMateria },
            CACHE_ON_DEMAND,
            () => upstreamFetch("/processo/relatoria", { codigoMateria: String(params.codigoMateria) }, baseUrl),
          ).catch(() => null),
        ]);
        const resumo = resumoRes.item;
        const { value: detalheRes, fetchedAt, fromCache } = await cachedFetchWithMeta(
          "senado_obter_materia",
          { idProcesso: resumo.id },
          CACHE_ON_DEMAND,
          () => upstreamFetch(`/processo/${resumo.id}`, {}, baseUrl),
        );
        const detalhe = parseProcessoDetalhe(detalheRes as any);
        const relator = pickRelatorAtual(ensureArray(relatoriasRes?.value));
        const prov = provenanceMateriaDetalhe(baseUrl, {
          codigoMateria: params.codigoMateria,
          idProcesso: resumo.id,
          detalhe,
          detalheFetchedAt: fetchedAt,
          resumoFetchedAt: resumoRes.fetchedAt,
          relatoriaFetchedAt: relator ? relatoriasRes?.fetchedAt : undefined,
          doCache: { detalhe: fromCache, resumo: resumoRes.fromCache, relatoria: relatoriasRes?.fromCache },
        });
        return resultWithProvenance({
          ...detalhe,
          secao,
          ementa: resumo.ementa || null,
          relator,
        }, prov);
      } catch (e) {
        return errorFrom(e, "Matéria não encontrada");
      }
    },
  );

  // senado_votos_materia is in votacoes.ts (Group D) as D4
}
