/**
 * Group A — Senators (5 tools)
 * senado_listar_senadores (filtro `nome` absorve a antiga busca por nome),
 * senado_obter_senador, senado_votacoes_senador,
 * senado_senador_historico (tipo: licencas | comissoes | cargos | historico-academico |
 *   filiacoes | profissoes — estes dois substituem o antigo senado_senador_detail),
 * senado_senadores_afastados
 */

import { classeDoVoto } from "../utils/placar.js";
import type { SenadoToolHost } from "../tool-host.js";
import { z } from "zod";
import { paginar } from "../utils/paginar.js";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { codigoPositivo, dig, errorFrom, ensureArray, normalizeText, safeInt } from "../utils/validation.js";
import { colecaoOficial, RootNotFoundError } from "../utils/upstream-parse.js";
import { derivado, leituraDoCache, provenanceFor, resultWithProvenance, toBrasiliaIso, withFieldSources, type Provenance } from "../utils/provenance.js";
import { CACHE_STATIC, CACHE_SEMI_STATIC, CACHE_DYNAMIC, CACHE_ON_DEMAND } from "../types.js";
import { FILIACOES_PARTIDARIAS } from "../data/filiacoes-partidarias.js";
import { casaPartido, partidosDaEpoca, siglaNaFonte, type Filiacao, type PartidosDaEpoca } from "../senadores/filiacoes.js";
import {
  camposDePeriodosNaoLidos, carimboDaJanela, hojeEmBrasilia, lerPorAno, maisAntigo, paraISO, validarPeriodoSenador,
} from "../utils/janela.js";

/**
 * UF of the most recent mandate, or "". The source states the UF in
 * `IdentificacaoParlamentar` only for whoever is seated today; for everyone else it lives
 * in the mandate. Measured 15/12/2026 over 5.409 records of `/senador/lista/legislatura/N`:
 * 5.202 lack it in the identification, none in the mandate, and no record mixes two UFs.
 */
export function ufDoMandatoMaisRecente(mandatos: unknown[]): string {
  let uf = "";
  let inicio = "";
  for (const m of mandatos as any[]) {
    if (!m?.UfParlamentar) continue;
    const i = m.PrimeiraLegislaturaDoMandato?.DataInicio ?? "";
    if (!uf || i > inicio) {
      uf = m.UfParlamentar;
      inicio = i;
    }
  }
  return uf;
}

/**
 * `emExercicio` is NOT read from the record: none of the three list endpoints carries
 * a usable flag. The participation lives inside `Mandato` and only says titular/suplente
 * — and a suplente in `/senador/lista/atual` IS seated (11 of 81 on 30/10/2026). Until
 * 3.x the field read a top-level `DescricaoParticipacao`/`DataFim` that never exists, so
 * it came out `true` for everyone, including the 163 suplentes of legislature 57.
 * The caller states it from WHICH official list the record came (see
 * `resumosDaListagem`); `null` when it is not known.
 */
export function parseSenadorResumo(parlamentar: any, emExercicio: boolean | null = null) {
  const id = parlamentar.IdentificacaoParlamentar || parlamentar;
  const m = parlamentar.Mandato || {};
  return {
    codigo: parseInt(id.CodigoParlamentar || "0"),
    nome: id.NomeParlamentar || "",
    nomeCompleto: id.NomeCompletoParlamentar || id.NomeParlamentar || "",
    partido: m.Partido?.SiglaPartido || id.SiglaPartidoParlamentar || null,
    // `Mandato` (atual/afastados) or `Mandatos.Mandato` (legislature list).
    uf: m.UfParlamentar || id.UfParlamentar || ufDoMandatoMaisRecente(ensureArray(parlamentar.Mandatos?.Mandato)),
    foto: id.UrlFotoParlamentar || null,
    emExercicio,
  };
}

export const PATH_SENADORES_ATUAIS = "/senador/lista/atual";
export const PATH_SENADORES_AFASTADOS = "/senador/afastados";

/**
 * The official list `senado_listar_senadores` reads. "Em exercício" is a state of TODAY:
 * without `legislatura`, `true` (default) is `/senador/lista/atual` and `false` is
 * `/senador/afastados` (licensed titulars + suplentes out of the seat — measured 30/10/2026:
 * 81 and 44, disjoint). With `legislatura`, the legislature list is crossed with
 * `/senador/lista/atual` (`cruzaComAtual`).
 */
export function fonteDaListagem(params: { legislatura?: number; emExercicio?: boolean }): {
  path: string;
  dataset_id: string;
  cruzaComAtual: boolean;
} {
  if (params.legislatura) {
    return { path: `/senador/lista/legislatura/${params.legislatura}`, dataset_id: `legislatura=${params.legislatura}`, cruzaComAtual: true };
  }
  return params.emExercicio === false
    ? { path: PATH_SENADORES_AFASTADOS, dataset_id: "afastados", cruzaComAtual: false }
    : { path: PATH_SENADORES_ATUAIS, dataset_id: "lista/atual", cruzaComAtual: false };
}

/**
 * Summaries with `emExercicio` stated from the list they came from. With `legislatura`,
 * it is membership in `/senador/lista/atual` (`codigosEmExercicio`), and an explicit
 * `emExercicio` filters on it; omitted, the whole legislature comes back.
 */
export function resumosDaListagem(
  parlamentares: any[],
  params: { legislatura?: number; emExercicio?: boolean; uf?: string },
  codigosEmExercicio: ReadonlySet<number> | null,
) {
  const resumos = parlamentares.map((p) => {
    const r = parseSenadorResumo(p);
    const emExercicio = params.legislatura ? codigosEmExercicio?.has(r.codigo) ?? null : params.emExercicio !== false;
    // Evita expandir a lista nacional. A relação já veio da própria lista da legislatura.
    if (!params.legislatura || !params.uf || r.uf.toUpperCase() !== params.uf.toUpperCase()) return { ...r, emExercicio };
    const mandatos = mandatosDaLista(p);
    return {
      ...r, emExercicio, mandatos,
      ...(mandatos === null && { aviso: "A lista não informa os mandatos em formato reconhecido." }),
    };
  });
  if (!params.legislatura || !codigosEmExercicio) return resumos;
  return params.emExercicio === undefined
    ? resumos
    : resumos.filter((s) => s.emExercicio === params.emExercicio);
}

