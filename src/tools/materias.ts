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

import { lerAutoriaResumo, textoDaAutoria } from "../utils/autoria-resumo.js";
import { autoriaDetalhe } from "../utils/autoria-detalhe.js";
import { AJUDA_PAGINA_PROCESSO, paginaProcesso } from "./pagina-processo.js";
import { ordenarBusca, recorteApresentacao, filtrosDeliberacao, parametrosDeliberacao, periodoDeliberacao, avisoDeCobertura, avisoDeProcessosNaoLidos, ehFamiliaRequerimentos, lerFonteProcesso, lerProcessos, planoDeLeitura } from "../utils/processo-fatiado.js";
import type { SenadoToolHost } from "../tool-host.js";
import { lerDetalheProcesso } from "../utils/processo-detalhe.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { toolError, errorFrom, buildParams, ensureArray, codigoPositivo, safeInt } from "../utils/validation.js";
import { derivado, NOTA_DERIVACAO_POR_PARTIDO, provenanceFor, resultWithProvenance, type FieldSource } from "../utils/provenance.js";
import { CACHE_ON_DEMAND } from "../types.js";
import { avisoDeCorte, carimboDaJanela, dataBR, fatiar, hojeEmBrasilia, lerFatias, maisAntigo, recusarDataInvalida, recusarJanelaInvertida } from "../utils/janela.js";

/** Convert YYYYMMDD → YYYY-MM-DD when needed (v3 endpoints require ISO dates). */
export function ensureISODate(d: string | undefined): string | undefined {
  if (!d) return undefined;
  return /^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d;
}

function datePart(d: string | null | undefined): string {
  return d ? String(d).split("T")[0] : "";
}

/** A busca pode trazer só o rótulo. O detalhe também pode publicar "S/NRO" no próprio
 * campo numero. Respeitar os campos explícitos sem converter um valor inválido em zero. */
function identificacaoDaMateria(p: { identificacao?: unknown; sigla?: unknown; numero?: unknown; ano?: unknown }) {
  const identificacao = typeof p.identificacao === "string" ? p.identificacao.trim() || null : null;
  const m = identificacao?.match(/^(\S+)\s+(\d+|S\/NRO)\/(\d{4})(?=\s|$)/);
  const numero = p.numero ?? m?.[2];
  const ano = codigoPositivo(p.ano ?? m?.[3]);
  return {
    sigla: (typeof p.sigla === "string" && p.sigla.trim()) || m?.[1] || "",
    numero: codigoPositivo(typeof numero === "string" ? numero.replace(/^0+/, "") : numero),
    ano: ano && ano >= 1000 && ano <= 9999 ? ano : null,
    identificacao,
  };
}

/** Parse a /processo search result item (flat camelCase). */
export function parseProcessoResumo(p: any) {
  return {
    ...identificacaoDaMateria(p),
    dataApresentacao: p.dataApresentacao || null,
    ementa: p.ementa || null,
    autor: typeof p.autoria === "string" ? p.autoria.trim() || null : null,
    situacao: p.situacaoAtual || null,
    tramitando: p.tramitando === "Sim" || p.tramitando === "S" ? true
      : p.tramitando === "Não" || p.tramitando === "N" ? false : null,
    situacaoAutoria: textoDaAutoria(p.autoria).situacaoAutoria,
    dataDeliberacao: p.dataDeliberacao || null,
    siglaTipoDeliberacao: p.siglaTipoDeliberacao || null,
    url: p.urlDocumento || null,
    codigo: p.codigoMateria ?? null,
    idProcesso: p.id ?? null,
  };
}

/**
 * Rótulos que a fonte usa para o MESMO partido (medido em 01/12/2026, processos de 2025: "PODEMOS" em
 * 368 autorias, "PODE" — a sigla do Podemos no TSE — em 2). Juntados sob o rótulo mais usado.
 */
export const PARTIDOS_EQUIVALENTES: Readonly<Record<string, string>> = { PODE: "PODEMOS" };
export const SEM_PARTIDO = "Sem partido";

/**
 * Partidos explícitos na ordem publicada, sem repetição. A UF pode estar vazia. O partido vem do parêntese "(PARTIDO/UF)" que a fonte põe depois
 * de cada parlamentar — "Senador X (PL/RJ)", "Líder do PL X (PL/RJ)", "Deputado Federal X (PT/MG)";
 * "(S/Partido/PB)" é sem partido. Comissões, Câmara, Presidência e afins não têm parêntese (e
 * têm vírgula no nome: não se divide a autoria por vírgula). "e outros" = lista cortada pela fonte.
 */
