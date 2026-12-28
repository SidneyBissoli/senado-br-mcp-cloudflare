/**
 * Group L — Legislação / Federal Law (2 tools)
 * senado_buscar_legislacao, senado_obter_legislacao
 * (a tabela de tipos de norma migrou para senado_tabelas_referencia em referencia.ts)
 */

import type { SenadoToolHost } from "../tool-host.js";
import { hojeEmBrasilia, paraISO, recusarDataInvalida } from "../utils/janela.js";
import { paginar } from "../utils/paginar.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { codigoPositivo, dig, toolError, errorFrom, buildParams, ensureArray } from "../utils/validation.js";
import { digArrayRoot } from "../utils/upstream-parse.js";
import { provenanceFor, resultWithProvenance } from "../utils/provenance.js";
import { CACHE_ON_DEMAND } from "../types.js";

/** Convert a "DD/MM/AAAA" date to ISO "AAAA-MM-DD"; passes through other strings. */
function brDateToISO(v: any): string | null {
  if (typeof v !== "string") return null;
  const m = v.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : v;
}

/** Parse a legislation search result (ListaDocumento.documentos.documento[], lowercase). */
export function parseLegislacaoResumo(l: any) {
  const data = brDateToISO(l.dataassinatura || l.Data || l.data);
  return {
    codigo: l.id || l.Codigo || l.codigo || null,
    tipo: l.tipo || l.TipoNorma || null,
    descricaoTipo: l.descricao || null,
    numero: l.numero || l.Numero || null,
    ano: l.anoassinatura || l.ano || (data ? data.slice(0, 4) : null),
    data,
    norma: l.normaNome || null,
    ementa: l.ementa || l.Ementa || null,
    apelido: l.apelido || null,
  };
}

/** Parse a legislation detail (DetalheDocumento.documentos.documento[0], identificacao nested). */
export function parseLegislacaoDetalhe(doc: any) {
  const id = doc.identificacao || doc;
  const data = brDateToISO(id.dataassinatura || id.Data || id.data);
  return {
    codigo: doc.id || id.id || null,
    tipo: id.tipo || null,
    descricaoTipo: id.descricao || null,
    numero: id.numero || null,
    ano: data ? data.slice(0, 4) : null,
    data,
    norma: id.normaNome || null,
    apelido: id.apelido || null,
    ementa: doc.ementa || null,
    indexacao: ensureArray(doc.indexacao?.frase).join(" ").replace(/\s+/g, " ").trim() || null,
    url: id.urlDocumento || null,
  };
}