/** Server-side cross of a legislature list with the current one (contract v1.3 `derived`). */
export const NOTA_DERIVACAO_EM_EXERCICIO =
  "Situação de exercício de cada senador da legislatura determinada pelo servidor, cruzando a lista da legislatura com a lista oficial dos senadores em exercício hoje; partidos na legislatura determinados pelo servidor, cruzando as datas de filiação publicadas pela fonte com as datas da legislatura.";

/**
 * Provenance of `senado_listar_senadores`. A plain list (atual/afastados) restates the
 * source. With `legislatura`, `emExercicio` comes from a second reading (`atual`), which
 * becomes a field source, and the block is marked derived.
 */
export function provenanceDaListagem(
  baseUrl: string,
  params: { legislatura?: number; emExercicio?: boolean },
  principal: { fetchedAt: string },
  atual: { fetchedAt: string; fromCache: boolean } | null,
): Provenance {
  const fonte = fonteDaListagem(params);
  const prov = provenanceFor("SENADO_LEGIS", baseUrl, fonte.path, {
    dataset_id: fonte.dataset_id,
    retrieved_at: principal.fetchedAt,
  });
  if (!atual && !params.legislatura) return prov;
  const filiacoes = {
    fields: ["partidosNaLegislatura", "partidosSemData", "filiacoes"],
    source_url: `${baseUrl.replace(/\/$/, "")}/senador/{codigo}/filiacoes`,
    dataset_id: `filiacoes; legislatura=${params.legislatura}`,
    retrieved_at: FILIACOES_PARTIDARIAS.extraidoEm,
  };
  if (!atual) return withFieldSources(prov, [filiacoes]);
  return derivado(
    withFieldSources(prov, [
      {
        fields: ["emExercicio"],
        source_url: `${baseUrl.replace(/\/$/, "")}${PATH_SENADORES_ATUAIS}`,
        dataset_id: "lista/atual",
        ...leituraDoCache(atual),
      },
      filiacoes,
    ]),
    NOTA_DERIVACAO_EM_EXERCICIO,
  );
}

/** Filters by party outside a legislature: the party the official list states today. */
export const matchesPartido = casaPartido;

/** The item as it leaves the tool: the period's parties by name (dates only under the party filter). */
export function comPartidosDaEpoca<T extends object>(p: T & { epoca?: PartidosDaEpoca }) {
  const { epoca, ...resto } = p;
  if (!epoca) return resto;
  const nomes = (fs: Filiacao[]) => [...new Set(fs.map((f) => f.partido))];
  return {
    ...resto,
    partidosNaLegislatura: nomes(epoca.naLegislatura),
    ...(epoca.semData.length > 0 ? { partidosSemData: nomes(epoca.semData) } : {}),
  };
}

const PARTIDOS_NO_AVISO = 40;

/**
 * Party filter of `senado_listar_senadores`. Without `legislatura`, the list's own party. With it, the
 * party of the PERIOD (see `src/senadores/filiacoes.ts`): dated affiliations that cross the legislature,
 * plus the undated ones, marked as such. Whoever has no published party stays out and is COUNTED — the
 * count used to come short without a word.
 */
export function filtrarPorPartido<T extends { partido: string | null } & Partial<{ epoca: PartidosDaEpoca }>>(
  pessoas: T[],
  partido: string,
  legislatura?: number,
): { pessoas: Array<T & { filiacoes?: Filiacao[] }>; semPartidoNaFonte: number; aviso: string | null } {
  if (!legislatura) {
    const semPartidoNaFonte = pessoas.filter((p) => !p.partido).length;
    return {
      pessoas: pessoas.filter((p) => matchesPartido(p.partido, partido)),
      semPartidoNaFonte,
      aviso: semPartidoNaFonte > 0 ? `A lista oficial traz ${semPartidoNaFonte} pessoa(s) sem partido, fora deste filtro.` : null,
    };
  }
  const todas = (p: T) => [...(p.epoca?.naLegislatura ?? []), ...(p.epoca?.semData ?? [])];
  const existentes = new Set(pessoas.flatMap((p) => todas(p).map((f) => f.partido)));
  const sigla = siglaNaFonte(partido, existentes);
  let semData = 0;
  const achadas: Array<T & { filiacoes?: Filiacao[] }> = [];
  for (const p of pessoas) {
    const datadas = (p.epoca?.naLegislatura ?? []).filter((f) => casaPartido(f.partido, sigla));
    const incertas = (p.epoca?.semData ?? []).filter((f) => casaPartido(f.partido, sigla));
    if (datadas.length === 0 && incertas.length === 0) continue;
    if (datadas.length === 0) semData++;
    achadas.push({ ...p, filiacoes: datadas.length > 0 ? datadas : incertas.slice(0, 1) });
  }
  const semPartidoNaFonte = pessoas.filter((p) => todas(p).length === 0).length;
  const avisos: string[] = [];
  if (sigla !== partido) avisos.push(`A fonte publica "${partido}" como "${sigla}", inclusive nas filiações antigas.`);
  if (achadas.length === 0 && existentes.size > 0) {
    const siglas = [...existentes].sort();
    const resto = siglas.length - PARTIDOS_NO_AVISO;
    avisos.push(
      `Nenhuma filiação a "${partido}" publicada para esta seleção. Partidos que aparecem nela: ` +
        `${siglas.slice(0, PARTIDOS_NO_AVISO).join(", ")}${resto > 0 ? ` e mais ${resto}` : ""}.`,
    );
  }
  if (semData > 0) {
    avisos.push(
      `${semData} de ${achadas.length} têm filiação publicada sem data: pertenceram ao partido, mas a fonte não diz se durante esta legislatura.`,
    );
  }
  if (semPartidoNaFonte > 0) {
    avisos.push(
      `${semPartidoNaFonte} de ${pessoas.length} pessoas da lista não têm partido publicado para o período e ficaram fora deste filtro.`,
    );
  }
  return { pessoas: achadas, semPartidoNaFonte, aviso: avisos.length > 0 ? avisos.join(" ") : null };
}