export function partidosDaAutoria(autoria: string | null | undefined): { partidos: string[]; incompleta: boolean } {
  const { texto, situacaoAutoria } = textoDaAutoria(autoria);
  return { partidos: extrairPartidos(texto), incompleta: situacaoAutoria === "parcial" };
}

function extrairPartidos(texto: string) {
  const partidos: string[] = [];
  for (const m of texto.matchAll(/\(([^()]+)\/(?:[A-Za-z]{2})?\)/g)) {
    const bruto = m[1].trim();
    if (!/^(?:[\p{L}][\p{L}\d.-]*|s\/\s*partido)$/iu.test(bruto)) continue;
    const p = /^s\/\s*partido$/i.test(bruto) ? SEM_PARTIDO : (PARTIDOS_EQUIVALENTES[bruto] ?? bruto);
    if (!partidos.includes(p)) partidos.push(p);
  }
  return partidos;
}

/** O que a contagem por partido guarda de cada matéria (o cache do mês fica sem ementa nem URL). */
export interface MateriaPorPartido {
  id: number | string | null;
  sigla: string;
  partidos: string[];
  /** Autoria sem parlamentar com partido (comissão, Câmara, Presidência…), para `outrosAutores`. */
  outroAutor: string | null;
  incompleta: boolean;
  indisponivel?: boolean;
  primeiroSemSigla?: boolean;
}

export function enxugarParaPartidos(p: ReturnType<typeof parseProcessoResumo>): MateriaPorPartido {
  const { texto, autores, situacaoAutoria } = lerAutoriaResumo(p.autor);
  const partidos = extrairPartidos(texto);
  return {
    id: p.idProcesso ?? p.codigo ?? p.identificacao,
    sigla: p.sigla,
    partidos,
    outroAutor: partidos.length === 0 && situacaoAutoria !== "indisponivel" ? p.autor : null,
    incompleta: situacaoAutoria === "parcial",
    ...(situacaoAutoria === "indisponivel" && { indisponivel: true }),
    ...(partidos.length && !extrairPartidos(autores[0]).length ? { primeiroSemSigla: true } : {}),
  };
}

/**
 * Contagem do ano por partido. Uma matéria conta UMA vez para cada partido que tem ao menos um
 * autor nela (coautoria de dois partidos conta para os dois — a soma das linhas passa do total de
 * matérias); `comoPrimeiroAutor` conta só o partido do primeiro autor listado quando explícito.
 * Matérias repetidas (mesmo `id`) contam uma vez.
 */
export function agregarPorPartido(itens: MateriaPorPartido[], topOutros = 10) {
  const vistos = new Set<string>();
  const porPartido = new Map<string, { materias: number; comoPrimeiroAutor: number; porSigla: Record<string, number> }>();
  const outros = new Map<string, number>();
  let total = 0, comAutorDePartido = 0, emCoautoriaDePartidos = 0, autoriaIncompleta = 0, autoriaIndisponivel = 0;
  for (const m of itens) {
    if (m.id != null) {
      const k = String(m.id);
      if (vistos.has(k)) continue;
      vistos.add(k);
    }
    total++;
    if (m.indisponivel) autoriaIndisponivel++;
    if (m.incompleta) autoriaIncompleta++;
    if (m.partidos.length === 0) {
      const o = m.outroAutor ?? "(autoria não informada)";
      outros.set(o, (outros.get(o) ?? 0) + 1);
      continue;
    }
    comAutorDePartido++;
    if (m.partidos.length > 1) emCoautoriaDePartidos++;
    m.partidos.forEach((p, i) => {
      const g = porPartido.get(p) ?? { materias: 0, comoPrimeiroAutor: 0, porSigla: {} };
      g.materias++;
      if (i === 0 && !m.primeiroSemSigla) g.comoPrimeiroAutor++;
      const s = m.sigla || "?";
      g.porSigla[s] = (g.porSigla[s] ?? 0) + 1;
      porPartido.set(p, g);
    });
  }
  const partidos = [...porPartido.entries()]
    .map(([partido, g]) => ({
      partido,
      materias: g.materias,
      comoPrimeiroAutor: g.comoPrimeiroAutor,
      porSigla: Object.fromEntries(Object.entries(g.porSigla).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))),
    }))
    .sort((a, b) => b.materias - a.materias || a.partido.localeCompare(b.partido));
  const outrosAutores = [...outros.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, topOutros)
    .map(([autor, materias]) => ({ autor, materias }));
  return {
    totalMaterias: total,
    comAutorDePartido,
    semAutorDePartido: total - comAutorDePartido,
    emCoautoriaDePartidos,
    autoriaIncompleta,
    autoriaIndisponivel,
    partidos,
    outrosAutores,
  };
}

