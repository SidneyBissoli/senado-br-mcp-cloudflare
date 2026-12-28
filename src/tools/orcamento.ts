/**
 * Group K — Orçamento / Budget (1 tool)
 * senado_orcamento_parlamentar (enum `tipo`: emendas | oficios)
 */

import { paginarComProjecao } from "../utils/paginar-tamanho.js";
import type { SenadoToolHost } from "../tool-host.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { codigoPositivo, errorFrom, ensureArray, safeInt, normalizeText } from "../utils/validation.js";
import { colecaoOficial, digArrayRoot } from "../utils/upstream-parse.js";
import { derivadoSe, NOTA_DERIVACAO_SOMAS, provenanceFor, resultWithProvenance, type Provenance } from "../utils/provenance.js";
import { CACHE_SEMI_STATIC, MAX_RESPONSE_SIZE_LARGE } from "../types.js";

/**
 * Parse a budget amendment batch (ListaLoteEmendas.LotesEmendasOrcamento.LoteEmendasOrcamento).
 * The upstream has no `valor`/`descricao` fields — each row is an author's batch with a
 * count of amendments tied to a budget bill (LOA/LDO/PPA).
 */
export function parseEmenda(e: any) {
  const num = e.NumeroMateria || e.numero || null;
  const ano = e.AnoMateria || e.ano || null;
  const sigla = e.SiglaTipoPlOrcamento || "";
  return {
    autor: e.NomeAutorOrcamento || null,
    codigoAutor: safeInt(e.CodigoAutorOrcamento) || null,
    quantidadeEmendas: safeInt(e.QuantidadeEmendas),
    anoExecucao: e.AnoExecucao || null,
    materia: num && ano ? `${sigla ? sigla + " " : ""}${num}/${ano}` : null,
    tipoPl: e.DescricaoTipoPlOrcamento || null,
    dataOperacao: e.DataOperacao || null,
    ativo: normalizeText(e.IndicadorAtivo) === "sim",
  };
}

// Validar a coleção inteira antes do cache e do recorte anual. Há ofícios
// sem o campo emendas. Uma emenda presente precisa identificar o orçamento.
function lerOficios(resposta: unknown) {
  return colecaoOficial(resposta, ["OrcamentoOficios.Oficios.Oficio", ""], "ofícios do orçamento", oficio =>
    codigoPositivo(oficio.id) !== null &&
    ("nome" in oficio || "dataInclusao" in oficio || "numeroProtocoloApresentacao" in oficio || "emendas" in oficio) &&
    ensureArray(oficio.emendas).every(emenda => {
      const ano = codigoPositivo(emenda?.ano);
      return ano !== null && ano >= 1000 && ano <= 9999 &&
        ("numero" in emenda || "tipo" in emenda || "nomeFavorecido" in emenda || "notaEmpenho" in emenda);
    }));
}

/**
 * Parse a destination-indication letter (ofício). Each oficio routes the funds of one or
 * more already-approved amendments (execution phase); the heavy `emendas[]` detail is
 * projected out by default. When `ano` is given, only that budget year's emendas are
 * counted/returned; with `incluirEmendas`, the per-emenda execution detail is included.
 */
export function parseOficio(o: any, ano?: number, incluirEmendas = false) {
  const emendas = ensureArray(o.emendas);
  const doAno = ano ? emendas.filter((e: any) => String(e.ano) === String(ano)) : emendas;
  const base: Record<string, unknown> = {
    id: o.id ?? null,
    autor: [o.tratamento, o.nome].filter(Boolean).join(" ").trim() || o.nome || null,
    protocolo: o.numeroProtocoloApresentacao || null,
    dataInclusao: o.dataInclusao ? String(o.dataInclusao).split("T")[0] : null,
    quantidadeEmendas: doAno.length,
  };
  if (incluirEmendas) {
    base.emendas = doAno.map((e: any) => ({
      numero: e.numero || null,
      ano: e.ano || null,
      tipo: e.tipo || null,
      autor: e.autor || null,
      favorecido: e.nomeFavorecido || null,
      cnpjFavorecido: e.cnpjFavorecido || null,
      orgao: e.nomeOrgaoUge || null,
      acaoOrcamentaria: e.acaoOrcamentaria || null,
      notaEmpenho: e.notaEmpenho || null,
    }));
  }
  return base;
}

/**
 * Filtro por ano + página do modo `tipo: emendas`. Até a 3.28.1 `ano`, `limite` e `pagina` só
 * valiam para `oficios` (estava escrito, mas ninguém lê schema assim): "emendas de 2023" devolvia
 * os 7.513 lotes da base, de vários anos, numa resposta só (achado da calibração do plano de
 * quatro camadas, 30/11/2026). `ano` é o ano do ORÇAMENTO (`anoExecucao`) — o mesmo sentido que
 * já tinha em `oficios`: a `LOA 29/2023` é o orçamento de 2024.
 */