/**
 * `emExercicio` derivado do DADO, nunca afirmado. Regra: está em exercício quem
 * tem um `Exercicio` já iniciado e ainda não encerrado — suplente que assumiu a
 * vaga tem exercício aberto (`DataFim` ausente); titular licenciado tem todos
 * fechados.
 *
 * MEDIDA em 24/09/2026 contra as duas listas oficiais (`/senador/lista/atual`,
 * 81 senadores, e `/senador/afastados`, 42): 123 de 123 acertos, sem exceção.
 *
 * Devolve `null` — não `false` — quando não há exercício nenhum para ler
 * (sub-endpoint `/mandatos` indisponível, ou mandato sem `Exercicios`): campo
 * que não se sabe não pode sair afirmado, e `false` afirmaria "não está em
 * exercício". As datas do upstream são ISO `AAAA-MM-DD`, então a comparação
 * lexicográfica é a cronológica; `hoje` vem do chamador (fuso de Brasília)
 * para a função continuar pura e testável.
 */
export function derivarEmExercicio(mandatos: unknown[], hoje: string): boolean | null {
  let algumExercicio = false;
  for (const m of mandatos) {
    for (const e of ensureArray((m as any)?.Exercicios?.Exercicio) as any[]) {
      const inicio = e?.DataInicio;
      if (!inicio) continue;
      algumExercicio = true;
      const fim = e?.DataFim;
      if (inicio <= hoje && (!fim || fim >= hoje)) return true;
    }
  }
  return algumExercicio ? false : null;
}

export function parseSenadorDetalhe(dados: any) {
  const p = dados.Parlamentar || dados;
  const id = p.IdentificacaoParlamentar || {};
  const db = p.DadosBasicosParlamentar || {};
  return {
    codigo: codigoPositivo(id.CodigoParlamentar) ?? 0,
    nome: id.NomeParlamentar || "",
    nomeCompleto: id.NomeCompletoParlamentar || "",
    nomeCivil: db.NomeCivilParlamentar || null,
    sexo: id.SexoParlamentar || null,
    dataNascimento: db.DataNascimento || null,
    naturalidade: db.Naturalidade || null,
    ufNaturalidade: db.UfNaturalidade || null,
    partido: id.SiglaPartidoParlamentar || null,
    uf: id.UfParlamentar || "",
    foto: id.UrlFotoParlamentar || null,
    email: id.EmailParlamentar || null,
    // O detalhe `/senador/{codigo}` NÃO carrega exercício nenhum — medido em
    // 24/09/2026: traz só IdentificacaoParlamentar, DadosBasicosParlamentar e
    // OutrasInformacoes. Até 24/09 este campo saía `true` fixo, e o servidor se
    // contradizia sobre gente real (o código 6358 saía `emExercicio: true` aqui
    // e `false` em `senado_senadores_afastados`). Quem sabe a verdade é o
    // sub-endpoint `/mandatos`: `fetchSenadorDetalhe` sobrescreve este valor com
    // `derivarEmExercicio`. `null` é o default honesto para quem chamar o parser
    // sozinho, sem os mandatos em mãos.
    emExercicio: null as boolean | null,
    mandatos: ensureArray(p.Mandatos?.Mandato).map((m: any) => ({
      legislatura: parseInt(m.PrimeiraLegislaturaDoMandato?.NumeroLegislatura || "0"),
      uf: m.UfParlamentar || "",
      participacao: m.DescricaoParticipacao || "",
      dataInicio: m.DataInicio || null,
      dataFim: m.DataFim || null,
    })),
  };
}

/**
 * Extract a senator's own vote from a v3 /votacao item.
 * Returns the legacy senado_votacoes_senador output shape.
 */
export function parseVotoSenador(v: any, codigoSenador: number) {
  const voto = ensureArray(v.votos).find(
    (vt: any) => vt.codigoParlamentar === codigoSenador,
  ) as any;
  const siglaVotoParlamentar = voto?.siglaVotoParlamentar ?? null;
  const secreta = v.votacaoSecreta === "S";
  const classe = classeDoVoto(siglaVotoParlamentar || voto?.descricaoVotoParlamentar, secreta);
  return {
    siglaVotoParlamentar, secreta, classe,
    // O PAR, não um dos dois. Até 24/09/2026 este campo servia só o
    // `codigoSessaoVotacao` (4 dígitos) e a descrição mandava usar
    // `senado_obter_votacao` com ele — que filtrava por `codigoSessao` e
    // respondia `count: 0`. Medido: 48 de 48 votos de um senador em 2026 saíam
    // com código de 4 dígitos, ou seja, o caminho documentado quebrava sempre.
    // Hoje as duas pontas resolvem, e emitir os dois poupa a varredura da
    // janela: com `codigoSessao` o `obter_votacao` acerta de primeira.
    codigoSessao: v.codigoSessao || null,
    codigoVotacao: v.codigoSessaoVotacao || v.codigoSessao || 0,
    data: v.dataSessao ? String(v.dataSessao).split("T")[0] : "",
    materia: v.identificacao || (v.sigla ? `${v.sigla} ${v.numero}/${v.ano}` : ""),
    descricao: v.descricaoVotacao || null,
    voto: voto?.descricaoVotoParlamentar || voto?.siglaVotoParlamentar || "",
    resultado: v.resultadoVotacao || null,
  };
}

export function extractParlamentares(response: unknown, raiz?: string): any[] {
  const raizes = raiz ? [raiz] : ["ListaParlamentarEmExercicio", "ListaParlamentarLegislatura", "AfastamentoAtual"];
  return colecaoOficial(response, raizes.map(r => r + ".Parlamentares.Parlamentar"), raiz ?? "lista de senadores",
    p => !!p.IdentificacaoParlamentar && (!raiz || codigoPositivo(p.IdentificacaoParlamentar.CodigoParlamentar) !== null));
}

/** Valida antes de gravar no cache compartilhado com o índice de busca. */
export async function lerParlamentares(path: string, baseUrl: string) {
  const raiz = path === PATH_SENADORES_ATUAIS ? "ListaParlamentarEmExercicio"
    : path === PATH_SENADORES_AFASTADOS ? "AfastamentoAtual" : "ListaParlamentarLegislatura";
  const resposta = await upstreamFetch(path, {}, baseUrl);
  extractParlamentares(resposta, raiz);
  return resposta;
}