/** Parse a /processo/{id} detail response (does not include ementa — that comes from search). */
export function parseProcessoDetalhe(det: any) {
  const autuacoes = ensureArray(det.autuacoes);
  const vinculos = autoriaDetalhe(det);
  const texto = vinculos.autoriaDocumento?.[0];
  const iniciativa = vinculos.autoriaIniciativa?.[0];
  const autorPrincipal = texto?.autor ? texto : iniciativa;
  const deliberacao = det.deliberacao && Object.keys(det.deliberacao).length > 0 ? {
    data: det.deliberacao.data || null,
    tipo: det.deliberacao.tipoDeliberacao || det.deliberacao.siglaTipo || null,
    destino: det.deliberacao.destino || null,
  } : null;
  const normaGerada = det.normaGerada && Object.keys(det.normaGerada).length > 0 ? det.normaGerada : null;
  return {
    codigo: det.codigoMateria ?? null,
    idProcesso: det.id ?? null,
    ...identificacaoDaMateria(det),
    apelido: det.apelido || null,
    autor: autorPrincipal?.autor || null,
    tipoAutor: autorPrincipal?.descricaoTipo || null,
    origemAutor: texto?.autor ? "documento.autoria" : iniciativa?.autor ? "autoriaIniciativa" : null,
    ...vinculos,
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
  // Se a fonte trocar dois eventos empatados entre leituras, o corte continua
  // reproduzível. Não elimine duplicatas nem infira precedência dos desempates.
  informes.sort((a, b) => String(a.data).localeCompare(String(b.data))
    || String(a.local ?? "").localeCompare(String(b.local ?? ""))
    || String(a.descricao ?? "").localeCompare(String(b.descricao ?? "")));
  return informes;
}

/** O trecho sempre indica posições. Só descreva a sequência como temporal se
 * houver datas comparáveis em toda a lista, inclusive nas bordas das páginas. */
function ordemDosInformes(informes: { data: unknown }[]) {
  let anterior = -Infinity;
  const temporal = informes.length > 0 && informes.every(({ data }) => {
    if (typeof data !== "string" || !/^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}:\d{2})?$/.test(data)) return false;
    const instante = Date.parse(data.replace(" ", "T") + (data.length === 10 ? "T00:00:00Z" : "Z"));
    if (!Number.isFinite(instante) || instante < anterior ||
        new Date(instante).toISOString().slice(0, 10) !== data.slice(0, 10)) return false;
    anterior = instante;
    return true;
  });
  const sequencia = temporal
    ? "A página 1 traz o bloco mais recente. Dentro de cada bloco, as datas crescem. Empates não indicam precedência."
    : "A página 1 começa pelo último bloco da lista. Sem datas comparáveis em todos os informes, a cronologia é incerta.";
  return sequencia + " Cada página seguinte recua. Reúna os blocos por trecho.inicio crescente.";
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
  const { value: response, fetchedAt, fromCache } = await lerFonteProcesso(
    baseUrl, "/processo", { codigoMateria: String(codigoMateria) },
  );
  const itens = ensureArray(response) as any[];
  const candidatos = itens.filter(p => String(p?.codigoMateria) === String(codigoMateria)
    || (itens.length === 1 && p?.codigoMateria == null));
  if (itens.length && candidatos.length !== 1) {
    throw new Error("Vínculo indisponível. A fonte não confirmou um processo único para a matéria solicitada.");
  }
  const [item] = candidatos;
  if (!item?.id) {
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
  const temaAnimal = /\b(animais|animal|fauna)\b/i.test(palavraChave);
  const termos = [...new Set(palavraChave.match(/\p{L}{4,}/gu) ?? [])].slice(0, 3);
  const alternativas = temaAnimal
    ? 'Pesquise "animais", "animal" e "fauna" separadamente.'
    : termos.length > 1
      ? `Pesquise os termos separadamente, por exemplo "${termos.join('", "')}".`
      : 'Tente menos palavras, o singular ou um sinônimo do vocabulário do Senado, como "medicamento" para "remédio".';
  return (
    `Nenhum resultado para "${palavraChave}" com estes filtros. A busca exige que todas as palavras do termo constem nas palavras-chave indexadas pelo Senado. ` +
    alternativas + " Para decisões, mantenha dataInicioDeliberacao e dataFimDeliberacao. " +
    "Elimine repetições pelo código da matéria antes de contar. Para refinar, combine ano e sigla."
  );
}