export function paginarLotesDeEmendas<T extends { anoExecucao: string | null }>(
  lotes: T[],
  ano: number | undefined,
  limite: number,
  pagina: number,
) {
  const filtrados = ano ? lotes.filter((l) => String(l.anoExecucao) === String(ano)) : lotes;
  const inicio = (pagina - 1) * limite;
  const emendas = filtrados.slice(inicio, inicio + limite);
  const resto = filtrados.length - (inicio + emendas.length);
  return {
    ano: ano ?? null,
    count: emendas.length,
    total: filtrados.length,
    pagina,
    ...(resto > 0
      ? {
          aviso:
            `Exibindo ${emendas.length} de ${filtrados.length} lotes de emendas` +
            `${ano ? ` do orçamento de ${ano}` : " (todos os anos — filtre por `ano`)"}. Use pagina=${pagina + 1} para os próximos.`,
        }
      : {}),
    emendas,
  };
}

/**
 * Ranking de autores do modo `tipo: emendas` (`agruparPor: "autor"`). Sem ele, "quem mais apresentou
 * emendas ao orçamento de 2024" obrigava o modelo a somar à mão 1.110 lotes em várias páginas — e a
 * conta errada (ou a soma só da 1ª página) sai com cara de ranking. A soma é do servidor; o
 * `codigoAutor` é o da base do orçamento (não o código de senador), e a fonte mistura deputados,
 * senadores, comissões e bancadas sem campo que os distinga.
 */
export function rankingDeAutores<T extends { autor: string | null; codigoAutor: number | null; quantidadeEmendas: number | null }>(
  lotes: T[],
  topN: number,
) {
  const grupos = new Map<string, { autor: string | null; codigoAutor: number | null; quantidadeEmendas: number; lotes: number }>();
  for (const l of lotes) {
    const chave = l.codigoAutor != null ? `c${l.codigoAutor}` : `n${l.autor ?? ""}`;
    const g = grupos.get(chave) ?? { autor: l.autor, codigoAutor: l.codigoAutor, quantidadeEmendas: 0, lotes: 0 };
    g.quantidadeEmendas += l.quantidadeEmendas ?? 0;
    g.lotes += 1;
    grupos.set(chave, g);
  }
  const ordenados = [...grupos.values()].sort(
    (a, b) => b.quantidadeEmendas - a.quantidadeEmendas || String(a.autor).localeCompare(String(b.autor), "pt-BR"),
  );
  return {
    agrupadoPor: "autor" as const,
    totalLotes: lotes.length,
    totalEmendas: lotes.reduce((t, l) => t + (l.quantidadeEmendas ?? 0), 0),
    totalAutores: ordenados.length,
    total: ordenados.length,
    count: Math.min(topN, ordenados.length),
    ranking: ordenados.slice(0, topN),
  };
}

/** Proveniência das emendas: derivada só quando o servidor somou (ranking por autor). */
export const provenanceDasEmendas = (prov: Provenance, agrupou: boolean): Provenance =>
  derivadoSe(prov, agrupou, NOTA_DERIVACAO_SOMAS);

/** Ofícios por página quando cada um leva o detalhe das emendas (`incluirEmendas`). */
export const LIMITE_OFICIOS_COM_EMENDAS = 15;