/** Mesma resposta validada. As tabelas admitem uma coleta mais antiga que a lista e o índice. */
export function lerSenadoresAtuais(baseUrl: string, uso: "cadastro" | "tabela") {
  const prazo = uso === "tabela" ? CACHE_STATIC : CACHE_SEMI_STATIC;
  const path = PATH_SENADORES_ATUAIS;
  return cachedFetchWithMeta("senadores_atuais_v2", { baseUrl, path },
    { ...prazo, retencao: CACHE_STATIC }, () => lerParlamentares(path, baseUrl));
}

/** Parse a senator leave-of-absence (licença) entry. */
export function parseLicenca(l: any) {
  return {
    codigo: parseInt(l.Codigo || "0") || null,
    dataInicio: l.DataInicio || null,
    dataFim: l.DataFim || null,
    dataFimPrevista: l.DataFimPrevista || null,
    sigla: l.SiglaTipoAfastamento || null,
    descricao: l.DescricaoTipoAfastamento || l.DescricaoFinalidade || l.Descricao || null,
  };
}

const CRITERIO_MANDATOS =
  "As datas do mandato delimitam legislaturas. O vínculo entre titular e suplentes não comprova posse. Os períodos de exercício são da pessoa consultada. Vínculos e períodos ausentes ficam nulos.";

function participante(p: any) {
  return {
    codigo: codigoPositivo(p.CodigoParlamentar),
    nome: p.NomeParlamentar || null,
    participacao: p.DescricaoParticipacao || null,
  };
}

/** Distingue ausência da folha, item único e coleção explicitamente vazia. */
function itensOpcionais<T>(folha: unknown, converter: (item: any) => T): T[] | null {
  if (folha == null) return null;
  const itens = ensureArray(folha);
  return itens.every(i => i && typeof i === "object" && !Array.isArray(i)) ? itens.map(converter) : null;
}

function mandatosDaLista(p: unknown) {
  const folha = dig(p, "Mandatos", "Mandato");
  const itens = itensOpcionais(folha, parseMandato);
  return itens?.every(m => m.codigoMandato || m.legislatura || m.uf) ? itens : null;
}

/** O parlamentar consultado aparece em participacao. Titular e Suplentes descrevem os demais. */
export function parseMandato(m: any) {
  const primeira = m.PrimeiraLegislaturaDoMandato;
  const segunda = m.SegundaLegislaturaDoMandato;
  return {
    codigoMandato: codigoPositivo(m.CodigoMandato),
    legislatura: safeInt(primeira?.NumeroLegislatura) || null,
    segundaLegislatura: safeInt(segunda?.NumeroLegislatura) || null,
    uf: m.UfParlamentar || null,
    participacao: m.DescricaoParticipacao || null,
    dataInicio: primeira?.DataInicio || null,
    dataFim: (segunda ?? primeira)?.DataFim || null,
    titular: m.Titular && typeof m.Titular === "object" && !Array.isArray(m.Titular) ? participante(m.Titular) : null,
    suplentes: itensOpcionais(m.Suplentes?.Suplente, participante),
    exercicios: itensOpcionais(m.Exercicios?.Exercicio, e => ({
      codigo: codigoPositivo(e.CodigoExercicio),
      dataInicio: e.DataInicio || null,
      dataFim: e.DataFim || null,
    })),
  };
}

/** Parse a committee membership entry from /senador/{codigo}/comissoes. */
export function parseComissaoMembro(c: any) {
  const id = c.IdentificacaoComissao || {};
  return {
    codigo: parseInt(id.CodigoComissao || "0") || null,
    sigla: id.SiglaComissao || null,
    nome: id.NomeComissao || null,
    casa: id.SiglaCasaComissao || null,
    participacao: c.DescricaoParticipacao || null,
    dataInicio: c.DataInicio || null,
    dataFim: c.DataFim || null,
  };
}

/** Parse a committee position entry from /senador/{codigo}/cargos. */
export function parseCargoSenador(c: any) {
  const id = c.IdentificacaoComissao || {};
  return {
    comissao: id.SiglaComissao || null,
    nomeComissao: id.NomeComissao || null,
    casa: id.SiglaCasaComissao || null,
    cargo: c.DescricaoCargo || c.Cargo?.DescricaoCargo || null,
    dataInicio: c.DataInicio || null,
    dataFim: c.DataFim || null,
  };
}

/** Parse a party affiliation entry from /senador/{codigo}/filiacoes. */
export function parseFiliacao(f: any) {
  return {
    partido: f.Partido?.SiglaPartido || f.SiglaPartido || "",
    nomePartido: f.Partido?.NomePartido || f.NomePartido || "",
    dataFiliacao: f.DataFiliacao || null,
    dataDesfiliacao: f.DataDesfiliacao || null,
  };
}

// A API omite o bloco inteiro quando o histórico não tem registros. Só
// reconhecemos a ficha mínima do parlamentar consultado, sem campos novos.
function historicoSemRegistros(resposta: unknown, raiz: string, codigo: number): boolean {
  if (!resposta || typeof resposta !== "object" || Object.keys(resposta).length !== 1) return false;
  const envelope = (resposta as Record<string, any>)[raiz];
  const pessoa = envelope?.Parlamentar;
  const meta = envelope?.Metadados;
  return !!pessoa && !!meta?.Versao && !!meta.VersaoServico && !!meta.DescricaoDataSet &&
    Object.keys(envelope).every(k => ["noNamespaceSchemaLocation", "Metadados", "Parlamentar"].includes(k)) &&
    Object.keys(pessoa).length === 2 && String(pessoa.Codigo) === String(codigo) &&
    typeof pessoa.Nome === "string" && pessoa.Nome.trim().length > 0;
}

/** Parse a profession entry from /senador/{codigo}/profissao. */
export function parseProfissao(p: any) {
  return { nome: p.NomeProfissao || p.DescricaoProfissao || "" };
}

/** Case/accent-insensitive substring match against a senator's full or short name. */
export function matchesNome(s: { nome: string; nomeCompleto: string }, nome: string): boolean {
  const alvo = normalizeText(nome);
  return normalizeText(s.nomeCompleto).includes(alvo) || normalizeText(s.nome).includes(alvo);
}

/** Só o envelope de ausência observado em /senador/999999.json autoriza negar a existência.
 * O fetch traduz RootNotFoundError em documento ausente. Outros formatos indicam falha da fonte. */