/**
 * F02 da varredura de lacunas (01/12/2026): "quantas matérias cada partido apresentou num ano" não
 * tinha agregação. O ano inteiro do `/processo` vem numa ida só, mas pesa 4,4 a 4,7 MB (2019, 2023,
 * 2025) — rente à guarda de 5 MB — e leva até 9 s, rente aos 10 s por tentativa. Por isso o ano é
 * lido mês a mês (0,6 MB e 1,6 s no mês mais cheio medido, mar/2023), 4 por vez, e cada mês fica
 * no cache só com sigla e partidos de cada matéria.
 */
async function materiasPorPartido(
  params: { ano: number; sigla?: string; palavraChave?: string; autorNome?: string; tramitando?: boolean },
  baseUrl: string,
) {
  const hoje = hojeEmBrasilia();
  const inicio = `${params.ano}-01-01`;
  const fimDoAno = `${params.ano}-12-31`;
  if (inicio > hoje) {
    return toolError(`O ano ${params.ano} ainda não começou: informe um ano já iniciado.`, "contrato");
  }
  const fim = fimDoAno < hoje ? fimDoAno : hoje;
  const filtros = buildParams({
    sigla: params.sigla?.toUpperCase(),
    termo: params.palavraChave,
    autor: params.autorNome,
    tramitando: params.tramitando !== undefined ? (params.tramitando ? "S" : "N") : undefined,
  });
  const { lidas, falhas } = await lerFatias(fatiar(inicio, fim, "mes"), async (f) => {
    const qp = { ...filtros, dataInicioApresentacao: f.inicio, dataFimApresentacao: f.fim };
    const { value, fetchedAt } = await cachedFetchWithMeta(
      "senado_materias_por_partido_mes_v4", { baseUrl, ...qp }, CACHE_ON_DEMAND,
      async () => ensureArray(await upstreamFetch("/processo", qp, baseUrl))
        .map(parseProcessoResumo)
        // A fonte pode devolver fora da janela pedida (ver o filtro local da busca comum).
        .filter((m) => { const d = datePart(m.dataApresentacao); return d >= f.inicio && d <= f.fim; })
        .map(enxugarParaPartidos),
    );
    return { itens: value as MateriaPorPartido[], fetchedAt: fetchedAt as string };
  });
  if (lidas.length === 0) throw falhas[0].erro;
  const resumo = agregarPorPartido(lidas.flatMap((l) => l.valor.itens));
  const avisos = [
    falhas.length
      ? `ATENÇÃO: a fonte falhou em ${falhas.length} de ${lidas.length + falhas.length} meses (${falhas.map((x) => x.fatia.inicio.slice(0, 7)).join(", ")}); as contagens estão INCOMPLETAS — repita a chamada.`
      : "",
    fim < fimDoAno ? `Ano em curso: contadas as matérias apresentadas até ${dataBR(fim)}.` : "",
    resumo.autoriaIndisponivel
      ? `Autoria indisponível em ${resumo.autoriaIndisponivel} matéria(s). Sem partido identificado não implica ausência de filiação.`
      : "",
    resumo.autoriaIncompleta
      ? `Em ${resumo.autoriaIncompleta} matéria(s) a fonte corta a lista de autores ("e outros"): só os partidos dos autores listados contam.`
      : "",
  ].filter(Boolean).join(" ");
  const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/processo", {
    dataset_id: `processos apresentados em ${params.ano}, lidos mês a mês${Object.keys(filtros).length ? `; ${Object.entries(filtros).map(([k, v]) => `${k}=${v}`).join(", ")}` : ""}`,
    reference_period: carimboDaJanela(inicio, fim),
    retrieved_at: maisAntigo(lidas.map((l) => l.valor.fetchedAt)),
  });
  return resultWithProvenance({
    ano: params.ano,
    modo: "porPartido",
    ...(Object.keys(filtros).length ? { filtros } : {}),
    ...resumo,
    ...(falhas.length ? { periodosNaoLidos: falhas.map((x) => `${x.fatia.inicio}/${x.fatia.fim}`) } : {}),
    ...(avisos ? { aviso: avisos } : {}),
  }, derivado(prov, NOTA_DERIVACAO_POR_PARTIDO));
}

