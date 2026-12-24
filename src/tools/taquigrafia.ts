/**
 * Group N — Taquigrafia / Stenographic records (2 tools)
 * senado_notas_taquigraficas, senado_videos_taquigrafia
 *
 * Covers /taquigrafia/notas/{sessao|reuniao}/{id} and
 * /taquigrafia/videos/{sessao|reuniao}/{id}.
 * Full transcripts are large (hundreds of KB), so the notes tool defaults to a
 * summary mode and exposes the full text in paginated blocks ("quartos").
 */

import { paginar } from "../utils/paginar.js";
import type { SenadoToolHost } from "../tool-host.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { errorFrom, ensureArray, safeInt, toolError } from "../utils/validation.js";
import { provenanceFor, resultWithProvenance } from "../utils/provenance.js";
import { CACHE_ON_DEMAND } from "../types.js";

const TRECHO_LEN = 200;
const MAX_QUARTOS_TEXTO = 20;

/**
 * Aviso quando o acervo não tem notas para o código (o upstream responde 404,
 * tratado como vazio). Smoke de 15/07/2026 em dez/2024 + jul/2026: a cobertura
 * das sessões plenárias do SF é boa e rápida (deliberativas, não deliberativas
 * e especiais transcritas em poucos dias); os buracos são estruturais — sessões
 * CONJUNTAS do Congresso Nacional, sessões canceladas/não realizadas e algumas
 * solenes 404am nas notas, embora a mídia possa existir (a conjunta 444468 tem
 * vídeos mas não tem notas).
 */
export const NOTAS_TAQUIGRAFICAS_AVISO_VAZIO =
  "Sem notas taquigráficas para este código no acervo. A cobertura são as sessões plenárias " +
  "do Senado (transcrição disponível poucos dias após a sessão); sessões CONJUNTAS do " +
  "Congresso Nacional, canceladas/não realizadas e algumas solenes não têm notas. A mídia " +
  "pode existir mesmo assim — tente senado_videos_taquigrafia. Confira também o `tipo`: " +
  "código de reunião de comissão exige tipo=reuniao (e código de sessão, tipo=sessao).";

/** Aviso equivalente para o acervo de mídia (também 404 tratado como vazio). */
export const VIDEOS_TAQUIGRAFIA_AVISO_VAZIO =
  "Sem mídia para este código no acervo (sessões canceladas/não realizadas não têm vídeos). " +
  "Confira também o `tipo`: código de reunião de comissão exige tipo=reuniao " +
  "(e código de sessão, tipo=sessao).";

/** Summarize a transcript block (quarto) without the full text. */
export function parseQuartoResumo(q: any) {
  return resumirQuarto(q, "");
}

function resumirQuarto(q: any, alvo: string) {
  const texto = typeof q.texto === "string" ? q.texto : "";
  const posicao = alvo ? texto.toLowerCase().indexOf(alvo) : 0;
  const margem = Math.max(0, Math.floor((TRECHO_LEN - alvo.length) / 2));
  const inicio = Math.max(0, Math.min(posicao - margem, texto.length - TRECHO_LEN));
  const fim = inicio + TRECHO_LEN;
  return {
    sequencia: safeInt(q.sequencia),
    dataInicio: q.dataInicio || null,
    dataFim: q.dataFim || null,
    trecho: (inicio ? "…" : "") + texto.slice(inicio, fim) + (fim < texto.length ? "…" : ""),
    caracteres: texto.length,
    linkAudio: q.linkAudio || null,
  };
}

/** Full transcript block. */
export function parseQuartoTexto(q: any) {
  return {
    sequencia: safeInt(q.sequencia),
    dataInicio: q.dataInicio || null,
    dataFim: q.dataFim || null,
    texto: typeof q.texto === "string" ? q.texto : "",
  };
}

/** Parse a video/audio descriptive unit. */
export function parseVideoUnidade(v: any) {
  return {
    codigo: v.codigo ?? null,
    data: v.dataUnidade || null,
    descricao: v.descricao || null,
    orador: v.descricaoOrador || null,
    duracaoSegundos: safeInt(v.duracaoVideo || v.duracaoAudio) || null,
    urlVideo: v.enderecoVideo || null,
    urlAudio: v.enderecoAudio || null,
    urlThumbnail: v.enderecoThumbnail || null,
  };
}