function ausenciaDeParlamentar(resposta: unknown): boolean {
  if (!resposta || typeof resposta !== "object" || Array.isArray(resposta)) return false;
  const raiz = dig(resposta, "DetalheParlamentar");
  return !!raiz && typeof raiz === "object" && !Array.isArray(raiz) &&
    Object.keys(resposta).length === 1 &&
    Object.keys(raiz).every(k => k === "Metadados" || k === "noNamespaceSchemaLocation") &&
    dig(raiz, "Metadados", "VersaoServico") === "6" &&
    dig(raiz, "noNamespaceSchemaLocation") ===
      "https://legis.senado.leg.br/dadosabertos/dados/DetalheParlamentarv6.xsd";
}

class FalhaNaFicha extends Error {
  readonly classe = "fonte";
}

/**
 * A leitura de `senado_obter_senador`: detalhe biográfico + mandatos (sub-endpoint,
 * se indisponível, mantém a biografia e sinaliza leitura parcial). Exportada porque o `fetch` do Deep Research
 * (`deep-research.ts`) é este mesmo documento, com a mesma proveniência e o
 * mesmo cache — `path` é o que entra em `provenanceFor`.
 */
export async function fetchSenadorDetalhe(codigoSenador: number, baseUrl: string) {
  const path = `/senador/${codigoSenador}`;
  // Valide a identidade antes de guardar a biografia e de combiná-la com os mandatos.
  const { value: detalhe, fetchedAt, fromCache } = await cachedFetchWithMeta(
    "senado_obter_senador",
    { baseUrl, codigo: codigoSenador },
    CACHE_ON_DEMAND,
    async () => {
      const resposta = await upstreamFetch(path, {}, baseUrl);
      if (ausenciaDeParlamentar(resposta)) {
        throw new RootNotFoundError("senado_obter_senador", `Senador com código ${codigoSenador} não encontrado.`);
      }
      const dados = dig(resposta, "DetalheParlamentar", "Parlamentar") ?? dig(resposta, "Parlamentar");
      if (!dados || typeof dados !== "object" || Array.isArray(dados)) {
        throw new FalhaNaFicha("Estrutura inesperada da fonte oficial. Não foi possível confirmar a ficha do senador.");
      }
      const ficha = parseSenadorDetalhe(dados);
      if (ficha.codigo !== codigoSenador) throw new FalhaNaFicha("Código divergente ou ausente na ficha da fonte oficial.");
      return ficha;
    },
  );
  // Uma lista vazia exige leitura bem-sucedida. Falha não retira a biografia.
  let mandatosBrutos: unknown[] = [];
  let mandatosLeitura: { fetchedAt: string; fromCache: boolean } | undefined;
  try {
    const mandatosPath = `/senador/${codigoSenador}/mandatos`;
    const leitura = await cachedFetchWithMeta(
      "senado_obter_senador_mandatos",
      { baseUrl, codigo: codigoSenador, formato: 2 },
      CACHE_ON_DEMAND,
      async () => {
        const resposta = await upstreamFetch(mandatosPath, {}, baseUrl);
        const codigo = dig(resposta, "MandatoParlamentar", "Parlamentar", "Codigo");
        if (codigo !== undefined && codigoPositivo(codigo) !== codigoSenador) {
          throw new Error("Código divergente nos mandatos da fonte oficial.");
        }
        return colecaoOficial(resposta, ["MandatoParlamentar.Parlamentar.Mandatos.Mandato"], "mandatos",
          m => !!(m.CodigoMandato || m.PrimeiraLegislaturaDoMandato || m.UfParlamentar));
      },
    );
    mandatosBrutos = leitura.value;
    mandatosLeitura = { fetchedAt: leitura.fetchedAt, fromCache: leitura.fromCache };
  } catch {
    // A ausência de mandatosLeitura marca a lacuna também na proveniência.
  }
  const hoje = toBrasiliaIso(new Date()).slice(0, 10);
  // The biographical detail omits the UF of whoever is not seated today.
  const ufDosMandatos = detalhe.uf ? "" : ufDoMandatoMaisRecente(mandatosBrutos);
  const campos = [...CAMPOS_DOS_MANDATOS];
  if (ufDosMandatos) campos.push("uf");
  if (mandatosBrutos.length) campos.push("criterioMandatos");
  return {
    path,
    fetchedAt,
    fromCache,
    mandatosLeitura,
    camposDosMandatos: campos,
    detalhe: {
      ...detalhe,
      uf: detalhe.uf || ufDosMandatos,
      emExercicio: derivarEmExercicio(mandatosBrutos, hoje),
      mandatos: mandatosLeitura ? mandatosBrutos.map(parseMandato) : null,
      ...(mandatosBrutos.length > 0 && { criterioMandatos: CRITERIO_MANDATOS }),
      ...(!mandatosLeitura && { aviso: "Leitura parcial. Não foi possível consultar os mandatos. O total e a situação de exercício são desconhecidos." }),
    },
  };
}

/**
 * Campos do detalhe que vêm sempre de `/senador/{codigo}/mandatos`, não do detalhe biográfico.
 * `uf` se junta a eles quando o biográfico não a traz (quem está fora do exercício).
 */
const CAMPOS_DOS_MANDATOS = ["mandatos", "emExercicio"];

/**
 * Proveniência de `senado_obter_senador` (e do `fetch` `senador:` do Deep Research, que
 * renderiza o mesmo registro no texto do documento). O registro funde DUAS leituras, cada
 * uma de uma entrada de cache própria: o detalhe biográfico (`/senador/{codigo}`, topo) e os
 * mandatos (`/senador/{codigo}/mandatos`), de onde saem `mandatos` e `emExercicio`. Até a
 * 3.18.1 o instante dos mandatos era descartado e o topo era o do detalhe — com os mandatos
 * em cache desde antes, o bloco dizia que `emExercicio` fora lido mais recentemente do que
 * foi. Com as duas como sub-fontes o topo passa a ser o mais antigo (adaptador, contrato §3).
 * Mandatos que falharam não viram sub-fonte: a biografia permanece com aviso e mandatos desconhecidos.
 */