export function registerOrcamentoTools(server: SenadoToolHost, baseUrl: string) {
  // K1. senado_orcamento_parlamentar (tipo: emendas | oficios)
  server.tool(
    "senado_orcamento_parlamentar",
    "Emendas parlamentares ao orçamento da União, conforme `tipo` (padrão `emendas`). " +
      "`tipo: emendas` (proposição) → `{ tipo, ano, count, total, pagina, aviso?, emendas }`, cada item (lote de emendas de um autor) com `autor`, `codigoAutor`, `quantidadeEmendas`, `anoExecucao`, `materia` (peça orçamentária, p.ex. `LOA 29/2023`, que é o orçamento de 2024), `tipoPl`, `dataOperacao` e `ativo`; a base tem milhares de lotes de vários anos — filtre pelo `ano` do orçamento (= `anoExecucao`) e pagine com `limite`/`pagina`; `total` é quantos lotes passam no filtro. Para \"quem mais apresentou emendas\" use `agruparPor: \"autor\"` (com `ano`; `topN`, padrão 10): o servidor soma `quantidadeEmendas` por autor e devolve `{ tipo, ano, agrupadoPor, totalLotes, totalEmendas, totalAutores, total, count, ranking }` (`total` = `totalAutores`); a fonte mistura deputados, senadores, comissões e bancadas — para só senadores, cruze os nomes com `senado_listar_senadores`. " +
      "ATENÇÃO: a fonte NÃO publica o VALOR (R$) das emendas — nem nos lotes nem no detalhe dos ofícios; não há como responder \"quanto\" por este servidor (os valores estão no Portal da Transparência do governo federal). " +
      "`tipo: oficios` (execução — indicação de destino de emendas já aprovadas) → `{ tipo, ano, count, total, pagina, aviso?, oficios }`, cada ofício com `id`, `autor`, `protocolo`, `dataInclusao` e `quantidadeEmendas`; filtre pelo `ano` do orçamento da emenda (recomendado — a base cobre vários anos), pagine com `limite`/`pagina` (com `incluirEmendas` a página tem no máximo 15 ofícios), e use `incluirEmendas: true` para o detalhe de cada emenda (favorecido, CNPJ, órgão, nota de empenho). " +
      "Em ofícios, siga proximaPagina com os mesmos filtros e limite. Um ofício pode ocupar várias páginas. Reúna as emendas por id e trecho.inicio, sem somar quantidadeEmendas repetida. No modo oficios, o ofício é o documento de execução que indica o destino do recurso de uma emenda já aprovada (posterior à proposição); a data do ofício difere do ano do orçamento. " +
      "Para a execução do orçamento interno do próprio Senado (despesas/receitas) use `senado_execucao_orcamentaria`.",
    {
      tipo: z.enum(["emendas", "oficios"]).optional().default("emendas").describe("emendas (lotes de emendas propostas) ou oficios (ofícios de indicação de destino)"),
      ano: z.number().int().min(1990).max(2100).optional().describe("Ano do orçamento da emenda: em tipo=emendas filtra os lotes por `anoExecucao`; em tipo=oficios, os ofícios pelo ano das emendas"),
      limite: z.number().int().min(1).max(200).optional().default(50).describe("Máximo de lotes (tipo=emendas) ou ofícios (tipo=oficios) por página; padrão 50, máx. 200 (com incluirEmendas, no máximo 15 ofícios)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página de lotes ou ofícios (padrão 1)"),
      incluirEmendas: z.boolean().optional().default(false).describe("tipo=oficios: incluir o detalhe das emendas (favorecido, CNPJ, nota de empenho)"),
      agruparPor: z.enum(["autor"]).optional().describe("tipo=emendas: ranking de autores pela soma de emendas apresentadas (use com `ano`)"),
      topN: z.number().int().min(1).max(100).optional().default(10).describe("tipo=emendas com agruparPor: quantos autores no ranking (padrão 10)"),
    },
    async (params) => {
      try {
        const tipo = params.tipo ?? "emendas";
        if (tipo === "oficios") {
          // ~8 MB flat array — raise the fetch guard, then project/paginate so the response
          // stays small (the bulk is each oficio's emendas[] detail).
          const { value: oficiosValidos, fetchedAt } = await cachedFetchWithMeta(
            "senado_orcamento_oficios",
            { baseUrl, formato: 2 },
            CACHE_SEMI_STATIC,
            async () => lerOficios(await upstreamFetch("/orcamento/oficios", {}, baseUrl, { maxSize: MAX_RESPONSE_SIZE_LARGE })),
          );
          const todos = params.ano
            ? oficiosValidos.filter(o => ensureArray(o.emendas).some(e => String(e.ano) === String(params.ano)))
            : oficiosValidos;
          const limite = params.incluirEmendas ? Math.min(params.limite ?? 50, LIMITE_OFICIOS_COM_EMENDAS) : params.limite ?? 50;
          const { itens: oficios, ...pagina } = paginarComProjecao(
            todos, o => parseOficio(o, params.ano, params.incluirEmendas), limite, params.pagina ?? 1, "ofícios", "emendas",
          );
          const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/orcamento/oficios", {
            dataset_id: `tipo=oficios${params.ano ? `; ano=${params.ano}` : ""}`,
            reference_period: params.ano ? String(params.ano) : undefined,
            retrieved_at: fetchedAt,
          });
          return resultWithProvenance({
            tipo,
            ano: params.ano ?? null,
            ...pagina,
            ...(pagina.aviso && params.ano && { aviso: `Ofícios com emendas do orçamento de ${params.ano}. ${pagina.aviso}` }),
            oficios,
          }, prov);
        }
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_orcamento_emendas",
          {},
          CACHE_SEMI_STATIC,
          () => upstreamFetch("/orcamento/lista", {}, baseUrl),
        );
        const lotes = digArrayRoot(
          response,
          [["ListaLoteEmendas", "LotesEmendasOrcamento", "LoteEmendasOrcamento"]],
          "senado_orcamento_parlamentar:emendas",
        ).map(parseEmenda);
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/orcamento/lista", {
          dataset_id: `tipo=emendas${params.ano ? `; ano=${params.ano}` : ""}`,
          reference_period: params.ano ? String(params.ano) : undefined,
          retrieved_at: fetchedAt,
        });
        if (params.agruparPor === "autor") {
          const doAno = params.ano ? lotes.filter((l) => String(l.anoExecucao) === String(params.ano)) : lotes;
          return resultWithProvenance(
            { tipo, ano: params.ano ?? null, ...rankingDeAutores(doAno, params.topN ?? 10) },
            provenanceDasEmendas(prov, true),
          );
        }
        return resultWithProvenance(
          { tipo, ...paginarLotesDeEmendas(lotes, params.ano, params.limite ?? 50, params.pagina ?? 1) },
          provenanceDasEmendas(prov, false),
        );
      } catch (e) {
        return errorFrom(e, "Erro ao obter dados orçamentários");
      }
    },
  );
}