export function registerTaquigrafiaTools(server: SenadoToolHost, baseUrl: string) {
  // N1. senado_notas_taquigraficas
  server.tool(
    "senado_notas_taquigraficas",
    "Transcrição oficial (notas taquigráficas) de uma sessão plenária ou reunião de comissão, em blocos sequenciais. Retorna `{ id, tipo, sessao, data, totalBlocos, proximaSequencia?, aviso?, blocos }`; `id` inexistente ou sem transcrição no acervo retorna `totalBlocos` 0 com `aviso` explicando. Cobertura: sessões plenárias do SF (deliberativas, não deliberativas, especiais) são transcritas em poucos dias; sessões CONJUNTAS do Congresso, canceladas/não realizadas e algumas solenes NÃO têm notas (a mídia pode existir em `senado_videos_taquigrafia`). `modo` governa o payload: `resumo` (padrão) traz por bloco `sequencia`, `dataInicio/Fim`, `trecho` (200 chars), `caracteres` e `linkAudio`, limitado a `limite` (padrão 20; pagine com `sequenciaInicio`, `aviso` sinaliza corte); `texto` traz o conteúdo integral de até 20 blocos por chamada (janela `sequenciaInicio`→`sequenciaFim`) e inclui `intervalo`. `sequenciaFim` só atua em `modo=texto`. Obtenha o `id` via `senado_agenda_plenario`/`senado_resultado_plenario` (sessão) ou `senado_reuniao_comissao` (reunião); `orador` busca menções no texto e não comprova autoria. O total conta blocos após o filtro, em toda a transcrição. Em ambos os modos, retome pela proximaSequencia indicada em aviso, inclusive se a janela vier vazia. Para a mídia (vídeo/áudio) use `senado_videos_taquigrafia`, não esta.",
    {
      id: z.number().int().positive().describe("Código da sessão plenária ou da reunião de comissão"),
      tipo: z.enum(["sessao", "reuniao"]).optional().default("sessao").describe("sessao = plenário (padrão); reuniao = comissão"),
      modo: z.enum(["resumo", "texto"]).optional().default("resumo").describe("resumo = início do bloco ou trecho da menção; texto = transcrição integral dos blocos selecionados"),
      sequenciaInicio: z.number().int().min(1).optional().describe("Primeiro bloco a retornar (base 1); pagina o modo resumo e abre a janela do modo texto (padrão: 1)"),
      sequenciaFim: z.number().int().min(1).optional().describe("Último bloco no modo texto (ignorado no modo resumo); a janela é capada em 20 blocos por chamada"),
      limite: z.number().int().min(1).max(100).optional().default(20).describe("modo=resumo: máximo de blocos por chamada (padrão 20); o excedente é sinalizado em aviso"),
      orador: z.string().optional().describe("Retorna só blocos cujo texto menciona este nome (busca parcial no conteúdo)"),
    },
    async (params) => {
      try {
        const tipo = params.tipo ?? "sessao";
        const inicio = params.sequenciaInicio ?? 1;
        const texto = params.modo === "texto";
        if (texto && params.sequenciaFim != null && params.sequenciaFim < inicio) {
          return toolError("No modo texto, informe sequenciaFim maior ou igual a sequenciaInicio.", "contrato");
        }
        const path = `/taquigrafia/notas/${tipo}/${params.id}`;
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_notas_taquigraficas",
          { tipo, id: params.id },
          CACHE_ON_DEMAND,
          // The acervo answers 404 for codes without transcript (CN joint sessions,
          // cancelled/not-held sessions, some solemn ones) — serve the promised
          // empty result instead of an upstream error.
          //
          // `empty` DE PROPÓSITO, ao contrário da classe administrativa que a
          // varredura de 24/09/2026 converteu para `absent`: aqui o zero não é
          // calado. Ele vem com `NOTAS_TAQUIGRAFICAS_AVISO_VAZIO`, que nomeia os
          // buracos estruturais da cobertura e manda conferir o `tipo` — e a
          // descrição da tool promete esse formato. O ganho da borda nova chega
          // mesmo assim: rota montada errada agora falha alto em vez de virar
          // "sem notas".
          () => upstreamFetch(path, {}, baseUrl, { on404: "empty" }),
        );
        const nt = (response as any)?.notasTaquigraficas ?? response;
        const quartosTodos = ensureArray(nt?.quartos);
        const alvo = params.orador?.trim().toLowerCase() ?? "";
        const quartos = quartosTodos
          .filter((q: any) => !alvo || (typeof q.texto === "string" && q.texto.toLowerCase().includes(alvo)))
          .sort((a: any, b: any) => safeInt(a.sequencia) - safeInt(b.sequencia));
        const fim = Math.min(params.sequenciaFim ?? Infinity, inicio + MAX_QUARTOS_TEXTO - 1);
        const restantes = quartos.filter((q: any) => safeInt(q.sequencia) >= inicio);
        const selecionados = texto
          ? restantes.filter((q: any) => safeInt(q.sequencia) <= fim)
          : restantes.slice(0, params.limite ?? 20);
        // A numeração pode começar depois de 1 e a busca pode deixar lacunas.
        const proxima = restantes[selecionados.length];
        const avisos: string[] = [];
        if (!quartosTodos.length) avisos.push(NOTAS_TAQUIGRAFICAS_AVISO_VAZIO);
        else if (!quartos.length) avisos.push("Nenhum bloco contém o trecho solicitado.");
        else if (!restantes.length) avisos.push("Todos os blocos encontrados são anteriores ao início solicitado.");
        if (alvo) avisos.push("O filtro orador encontra menções no texto. A menção não comprova autoria da fala.");
        if (proxima) {
          avisos.push(`Esta janela contém ${selecionados.length} de ${quartos.length} blocos. Continue com sequenciaInicio=${safeInt(proxima.sequencia)}` +
            (texto && params.sequenciaFim != null ? " e retire ou ajuste sequenciaFim." : "."));
        }
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          dataset_id: `${tipo}=${params.id}`,
          reference_period: nt?.data || undefined,
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          id: params.id,
          tipo,
          sessao: nt?.dadosSessao || null,
          data: nt?.data || null,
          totalBlocos: quartos.length,
          ...(texto ? { intervalo: { sequenciaInicio: inicio, sequenciaFim: fim } } : {}),
          ...(proxima ? { proximaSequencia: safeInt(proxima.sequencia) } : {}),
          ...(avisos.length ? { aviso: avisos.join(" ") } : {}),
          blocos: selecionados.map((q: any) => texto ? parseQuartoTexto(q) : resumirQuarto(q, alvo)),
        }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao obter notas taquigráficas");
      }
    },
  );

  // N2. senado_videos_taquigrafia
  server.tool(
    "senado_videos_taquigrafia",
    "Lista os vídeos e áudios (unidades descritivas) de uma sessão plenária ou reunião de comissão. Retorna `{ id, tipo, total, count, pagina, aviso?, videos }` (sessão sem mídia no acervo → `count`/`total` 0 com `aviso`; pagina por `limite` (padrão 50, máx. 110) e `pagina`, com `aviso` quando há mais). A cobertura de mídia é mais ampla que a das notas: sessões conjuntas do Congresso costumam ter vídeos mesmo sem transcrição, cada item com `codigo`, `data`, `descricao`, `orador`, `duracaoSegundos` e os links `urlVideo`, `urlAudio`, `urlThumbnail`. Obtenha o `id` via `senado_agenda_plenario`/`senado_resultado_plenario` (sessão) ou `senado_reuniao_comissao` (reunião). Para a transcrição textual correspondente use `senado_notas_taquigraficas`, não esta.",
    {
      id: z.number().int().positive().describe("Código da sessão plenária ou da reunião de comissão, conforme `tipo`"),
      tipo: z.enum(["sessao", "reuniao"]).optional().default("sessao").describe("sessao = plenário (padrão); reuniao = comissão"),
      orador: z.string().optional().describe("Retorna só unidades cujo orador contém este nome (busca parcial)"),
      limite: z.number().int().min(1).max(110).optional().default(50).describe("Máximo de unidades por página (padrão 50, máx. 110); o excedente é sinalizado em aviso"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const tipo = params.tipo ?? "sessao";
        const path = `/taquigrafia/videos/${tipo}/${params.id}`;
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_videos_taquigrafia",
          { tipo, id: params.id },
          CACHE_ON_DEMAND,
          // Same 404-as-empty posture as the notes acervo (missing media -> 404),
          // e pelo mesmo motivo: o zero aqui fala, via VIDEOS_TAQUIGRAFIA_AVISO_VAZIO.
          () => upstreamFetch(path, {}, baseUrl, { on404: "empty" }),
        );
        const videosTodos = ensureArray(response).map(parseVideoUnidade);
        let videos = videosTodos;
        if (params.orador) {
          const alvo = params.orador.toLowerCase();
          videos = videos.filter((v) => v.orador?.toLowerCase().includes(alvo));
        }
        const { itens: selecionados, aviso: avisoPagina, ...pagina } = paginar(videos, params.limite ?? 50, params.pagina ?? 1, "unidades");
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          dataset_id: `${tipo}=${params.id}`, retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          id: params.id,
          tipo,
          ...pagina,
          ...(videosTodos.length === 0
            ? { aviso: VIDEOS_TAQUIGRAFIA_AVISO_VAZIO }
            : avisoPagina ? { aviso: avisoPagina } : {}),
          videos: selecionados,
        }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao obter vídeos da sessão");
      }
    },
  );
}