export function registerMateriasTools(server: SenadoToolHost, baseUrl: string) {
  // B1. senado_buscar_materias
  server.tool(
    "senado_buscar_materias",
    "Filtre a busca antes de abrir detalhes. Busca matérias legislativas por tipo (PEC, PL, PLP, MPV), número, ano, palavras-chave, autor, período de apresentação, data e tipo de deliberação ou situação de tramitação; informe ao menos um critério. Para pedidos como 'matérias recentes sobre X', use `palavraChave` e `dataInicioApresentacao`/`dataFimApresentacao`, `ordenarPor: 'dataApresentacao'`, `ordem: 'desc'` e `limite` baixo (ex: 10); não é necessário chamar detalhes para listar resultados. Retorna `{ count, total, pagina, aviso?, materias[] }`, cada item com `codigo` (codigoMateria), `idProcesso`, `sigla`, `numero`, `ano`, `ementa`, `autor`, `situacaoAutoria`, `situacao`, `dataApresentacao`, `dataDeliberacao`, `siglaTipoDeliberacao`, `url` e `tramitando`. Use `codigo` como codigoMateria ou copie argumentosDetalhe (resultado único com código válido) em `senado_obter_materia` apenas quando o usuário pedir detalhe/tramitação/textos. `limite` padrão 50 (máx. 80) e `pagina` para os demais. " + AJUDA_PAGINA_PROCESSO + " Se houver partesNaoLidas, reinicie a busca na página 1 após a recuperação. Para decisões, use `dataInicioDeliberacao` e `dataFimDeliberacao` (até um ano), com `siglaTipoDeliberacao` opcional. Período de apresentação sem outro filtro (sigla, número, palavra-chave ou autor) vale até 24 meses; para mais, filtre. `ano` é o ano do NÚMERO da matéria, não o da apresentação: 'quantas matérias foram apresentadas em 2023' é `dataInicioApresentacao: '2023-01-01'` e `dataFimApresentacao: '2023-12-31'`, enquanto `ano: 2023` conta as numeradas em 2023, inclusive as que chegaram da Câmara depois, e por isso cresce com o tempo. Ex.: `{ palavraChave: 'inteligência artificial', dataInicioApresentacao: '2025-01-01', limite: 10 }` ou `{ sigla: 'PEC', numero: 45, ano: 2019 }` (datas em YYYYMMDD ou ISO). Para 'quantas matérias cada partido apresentou' use `agruparPor: 'partido'` com `ano` (o ano de APRESENTAÇÃO no Senado), opcionalmente `sigla` (ex.: 'PL' só projetos de lei; sem `sigla` entram também requerimentos): devolve `{ modo: 'porPartido', totalMaterias, comAutorDePartido, semAutorDePartido, emCoautoriaDePartidos, partidos[{ partido, materias, comoPrimeiroAutor, porSigla }], outrosAutores[] }`. Uma matéria conta uma vez para cada partido com autor nela (a soma das linhas passa do total quando há coautoria); `comoPrimeiroAutor` conta só o partido explícito do primeiro autor. Com autoria parcial ou indisponível, as contagens por partido são mínimas. Matérias de comissões, da Câmara, da Presidência e afins ficam em `outrosAutores`. O partido é o que a fonte publica no texto da autoria.",
    {
      sigla: z.string().optional().describe("Tipo: PEC, PL, PLP, MPV, PDL, PRS, etc. Para requerimentos use \"requerimentos\": traz TODOS (RQS do Senado, REQ das comissões, RQN do Congresso e as siglas históricas de cada comissão, até 2018)."),
      numero: z.number().int().positive().optional().describe("Número da matéria"),
      ano: z.number().int().min(1900).max(2100).optional().describe("Ano do NÚMERO da matéria (o 2023 de 'PL 3993/2023'), não o da apresentação no Senado: matéria vinda da Câmara chega anos depois com o ano em que nasceu lá. Para contar ou listar o que foi APRESENTADO no Senado num período, use `dataInicioApresentacao`/`dataFimApresentacao`"),
      palavraChave: z.string().optional().describe("Palavras-chave indexadas pelo Senado. Se a frase não encontrar decisões, pesquise os termos separadamente e elimine repetições por código da matéria."),
      autorNome: z.string().optional().describe("Nome do autor"),
      tramitando: z.boolean().optional().describe("Apenas em tramitação"),
      ...filtrosDeliberacao,
      dataInicioApresentacao: z.string().regex(/^(\d{8}|\d{4}-\d{2}-\d{2})$/).optional().describe("Data inicial de apresentação (YYYYMMDD ou YYYY-MM-DD)"),
      dataFimApresentacao: z.string().regex(/^(\d{8}|\d{4}-\d{2}-\d{2})$/).optional().describe("Data final de apresentação (YYYYMMDD ou YYYY-MM-DD)"),
      ordenarPor: z.enum(["relevancia", "dataApresentacao", "dataDeliberacao"]).optional().describe("Padrão dataDeliberacao com filtro de decisão, dataApresentacao nos demais casos. relevancia mantém a ordem da fonte."),
      ordem: z.enum(["asc", "desc"]).optional().default("desc").describe("Direção da ordenação por data"),
      limite: z.number().int().min(1).max(80).optional().default(50).describe("Máximo de matérias por página (padrão 50, máx. 80)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página da lista (padrão 1). Copie argumentosProximaPagina até null, preservando filtros e limite."),
      agruparPor: z.enum(["partido"]).optional().describe("\"partido\" + `ano`: conta quantas matérias cada partido apresentou no ano (em vez de listar), numa só chamada; combina com `sigla`, `palavraChave`, `autorNome` e `tramitando`"),
    },
    async (params) => {
      try {
        if (params.agruparPor === "partido") {
          if (params.dataInicioDeliberacao || params.dataFimDeliberacao || params.siglaTipoDeliberacao) {
            return toolError("Para filtrar por deliberação, remova agruparPor. Para contar por partido, informe o ano de apresentação.", "contrato");
          }
          if (!params.ano) {
            return toolError("A contagem por partido (`agruparPor` = partido) é feita por ano: informe `ano`.", "contrato", false, "Repita com `ano` (ex.: 2025).");
          }
          if (params.numero !== undefined || params.dataInicioApresentacao || params.dataFimApresentacao) {
            return toolError("A contagem por partido não aceita `numero` nem `dataInicioApresentacao`/`dataFimApresentacao`: o período é o `ano` inteiro de apresentação.", "contrato", false, "Retire esses parâmetros e mantenha `ano`.");
          }
          if (ehFamiliaRequerimentos(params.sigla)) {
            return toolError("A contagem por partido não aceita `sigla: \"requerimentos\"` (são 31 siglas).", "contrato", false, "Use `sigla: 'RQS'` (Senado) ou `'REQ'` (comissões); sem `sigla`, a contagem já inclui todos os tipos.");
          }
          return await materiasPorPartido({ ano: params.ano, sigla: params.sigla, palavraChave: params.palavraChave, autorNome: params.autorNome, tramitando: params.tramitando }, baseUrl);
        }
        const invalida = recusarDataInvalida(params.dataInicioApresentacao, params.dataFimApresentacao);
        if (invalida) return invalida;
        const invertida = recusarJanelaInvertida(params.dataInicioApresentacao, params.dataFimApresentacao);
        if (invertida) return invertida;
        const di = ensureISODate(params.dataInicioApresentacao);
        const df = ensureISODate(params.dataFimApresentacao);
        const qp = buildParams({
          ...parametrosDeliberacao(params),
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
        const plano = planoDeLeitura(qp);
        if (plano.tipo === "recusa") return toolError(plano.mensagem, "contrato");
        const { itens, fetchedAt, naoLidos } = await lerProcessos(qp, plano, baseUrl);
        let todos = itens.map(parseProcessoResumo);
        if (di) {
          todos = todos.filter((m) => datePart(m.dataApresentacao) >= di);
        }
        if (df) {
          todos = todos.filter((m) => datePart(m.dataApresentacao) <= df);
        }
        const corte = ordenarBusca(todos, qp, params.ordem, params.ordenarPor ??
          (qp.dataInicioDeliberacao || qp.dataFimDeliberacao || qp.siglaTipoDeliberacao ? "dataDeliberacao" : "dataApresentacao"));
        const { itens: materias, ...pagina } = paginaProcesso(todos, params, 50);
        const codigoDetalhe = todos.length === 1 && !naoLidos.length ? codigoPositivo(materias[0]?.codigo) : null;
        const recorte = recorteApresentacao(qp, plano);
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/processo", {
          reference_period: periodoDeliberacao(qp) ?? (di && df ? carimboDaJanela(di, df) : params.ano ? String(params.ano) : recorte || di || df || undefined),
          retrieved_at: fetchedAt,
        });
        const aviso = [recorte, avisoDeProcessosNaoLidos(naoLidos, plano), avisoDeCobertura(plano), avisoDeCorte(todos, pagina.limite, corte.data, "resultados", pagina.pagina, corte.criterio)]
          .filter(Boolean).join(" ") || undefined;
        return resultWithProvenance({
          ...pagina,
          ...(aviso ? { aviso } : {}),
          ...(naoLidos.length ? { partesNaoLidas: naoLidos } : {}),
          // Uma busca parcial sem registros não permite afirmar que o termo não está no índice.
          ...(todos.length === 0 && params.palavraChave ? {
            dica: naoLidos.length
              ? "Busca incompleta. O total considera só as partes lidas. Repita a busca antes de concluir que não há registros."
              : dicaBuscaVazia(params.palavraChave),
          } : {}),
          ...(codigoDetalhe && { argumentosDetalhe: { codigoMateria: codigoDetalhe } }),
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
    "Consulte só as matérias relevantes, em lotes de até 2 detalhes simultâneos. Obtém dados de uma matéria pelo `codigoMateria`, conforme `secao` (padrão `detalhe`): " +
      "Para identificar os proponentes, consulte `autoriaIniciativa`. `autoriaDocumento` identifica os autores do texto. `origemAutor` indica a lista de onde veio `autor`. Uma lista ausente não pode ser deduzida da outra. " +
      "`detalhe` → objeto com `identificacao`, `apelido`, `ementa`, `autor`, `situacao`, `localAtual`, `dataApresentacao`, `indexacao`, `classificacoes[]`, `tramitando`, `relator` (nome/partido/uf/comissão), `deliberacao` e `normaGerada`. " +
      "`tramitacao` → histórico em `tramitacoes[]` (`data`, `local`, `descricao`). A página 1 traz o bloco mais recente, com datas em ordem crescente dentro do bloco. Para o histórico completo, reúna os blocos por trecho.inicio crescente. " +
      "`textos` → documentos da matéria em `textos[]` (`tipo`, `formato`, `identificacao`, `data`, `autoria`, `url`), do mais recente ao mais antigo. " +
      "Máximo 120 por página. Padrão 100 em tramitacao e 50 em textos. " + AJUDA_PAGINA_PROCESSO + " Use o codigo de senado_buscar_materias como codigoMateria.",
    {
      codigoMateria: z.number().int().positive().describe("Campo codigo de senado_buscar_materias. Para a PEC 45/2019, use 158930. idProcesso é outra chave."),
      secao: z.enum(["detalhe", "tramitacao", "textos"]).optional().default("detalhe").describe("detalhe (situação/relator), tramitacao (histórico) ou textos (documentos)"),
      limite: z.number().int().min(1).max(120).optional().describe("Máximo de itens por página em tramitacao/textos (padrão: 100 tramitacao, 50 textos; máx. 120)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página em tramitacao/textos (padrão 1). Na tramitação, as páginas recuam para blocos anteriores. Copie argumentosProximaPagina até null."),
    },
    async (params) => {
      try {
        const secao = params.secao ?? "detalhe";

        if (secao === "tramitacao") {
          const { item: resumo } = await resolveProcesso(params.codigoMateria, baseUrl);
          const { value: detalheRes, fetchedAt } = await lerDetalheProcesso(baseUrl, resumo.id, "tramitacao");
          if (detalheRes.codigoMateria != null && String(detalheRes.codigoMateria) !== String(params.codigoMateria)) {
            return toolError("Vínculo indisponível. A fonte devolveu uma matéria divergente do pedido.", "fonte");
          }
          const todas = parseInformesTramitacao(detalheRes as any);
          const { itens: tramitacoes, ...pagina } = paginaProcesso(todas, params, 100, "fim");
          const prov = provenanceFor("SENADO_LEGIS", baseUrl, `/processo/${resumo.id}`, {
            dataset_id: `codigoMateria=${params.codigoMateria}`,
            reference_period: todas[todas.length - 1]?.data || undefined,
            retrieved_at: fetchedAt,
          });
          return resultWithProvenance({
            codigoMateria: params.codigoMateria,
            secao,
            idProcesso: resumo.id,
            ...pagina,
            ordemTramitacao: ordemDosInformes(todas),
            ...(pagina.temMais
              ? { aviso: `Para os anteriores, copie argumentosProximaPagina (pagina=${pagina.proximaPagina}, limite=${pagina.limite}). Mudar o limite pode repetir ou pular informes.` }
              : {}),
            tramitacoes,
          }, prov);
        }

        if (secao === "textos") {
          const { value: response, fetchedAt } = await cachedFetchWithMeta(
            "senado_textos_materia",
            { baseUrl, codigo: params.codigoMateria },
            CACHE_ON_DEMAND,
            () => upstreamFetch("/processo/documento", { codigoMateria: String(params.codigoMateria) }, baseUrl),
          );
          const todos = [...ensureArray(response)]
            // A fonte varia a ordem de documentos empatados, inclusive sem data.
            // Desempatar antes da projeção, que não expõe o ID do documento.
            .sort((a: any, b: any) =>
              String(b.dataDocumento || "").localeCompare(String(a.dataDocumento || "")) ||
              safeInt(b.id) - safeInt(a.id) ||
              String(a.urlDocumento || "").localeCompare(String(b.urlDocumento || "")))
            .map(parseDocumentoProcesso);
          const { itens: textos, ...pagina } = paginaProcesso(todos, params, 50);
          const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/processo/documento", {
            dataset_id: `codigoMateria=${params.codigoMateria}`,
            reference_period: todos[0]?.data || undefined,
            retrieved_at: fetchedAt,
          });
          return resultWithProvenance({
            codigoMateria: params.codigoMateria,
            secao,
            ...pagina,
            ...(pagina.temMais && { aviso: `Copie argumentosProximaPagina (pagina=${pagina.proximaPagina}, limite=${pagina.limite}) para os próximos documentos.` }),
            textos,
          }, prov);
        }

        // secao === "detalhe" (padrão) — funde 3 endpoints numa só resposta, então a
        // proveniência ganha granularidade por-campo (field_sources): a fonte de topo é o
        // detalhe (/processo/{id}); a `ementa` vem do resumo (/processo) e o `relator` da
        // relatoria (/processo/relatoria), cada um com o seu retrieved_at real; o do topo é
        // o mais antigo dos três (ver `provenanceMateriaDetalhe`).
        // Só o resumo é pré-requisito do detalhe. Uma relatoria lenta ou
        // indisponível não deve atrasar a leitura do processo já identificado.
        const resolucao = resolveProcesso(params.codigoMateria, baseUrl);
        const [resumoRes, dados, relatoriasRes] = await Promise.all([
          resolucao,
          resolucao.then(({ item }) => lerDetalheProcesso(baseUrl, item.id)),
          lerFonteProcesso(baseUrl, "/processo/relatoria", { codigoMateria: String(params.codigoMateria) })
            .catch(() => null),
        ]);
        const resumo = resumoRes.item;
        const { value: detalheRes, fetchedAt, fromCache } = dados;
        const detalhe = parseProcessoDetalhe(detalheRes as any);
        if ((detalhe.idProcesso != null && String(detalhe.idProcesso) !== String(resumo.id)) ||
            (detalhe.codigo != null && String(detalhe.codigo) !== String(params.codigoMateria))) {
          return toolError("Vínculo indisponível. A fonte devolveu um processo ou uma matéria divergente do pedido.", "fonte");
        }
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
          ...(relatoriasRes === null && { aviso: "Resposta parcial. Não foi possível consultar a relatoria." }),
        }, prov);
      } catch (e) {
        return errorFrom(e, "Matéria não encontrada");
      }
    },
  );

  // senado_votos_materia is in votacoes.ts (Group D) as D4
}