export function provenanceSenadorDetalhe(
  baseUrl: string,
  codigoSenador: number,
  leitura: {
    path: string;
    fetchedAt: string;
    fromCache: boolean;
    mandatosLeitura?: { fetchedAt: string; fromCache: boolean };
    camposDosMandatos?: string[];
    /** Só as chaves importam: elas nomeiam os campos de cada sub-fonte. */
    detalhe: Record<string, unknown>;
  },
) {
  const dataset_id = `codigoParlamentar=${codigoSenador}`;
  const topo = { dataset_id, retrieved_at: leitura.fetchedAt };
  if (!leitura.mandatosLeitura) return provenanceFor("SENADO_LEGIS", baseUrl, leitura.path, topo);
  const base = baseUrl.replace(/\/$/, "");
  const dosMandatos = leitura.camposDosMandatos ?? CAMPOS_DOS_MANDATOS;
  return provenanceFor("SENADO_LEGIS", baseUrl, leitura.path, {
    ...topo,
    field_sources: [
      {
        fields: Object.keys(leitura.detalhe).filter((k) => !dosMandatos.includes(k)),
        source_url: `${base}${leitura.path}`,
        dataset_id,
        ...leituraDoCache(leitura),
      },
      {
        fields: dosMandatos,
        source_url: `${base}${leitura.path}/mandatos`,
        dataset_id,
        ...leituraDoCache(leitura.mandatosLeitura),
      },
    ],
  });
}