export function registerLegislacaoTools(server: SenadoToolHost, baseUrl: string) {
  // L1. senado_buscar_legislacao
  server.tool(
    "senado_buscar_legislacao",
    "Busca normas jurídicas federais **já promulgadas** (leis, decretos, leis complementares, emendas constitucionais etc.) combinando os filtros `tipo`, `numero`, `ano` e `data` em modo AND; informe ao menos um: uma chamada sem nenhum filtro retorna erro determinístico, não uma lista vazia. Somente leitura, sem efeitos colaterais; consulta ao vivo à base oficial de dados abertos, cujos resultados podem variar entre chamadas. Retorna `{ total, count, pagina, aviso?, normas }`: `total` é o nº de normas que casam (0, sem erro, quando nenhuma casa), `count` o da página (`limite` padrão 50, `pagina` — um ano de leis passa de 200) e cada item traz `codigo`, `tipo`, `descricaoTipo`, `numero`, `ano`, `data` (ISO AAAA-MM-DD), `norma`, `ementa` e `apelido`, com `null` nos campos ausentes. Confirme número e ano. Passe o `codigo` ou copie `argumentosDetalhe` (resultado único com código válido) a `senado_obter_legislacao` para obter a indexação temática e a URL do texto integral. Para **proposições ainda em tramitação** (PEC, PL, PLP, MPV) use `senado_buscar_materias`; esta ferramenta cobre apenas normas já promulgadas.",
    {
      tipo: z.string().optional().describe("Sigla oficial da espécie normativa: LEI, DEC (decreto), LCP (lei complementar), EMC (emenda constitucional), entre outras; catálogo completo em senado_tabelas_referencia (tabela=tipos-norma). Omitir alarga a busca a todas as espécies."),
      limite: z.number().int().min(1).max(120).optional().default(50).describe("Máximo de normas por página (padrão 50, máx. 120)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
      numero: z.number().int().positive().optional().describe("Número sequencial da norma (inteiro > 0), ex.: 14133 para a Lei n. 14.133/2021. Combina com `tipo` e `ano` em modo AND."),
      ano: z.number().int().min(1900).max(2100).optional().describe("Ano de assinatura/promulgação da norma, entre 1900 e 2100; ex.: 2021."),
      data: z.string().regex(/^\d{8}$/, "Use o formato compacto AAAAMMDD: 8 dígitos, sem separadores (ex.: 20210401).").optional().describe("Data exata de assinatura no formato compacto AAAAMMDD (8 dígitos, sem separadores), ex.: 20210401. Atenção: difere do campo `data` retornado, que vem em ISO AAAA-MM-DD."),
    },
    async (params) => {
      try {
        const qp = buildParams({
          tipo: params.tipo,
          numero: params.numero,
          ano: params.ano,
          data: params.data,
        });
        if (Object.keys(qp).length === 0) {
          return toolError("É obrigatório informar pelo menos um parâmetro de busca.", "contrato");
        }
        const invalida = recusarDataInvalida(params.data);
        if (invalida) return invalida;
        const padrao = !qp.ano && !qp.numero && !qp.data;
        if (padrao) qp.ano = hojeEmBrasilia().slice(0, 4);
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_buscar_legislacao", { baseUrl, ...qp }, CACHE_ON_DEMAND,
          () => upstreamFetch("/legislacao/lista", qp, baseUrl),
        );
        const normas = digArrayRoot(
          response,
          [["ListaDocumento", "documentos", "documento"]],
          "senado_buscar_legislacao",
        ).map(parseLegislacaoResumo);
        const filtros = new URLSearchParams(qp);
        filtros.sort();
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, `/legislacao/lista.json?${filtros}`, {
          reference_period: params.data ? paraISO(params.data) : qp.ano,
          retrieved_at: fetchedAt,
        });
        const { itens, ...pagina } = paginar(normas, params.limite ?? 50, params.pagina ?? 1, "normas", "ou refine por `numero`/`data`");
        if (padrao) {
          pagina.aviso = [`Sem número, ano ou data, o total cobre somente o ano corrente (${qp.ano}).`, pagina.aviso].filter(Boolean).join(" ");
        }
        const codigo = normas.length === 1 ? codigoPositivo(itens[0]?.codigo) : null;
        return resultWithProvenance({
          ...pagina, normas: itens, ...(codigo && { argumentosDetalhe: { codigo } }),
        }, prov);
      } catch (e) {
        return errorFrom(e, "Erro na busca de legislação");
      }
    },
  );

  // L2. senado_obter_legislacao
  server.tool(
    "senado_obter_legislacao",
    "Obtém o detalhe de uma norma federal já promulgada pelo seu `codigo` interno. Somente leitura, sem efeitos colaterais; consulta ao vivo à base oficial de dados abertos. Retorna um objeto com `codigo`, `tipo`, `descricaoTipo`, `numero`, `ano`, `data` (ISO AAAA-MM-DD), `norma`, `apelido`, `ementa`, `indexacao` (termos temáticos) e `url` do texto integral — campos ausentes na norma vêm `null`, e `codigo` inexistente retorna erro \"Norma não encontrada\", não um objeto vazio. Obtenha o `codigo` antes via `senado_buscar_legislacao` (é o identificador interno da norma, não o número da lei). Para localizar normas por tipo/número/ano use `senado_buscar_legislacao`; esta serve só para o detalhe de uma norma já identificada.",
    {
      codigo: z.union([z.number().int().positive(), z.string().regex(/^[1-9][0-9]{0,15}$/)])
        .describe("Passe o codigo de senado_buscar_legislacao como inteiro positivo ou o mesmo texto decimal, sem sinal nem zeros iniciais (até 9007199254740991). Use o código interno da norma, não o número da lei."),
    },
    async (params) => {
      try {
        const codigo = codigoPositivo(params.codigo);
        if (codigo === null) return toolError("Informe o campo codigo da norma como inteiro de 1 a 9007199254740991.", "contrato");
        const path = `/legislacao/${codigo}`;
        const { value: norma, fetchedAt } = await cachedFetchWithMeta(
          "senado_obter_legislacao",
          { baseUrl, codigo },
          CACHE_ON_DEMAND,
          async () => {
            const docs = digArrayRoot(
              await upstreamFetch(path, {}, baseUrl),
              [["DetalheDocumento", "documentos", "documento"]],
              "senado_obter_legislacao",
            );
            if (!docs.length) return null;
            const doc = docs[0];
            const ids = [dig(doc, "id"), dig(doc, "identificacao", "id")].filter(id => id != null);
            if (docs.length !== 1 || !ids.length || ids.some(id => codigoPositivo(id) !== codigo)) {
              throw new Error("A fonte não confirmou uma única norma com o código solicitado.");
            }
            return parseLegislacaoDetalhe(doc);
          },
        );
        if (!norma) return toolError("Norma não encontrada.", "nao_encontrado");
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path + ".json", {
          dataset_id: `norma=${codigo}`, retrieved_at: fetchedAt,
        });
        return resultWithProvenance(norma, prov);
      } catch (e) {
        return errorFrom(e, "Norma não encontrada");
      }
    },
  );
}