export function registerSenadoresTools(server: SenadoToolHost, baseUrl: string) {
  // One cache entry per official list: `emExercicio: false` shares the afastados
  // entry with `senado_senadores_afastados`.
  const lerListaOficial = (path: string) =>
    path === PATH_SENADORES_ATUAIS ? lerSenadoresAtuais(baseUrl, "cadastro")
    : path === PATH_SENADORES_AFASTADOS
      ? cachedFetchWithMeta("senado_senadores_afastados", { baseUrl }, CACHE_SEMI_STATIC, () => lerParlamentares(path, baseUrl))
      : cachedFetchWithMeta("senado_listar_senadores", { baseUrl, path }, CACHE_SEMI_STATIC, () => lerParlamentares(path, baseUrl));

  // A1. senado_listar_senadores (filtro `nome` substitui a antiga busca por nome)
  server.tool(
    "senado_listar_senadores",
    "Use para pedidos como 'liste os senadores em exercício', 'senadores atuais', 'lista atual de senadores' ou filtros por UF/partido. Lista senadores em exercício, fora de exercício ou de uma legislatura específica, com filtros opcionais por `nome`, `uf` e `partido`. Retorna a lista inteira por padrão. Use `limite` e `pagina` para reduzir a resposta. `total` conta todos os resultados filtrados e `count` conta os itens de `senadores` na página. Cada item traz `codigo`, `nome`, `nomeCompleto`, `partido`, `uf`, `foto` e `emExercicio`, mais proveniência oficial da lista lida. `emExercicio` é a situação de HOJE: sem `legislatura`, `true` (padrão) lista os em exercício (titulares e suplentes que assumiram a vaga) e `false` lista os fora de exercício (titulares licenciados e suplentes fora da vaga); com `legislatura`, omitido traz a legislatura inteira e `true`/`false` filtra pela situação de hoje. `partido` no item é o atual (ou o último) que a lista da fonte traz. Com `legislatura`, cada item traz também `partidosNaLegislatura` (filiações com data dentro dela) e, quando houver, `partidosSemData` (filiações que a fonte não data: comuns até a 48ª), e o filtro `partido` usa essas filiações, não o partido atual: cada resultado vem com `filiacoes` (`partido`/`dataFiliacao`/`dataDesfiliacao`), `semPartidoNaFonte` diz quantas pessoas ficaram de fora por não terem partido publicado e `aviso` explica as ressalvas. `nome` faz correspondência parcial ignorando acentos/maiúsculas (use quando você só tem o nome e precisa do `codigo`); `uf`/`partido` filtram localmente. Com `legislatura` e `uf` juntos, cada pessoa traz `mandatos` da lista, com titular, suplentes e exercícios publicados. Use o `codigo` em `senado_obter_senador` ou `senado_votacoes_senador`.",
    {
      limite: z.number().int().min(1).max(100).optional().describe("Itens por página, de 1 a 100. Sem limite e sem pagina, retorna a lista completa."),
      pagina: z.number().int().min(1).max(1000000).optional().describe("Página a partir de 1. Quando informada sozinha usa 50 itens por página."),
      emExercicio: z.boolean().optional().describe("Situação de hoje: true = em exercício (padrão sem `legislatura`), false = fora de exercício. Com `legislatura`, omitido = todos"),
      legislatura: z.number().int().min(1).optional().describe("Número da legislatura (ex: 57 para 2023-2027)"),
      nome: z.string().optional().describe("Nome ou parte do nome (busca parcial, sem acento)"),
      uf: z.string().max(2).optional().describe("Sigla do estado (ex: SP, RJ, MG)"),
      partido: z.string().optional().describe("Sigla do partido (ex: PT, PL, MDB); tolera formas curtas como PODE→PODEMOS. Com `legislatura`, traz quem foi filiado a ele durante a legislatura"),
    },
    async (params) => {
      try {
        const fonte = fonteDaListagem(params);
        const principal = await lerListaOficial(fonte.path);
        const raiz = params.legislatura ? "ListaParlamentarLegislatura"
          : params.emExercicio === false ? "AfastamentoAtual" : "ListaParlamentarEmExercicio";
        const lista = extractParlamentares(principal.value, raiz);
        let atual = null;
        let codigosEmExercicio: Set<number> | null = null;
        let avisoAtual: string | undefined;
        if (fonte.cruzaComAtual) {
          try {
            const leitura = await lerListaOficial(PATH_SENADORES_ATUAIS);
            const emExercicio = extractParlamentares(leitura.value, "ListaParlamentarEmExercicio");
            codigosEmExercicio = new Set(emExercicio.map(p => parseSenadorResumo(p).codigo));
            atual = leitura;
          } catch (erro) {
            if (params.emExercicio !== undefined) throw erro;
            avisoAtual = "Leitura parcial. A lista atual não pôde ser lida. A situação de exercício hoje é desconhecida.";
          }
        }
        let senadores = resumosDaListagem(lista, params, codigosEmExercicio);
        if (params.nome) {
          senadores = senadores.filter((s) => matchesNome(s, params.nome!));
        }
        if (params.uf) {
          const uf = params.uf.toUpperCase();
          senadores = senadores.filter((s) => s.uf.toUpperCase() === uf);
        }
        const { legislatura, partido } = params;
        const pessoas = senadores.map((s) =>
          legislatura
            ? { ...s, epoca: partidosDaEpoca(FILIACOES_PARTIDARIAS, s.codigo, legislatura, s.partido, hojeEmBrasilia()) }
            : s,
        );
        const filtro = partido ? filtrarPorPartido(pessoas, partido, legislatura) : null;
        const prov = provenanceDaListagem(baseUrl, params, principal, atual);
        const todos = filtro?.pessoas ?? pessoas;
        const parte = params.limite !== undefined || params.pagina !== undefined
          ? paginar(todos, params.limite ?? 50, params.pagina ?? 1, "senadores")
          : undefined;
        const saida = (parte?.itens ?? todos).map(comPartidosDaEpoca);
        const aviso = [avisoAtual, filtro?.aviso, parte?.aviso].filter(Boolean).join(" ");
        return resultWithProvenance({
          count: saida.length,
          total: todos.length,
          pagina: parte?.pagina ?? 1,
          ...(filtro ? { semPartidoNaFonte: filtro.semPartidoNaFonte } : {}),
          ...(aviso ? { aviso } : {}),
          ...(legislatura && params.uf && saida.length > 0 && { criterioMandatos: CRITERIO_MANDATOS }),
          senadores: saida,
        }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao listar senadores");
      }
    },
  );

  // A2. senado_obter_senador
  server.tool(
    "senado_obter_senador",
    "Obtém o detalhe biográfico de um senador específico. Retorna um objeto com `codigo`, `nome`, `nomeCompleto`, `nomeCivil`, `sexo`, `dataNascimento`, `naturalidade`/`ufNaturalidade`, `partido`, `uf`, `foto`, `email`, `emExercicio` e a lista `mandatos` com `codigoMandato`, `uf`, `participacao` da pessoa, `legislatura`, `segundaLegislatura`, `dataInicio` e `dataFim` do mandato. `titular` e `suplentes` identificam os demais vinculados quando publicados. Para saber se a pessoa assumiu a vaga, confira `exercicios`. `emExercicio` deriva desses períodos e pode ser desconhecido. Se a leitura falhar, `mandatos` e `emExercicio` vêm nulos com aviso. Uma lista vazia indica leitura sem mandatos. Código inexistente retorna erro (\"Senador com código N não encontrado\"), nunca um registro vazio. Requer `codigoSenador` — obtenha-o via `senado_listar_senadores` (filtro `nome`)." +
      (server.toolProfile === "openai-app" ? " O histórico funcional exige o perfil completo."
        : " Para filiações, profissões, licenças, comissões ou cargos use `senado_senador_historico` (parâmetro `tipo`)."),
    {
      codigoSenador: z.number().int().positive().describe("Código único do senador no sistema do Senado"),
    },
    async (params) => {
      try {
        const leitura = await fetchSenadorDetalhe(params.codigoSenador, baseUrl);
        const prov = provenanceSenadorDetalhe(baseUrl, params.codigoSenador, leitura);
        return resultWithProvenance(leitura.detalhe, prov);
      } catch (e) {
        return errorFrom(e, "Senador não encontrado");
      }
    },
  );

  // A4. senado_votacoes_senador (migrated to v3 /votacao?codigoParlamentar — legacy endpoint deprecated)
  server.tool(
    "senado_votacoes_senador",
    "Lista registros de votação de um senador. `count` inclui voto divulgado, participação sem sentido publicado e outras ocorrências. Sigilo é uma dimensão separada. Nunca atribua o resultado coletivo ao senador. Retorna `{ periodo, count, resumo, votos }`, cada registro com `codigoSessao`, `codigoVotacao`, `data`, `materia`, `descricao`, `voto` e `resultado`, ordenados da mais recente para a mais antiga. Sem período usa o ano corrente; informe `ano` ou o par `dataInicio`/`dataFim` (YYYYMMDD). Requer `codigoSenador` (obtenha via `senado_listar_senadores`); para detalhes de uma votação específica (votos de todos os senadores) use `senado_obter_votacao` com `codigoVotacao` e o ano da decisão. Para a sessão inteira, passe o valor de `codigoSessao` em `codigoVotacao` e siga proximaPagina até o fim.",
    {
      codigoSenador: z.number().int().positive().describe("Código único do senador"),
      ano: z.number().int().min(1900).max(2100).optional().describe("Ano das votações"),
      dataInicio: z.string().regex(/^\d{8}$/).optional().describe("Data início (YYYYMMDD)"),
      dataFim: z.string().regex(/^\d{8}$/).optional().describe("Data fim (YYYYMMDD)"),
    },
    async (params) => {
      try {
        const invertida = validarPeriodoSenador(params.dataInicio, params.dataFim, params.ano);
        if (invertida) return invertida;
        let di: string;
        let df: string;
        if (params.dataInicio && params.dataFim) {
          di = paraISO(params.dataInicio);
          df = paraISO(params.dataFim);
        } else {
          const ano = params.ano ?? Number(hojeEmBrasilia().slice(0, 4));
          di = `${ano}-01-01`;
          df = `${ano}-12-31`;
        }
        // `/votacao` refuses (HTTP 400) a window over 1 year: read one calendar year per call.
        const { leituras, falhas } = await lerPorAno(di, df, (janela) => {
          const qp = { codigoParlamentar: String(params.codigoSenador), dataInicio: janela.dataInicio!, dataFim: janela.dataFim! };
          return cachedFetchWithMeta("senado_votacoes_senador", qp, CACHE_DYNAMIC, () => upstreamFetch("/votacao", qp, baseUrl));
        });
        const votos = leituras
          .flatMap((l) => ensureArray(l.value))
          .map((v: any) => parseVotoSenador(v, params.codigoSenador))
          .sort((a, b) => b.data.localeCompare(a.data));
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/votacao", {
          dataset_id: `codigoParlamentar=${params.codigoSenador}`,
          reference_period: carimboDaJanela(di, df),
          retrieved_at: maisAntigo(leituras.map((l) => l.fetchedAt)),
        });
        return resultWithProvenance(
          {
            periodo: { dataInicio: di, dataFim: df }, count: votos.length,
            criterio: "count conta registros dos períodos lidos. Participação indica que votou sem sentido divulgado. Outros registros não comprovam voto. As secretas se sobrepõem às classes. Resultado é coletivo.",
            resumo: {
              divulgados: votos.filter(v => v.classe === "divulgado").length,
              participacoesSemSentido: votos.filter(v => v.classe === "participação").length,
              outros: votos.filter(v => v.classe === "outro").length,
              secretas: votos.filter(v => v.secreta).length,
            },
            votos, ...camposDePeriodosNaoLidos(falhas),
          },
          derivado(prov, "Registros classificados pelo voto individual publicado e contados por classe e sigilo."),
        );
      } catch (e) {
        return errorFrom(e, "Erro ao obter votações do senador");
      }
    },
  );

  // A4. senado_senador_historico (licencas | comissoes | cargos | historico-academico | filiacoes | profissoes)
  server.tool(
    "senado_senador_historico",
    "Histórico funcional de um senador conforme o parâmetro `tipo`. Valores: `licencas` (`dataInicio`, `dataFim` registrado, `dataFimPrevista` e `descricao`. Só previsão deixa `dataFim` nulo), `comissoes` (`sigla`/`nome`/`casa`/`participacao`/datas), `cargos` (`comissao`/`cargo`/datas), `historico-academico` (cursos, registros brutos da API), `filiacoes` (`partido`/`nomePartido`/`dataFiliacao`/`dataDesfiliacao`) e `profissoes` (`nome`). Retorna `{ codigoSenador, tipo, count, itens }`, com a forma de cada item dependente do `tipo`; tipos sem registros para o senador retornam `count` 0 e `itens` vazio. Requer `codigoSenador` (obtenha via `senado_listar_senadores`). Para dados biográficos e mandatos use `senado_obter_senador`. Ex.: `{ codigoSenador: 4994, tipo: 'filiacoes' }` → histórico de partidos do senador.",
    {
      codigoSenador: z.number().int().positive().describe("Código único do senador"),
      tipo: z.enum(["licencas", "comissoes", "cargos", "historico-academico", "filiacoes", "profissoes"]).describe("Use licencas, comissoes, cargos, historico-academico, filiacoes ou profissoes."),
    },
    async (params) => {
      try {
        const paths: Record<string, string> = {
          "licencas": `/senador/${params.codigoSenador}/licencas`,
          "comissoes": `/senador/${params.codigoSenador}/comissoes`,
          "cargos": `/senador/${params.codigoSenador}/cargos`,
          "historico-academico": `/senador/${params.codigoSenador}/historicoAcademico`,
          "filiacoes": `/senador/${params.codigoSenador}/filiacoes`,
          "profissoes": `/senador/${params.codigoSenador}/profissao`,
        };
        const path = paths[params.tipo];
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_senador_historico",
          { codigo: params.codigoSenador, tipo: params.tipo },
          CACHE_ON_DEMAND,
          () => upstreamFetch(path, {}, baseUrl),
        );
        const ler = (...caminhos: string[]) => {
          const raiz = caminhos[0].split(".")[0];
          if (historicoSemRegistros(response, raiz, params.codigoSenador)) return [];
          return colecaoOficial(response, caminhos, "histórico do senador (" + params.tipo + ")");
        };
        let itens: any[];
        switch (params.tipo) {
          case "licencas":
            itens = ler("LicencaParlamentar.Parlamentar.Licencas.Licenca").map(parseLicenca);
            break;
          case "comissoes":
            itens = ler("MembroComissaoParlamentar.Parlamentar.MembroComissoes.Comissao").map(parseComissaoMembro);
            break;
          case "cargos":
            itens = ler("CargoParlamentar.Parlamentar.Cargos.Cargo").map(parseCargoSenador);
            break;
          case "filiacoes":
            itens = ler("FiliacaoParlamentar.Parlamentar.Filiacoes.Filiacao", "Filiacoes.Filiacao").map(parseFiliacao);
            break;
          case "profissoes":
            itens = ler("HistoricoAcademicoParlamentar.Parlamentar.Profissoes.Profissao",
              "ProfissaoParlamentar.Parlamentar.Profissoes.Profissao", "Profissoes.Profissao").map(parseProfissao);
            break;
          default:
            itens = ler("HistoricoAcademicoParlamentar.Parlamentar.HistoricoAcademico.Curso",
              "HistoricoAcademicoParlamentar.Parlamentar.Cursos.Curso");
        }
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          dataset_id: `codigoParlamentar=${params.codigoSenador}; tipo=${params.tipo}`,
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance(
          {
            codigoSenador: params.codigoSenador, tipo: params.tipo, count: itens.length, itens,
            ...(params.tipo === "licencas" && itens.length > 0 && {
              criterioDatas: "dataFim indica o término registrado da licença. dataFimPrevista é só uma previsão. Para confirmar exercício, confira os períodos em senado_obter_senador.",
            }),
          },
          prov,
        );
      } catch (e) {
        return errorFrom(e, "Erro ao obter histórico do senador");
      }
    },
  );

  // A7. senado_senadores_afastados
  server.tool(
    "senado_senadores_afastados",
    "Lista os senadores atualmente afastados (fora de exercício). Retorna `{ count, senadores }`, cada item com `codigo`, `nome`, `nomeCompleto`, `partido`, `uf`, `foto` e `emExercicio` (sempre `false`). Não requer parâmetros. Atenção: é a lista BRUTA do upstream, sem recorte de legislatura — pode conter registros históricos (ex.: senadores falecidos) e inconsistências pontuais com o detalhe do parlamentar; o vínculo de suplência não comprova exercício. Consulte os vínculos e os períodos de exercício de cada pessoa em `senado_obter_senador` pelo `codigo`. Para os senadores em exercício (e busca por nome) use `senado_listar_senadores`.",
    {},
    async () => {
      try {
        const { value: response, fetchedAt } = await lerListaOficial(PATH_SENADORES_AFASTADOS);
        const senadores = extractParlamentares(response, "AfastamentoAtual").map((p) => parseSenadorResumo(p, false));
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, PATH_SENADORES_AFASTADOS, {
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance({ count: senadores.length, senadores }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao listar senadores afastados");
      }
    },
  );
}
