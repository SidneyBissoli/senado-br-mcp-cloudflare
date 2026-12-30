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
import { colecaoOficial, RootNotFoundError } from "../utils/upstream-parse.js";
import { lerVotacaoDispositivo, paginaDispositivo } from "./veto-dispositivo.js";
import { extrairDeliberacao } from "./turnos-plenario.js";
import { lerEncontros, paginaEncontro, totalItensPauta } from "./pagina-encontro.js";
import { paginar } from "../utils/paginar.js";
import { continuacao, paginarPorTamanho, partesDoTexto } from "../utils/paginar-tamanho.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { UpstreamError, upstreamFetch } from "../throttle/upstream.js";
import { codigoPositivo, toolError, errorFrom, ensureArray, safeInt, normalizeText } from "../utils/validation.js";
import { derivado, leituraDoCache, NOTA_DERIVACAO_APURACAO_VETOS, provenanceFor, resultWithProvenance, type FieldSource } from "../utils/provenance.js";
import { CACHE_DYNAMIC, CACHE_ON_DEMAND, CACHE_STATIC } from "../types.js";
import { carimboDaJanela, carimboDoDia, carimboDoMes, lerFatias, maisAntigo, hojeEmBrasilia, paraCompacta, paraISO, recusarDataInvalida, recusarJanelaInvertida } from "../utils/janela.js";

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

/** Aceita os invólucros legados e a folha sem invólucro. Nunca procura o primeiro vetor. */
// A API omite Sessoes quando só envia os metadados do conjunto.
// Aceite só os envelopes conhecidos e nunca trate campos novos como ausência.
function semSessoes(resposta: unknown, raizes: string[]): boolean {
  if (!resposta || typeof resposta !== "object" || Object.keys(resposta).length !== 1) return false;
  const [raiz, corpo] = Object.entries(resposta)[0];
  if (!raizes.includes(raiz) || !corpo || typeof corpo !== "object") return false;
  const meta = corpo.Metadados;
  return Object.keys(corpo).every(k => k === "Metadados" || k === "noNamespaceSchemaLocation")
    && typeof meta?.DescricaoDataSet === "string" && !!meta.DescricaoDataSet.trim()
    && !!meta.VersaoServico && !!meta.Versao;
}

export function extractSessoesResultado(response: unknown) {
  if (semSessoes(response, ["ResultadoPlenario", "ResultadoPlenarioCN", "ResultadoPlenarioMes"])) return [];
  return colecaoOficial(response, ["ResultadoPlenario.Sessoes.Sessao", "ResultadoPlenarioCN.Sessoes.Sessao",
    "ResultadoPlenarioMes.Sessoes.Sessao", "Sessoes.Sessao", "Sessao"], "resultado do plenário");
}

export function sessoesDaAgenda(response: unknown) {
  if (semSessoes(response, ["AgendaPlenario", "AgendaPlenarioCN"])) return [];
  return colecaoOficial(response, ["Agenda.Sessoes.Sessao", "AgendaPlenario.Sessoes.Sessao",
    "AgendaPlenarioCN.Sessoes.Sessao", "Sessoes.Sessao"], "agenda do plenário");
}

export function listaDeVetos(response: unknown) {
  // O nome externo varia com a rota. O par interno Vetos.Veto identifica a coleção.
  const raizes = Object.keys(response ?? {}).filter(k => /^(Lista)?Vetos/i.test(k));
  const vetos = colecaoOficial(response, ["Vetos.Veto", ...raizes.map(k => k + ".Vetos.Veto")],
    "lista de vetos", v => Boolean(v.Codigo || v.Materia));
  const vistos = new Set<number>();
  for (const v of vetos) {
    // Um veto sem código segue para naoLidos. Uma chave inválida ou repetida corrompe a contagem.
    if (v.Codigo == null) continue;
    const codigo = codigoPositivo(v.Codigo);
    if (codigo === null || vistos.has(codigo)) throw new RootNotFoundError("códigos da lista de vetos");
    vistos.add(codigo);
  }
  return vetos.map(parseVeto);
}

function lerVetos(path: string, baseUrl: string) {
  return cachedFetchWithMeta("senado_vetos", { baseUrl, path, formato: 4 }, CACHE_ON_DEMAND,
    async () => listaDeVetos(await upstreamFetch(path, {}, baseUrl)));
}

function tabelaPlenario(response: unknown, tabela: string) {
  const caminhos = tabela === "legislaturas" ? ["ListaLegislatura.Legislaturas.Legislatura", "Legislaturas.Legislatura"]
    : tabela === "tipos-sessao" ? ["TiposSessao.TipoSessao", "TiposSessao.TiposSessao", "tiposSessao", "TipoSessao"]
    : ["TiposComparecimento.TipoComparecimento", "TiposComparecimento.TiposComparecimento", "tiposComparecimento", "TipoComparecimento"];
  const raizes = Object.keys(response ?? {}).filter(k => /^ListaTipo|^Tipo[s]?(Sessao|Comparecimento)/i.test(k));
  return colecaoOficial(response, [...caminhos, ...raizes.flatMap(k => caminhos.map(c => k + "." + c)), ""], tabela);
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
  return projetarSessao(s, false);
}

function projetarSessao(s: any, panorama: boolean, integral = false) {
  // O resumo limpa rótulos. A íntegra conserva até as quebras e os espaços finais da fonte.
  function rotulo(texto: unknown) {
    return typeof texto === "string" ? (integral ? texto : texto.trim()) : null;
  }
  const numero = s.numeroSessao ?? s.NumeroSessao;
  return {
    codigoSessao: safeInt(s.codigoSessao || s.CodigoSessao),
    numeroSessao: codigoPositivo(typeof numero === "string" ? numero.trim().replace(/^0+/, "") : numero),
    data: s.dataSessao || s.DataSessao || s.Data || null,
    hora: s.horaSessao || s.HoraSessao || s.Horario || null,
    tipo: s.descricaoTipoSessao || s.DescricaoTipoSessao || s.tipoSessao || s.TipoSessao || null,
    casa: s.siglaCasa || s.SiglaCasa || s.Casa || null,
    itens: ensureArray(s.Itens?.Item ?? s.itens).map((i: any) => {
      // Não deixar um alias em branco ocultar o teor. Testar sem normalizar o texto devolvido.
      const resultado = [i.textoResultado, i.TextoResultado, i.descricaoResultado, i.DescricaoResultado, i.resultado]
        .find((v): v is string => typeof v === "string" && v.trim().length > 0) ?? null;
      return {
        codigoMateria: safeInt(i.codigoMateria || i.CodigoMateria) || null,
        identificacao: i.DescricaoIdentificacaoMateria || rotulo(i.identificacao || i.Identificacao) || null,
        ementa: panorama ? undefined : i.ementaPapeleta || i.ementa || i.Ementa || null,
        resultado,
        ...extrairDeliberacao(resultado, (s.siglaCasa || s.SiglaCasa || s.Casa) === "CN"),
        parecer: panorama ? undefined : rotulo(i.parecer ?? i.Parecer),
      };
    }),
  };
}

function fimDoMesCivil(data: string) {
  const dia = new Date(paraISO(data));
  dia.setUTCMonth(dia.getUTCMonth() + 1, 0);
  return dia.toISOString().slice(0, 10);
}

type SessaoResultado = ReturnType<typeof parseSessaoResultado>;
const camposDeTexto = ["ementa", "resultado", "parecer", "identificacao"] as const;
type Campo = typeof camposDeTexto[number];
type TrechoSessao = SessaoResultado & { primeiroItem?: number; totalItens?: number; camposAbreviados?: Campo[] };

// A página com três sessões de dezembro de 2026 ocupa menos de 47.500 caracteres
// com os turnos e encaminhamentos. Reserve margem para o envelope MCP.
export const ORCAMENTO_RESULTADO = 47_500;
const tamanhoSessao = (s: TrechoSessao) => JSON.stringify({ sessoes: [s] }, null, 2).length;

/** Mantém sessões inteiras sempre que couberem. Uma sessão muito longa continua
 * na página seguinte, identificada pelo código e pela posição dos itens. */
export function trechosDaSessao(sessao: SessaoResultado): TrechoSessao[] {
  if (tamanhoSessao(sessao) <= ORCAMENTO_RESULTADO) return [sessao];
  const totalItens = sessao.itens.length;
  const trechos: TrechoSessao[] = [];
  for (let inicio = 0; inicio < totalItens;) {
    const trecho = (fim: number) => ({
      ...sessao, primeiroItem: inicio + 1, totalItens, itens: sessao.itens.slice(inicio, fim),
    });
    let fim = inicio;
    // Mede cada item com o mesmo recuo da saída. A margem inclui os
    // separadores. Evita serializar repetidamente todo o restante da sessão.
    const vazio = trecho(inicio);
    const base = tamanhoSessao(vazio);
    let tamanho = base;
    while (fim < totalItens) {
      tamanho += tamanhoSessao({ ...vazio, itens: [sessao.itens[fim]] }) - base;
      if (tamanho > ORCAMENTO_RESULTADO) break;
      fim++;
    }
    if (fim === inicio) {
      // Um item sozinho maior que a página. Marca cada campo abreviado.
      const parte: TrechoSessao = trecho(inicio + 1);
      const item = { ...parte.itens[0] };
      parte.camposAbreviados = [];
      for (const campo of camposDeTexto) {
        const texto = item[campo];
        if (typeof texto === "string" && texto.length > 1500) {
          parte.camposAbreviados.push(campo);
          item[campo] = texto.slice(0, 1500).replace(/[\uD800-\uDBFF]$/, "") + "… [texto abreviado]";
        }
      }
      parte.itens = [item];
      trechos.push(parte);
      inicio++;
    } else {
      trechos.push(trecho(fim));
      inicio = fim;
    }
  }
  return trechos;
}

export function paginarResultado(todas: SessaoResultado[], escopo: string, limite: number, pagina: number) {
  const filtradas = escopo === "mes" ? todas.filter(s => s.itens.length) : todas;
  const paginas: TrechoSessao[][] = [];
  let tamanho = 0;
  for (const sessao of filtradas.flatMap(trechosDaSessao)) {
    const caracteres = tamanhoSessao(sessao);
    const atual = paginas.at(-1);
    if (!atual || atual.length === limite || tamanho + caracteres > ORCAMENTO_RESULTADO ||
        (sessao.primeiroItem ?? 1) > 1) {
      paginas.push([sessao]);
      tamanho = caracteres;
    } else {
      atual.push(sessao);
      tamanho += caracteres;
    }
  }
  const sessoes = paginas[pagina - 1] ?? [];
  const prox = continuacao(pagina, pagina < paginas.length);
  const abreviados = sessoes.flatMap(s => (s.camposAbreviados ?? []).map(campo =>
    ({ codigoSessao: s.codigoSessao, item: s.primeiroItem!, campo })));
  const aviso = [
    prox.aviso && `Página ${pagina} de ${paginas.length}. ${prox.aviso}`,
    ...abreviados.map(ref => `Há texto abreviado. Para a íntegra, mantenha a data e o escopo, use integra=${JSON.stringify(ref)} e recomece em pagina=1.`),
  ].filter(Boolean).join(" ");
  return {
    total: filtradas.length, count: sessoes.length, unidade: "sessões", totalPaginas: paginas.length, ...prox, sessoes,
    ...(escopo === "mes" && { sessoesSemItensOmitidas: todas.length - filtradas.length }),
    ...(abreviados.length > 0 && { textoAbreviado: true, abreviados }),
    ...(aviso && { aviso }),
  };
}

const consultaIntegra = z.strictObject({
  codigoSessao: z.number().int().positive(), item: z.number().int().positive(), campo: z.enum(camposDeTexto),
});

/** Reabre o campo na projeção original, sem depender de estado da chamada anterior. */
export function textoDoItem(sessoes: SessaoResultado[], integra: z.infer<typeof consultaIntegra>, pagina: number) {
  const candidatas = sessoes.filter(s => s.codigoSessao === integra.codigoSessao);
  if (candidatas.length !== 1) return null;
  const texto = candidatas[0].itens[integra.item - 1]?.[integra.campo];
  if (typeof texto !== "string") return null;
  // Cada unidade pode ocupar seis caracteres no JSON, por exemplo um controle.
  const partes = partesDoTexto(texto, 11_000);
  let atual = partes.next();
  for (let i = 1; i < pagina && !atual.done; i++) atual = partes.next();
  return { integra, ...continuacao(pagina, !atual.done && !partes.next().done), unidade: "unidades UTF-16",
    ...(atual.value ?? { texto: "", inicio: 0, fim: 0, total: texto.length }) };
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

function vetoDoResultado(response: any) {
  return response?.ResultadoVetoItemCN?.Veto ?? response?.Veto;
}

/** Parse a veto list item (legacy PascalCase). */
export function parseVeto(v: any) {
  const mat = v.Materia || {};
  const vetada = v.MateriaVetada || {};
  const tipo = normalizeText(String(v.Total || v.TipoVeto || v.DescricaoTipoVeto || "")).trim();
  return {
    codigo: codigoPositivo(v.Codigo),
    codigoMateriaVeto: codigoPositivo(mat.Codigo),
    identificacao: mat.Sigla && mat.Numero && mat.Ano ? `${mat.Sigla} ${mat.Numero}/${mat.Ano}` : null,
    ementa: mat.Ementa || null,
    emTramitacao: mat.EmTramitacao === "Sim",
    materiaVetada: vetada.Sigla ? {
      codigo: codigoPositivo(vetada.Codigo),
      identificacao: `${vetada.Sigla} ${vetada.Numero}/${vetada.Ano}`,
    } : null,
    // Real fields: Total ("Sim"=veto total / "Nao"=parcial) and DataSobrestacaoPauta
    // (constitutional agenda-obstruction deadline), not TipoVeto/DataLimiteVotacao.
    dataLimiteVotacao: v.DataSobrestacaoPauta || v.DataLimiteVotacao || v.PrazoVotacao || null,
    tipo: tipo === "sim" || tipo === "total" ? "total"
      : tipo === "nao" || tipo === "parcial" ? "parcial" : null,
    assunto: v.Assunto || null,
  };
}

/** Situação de cada dispositivo de veto, contada. `outras` só aparece se a fonte trouxer um rótulo novo. */
export interface ContagemDispositivos {
  rejeitados: number;
  mantidos: number;
  prejudicados: number;
  naoApreciados: number;
  outras?: Record<string, number>;
}

export type DesfechoVeto = "derrubado" | "derrubadoEmParte" | "mantido" | "prejudicado" | "naoApreciado" | "indeterminado";


/**
 * Conta os dispositivos por situação. Rótulos medidos em 01/12/2026 (vetos de 2019, 2022, 2023 e
 * 2025): "Rejeitado", "Mantido", "Prejudicado", "Não Apreciado". Situação ausente ou desconhecida
 * fica em `outras` e impede conclusão sobre o desfecho.
 */
export function contarDispositivos(dispositivos: unknown[]): ContagemDispositivos {
  const c: ContagemDispositivos = { rejeitados: 0, mantidos: 0, prejudicados: 0, naoApreciados: 0 };
  for (const d of dispositivos) {
    const bruto = typeof (d as any)?.Situacao === "string" ? (d as any).Situacao as string : "";
    const s = normalizeText(bruto).trim();
    if (s === "rejeitado") c.rejeitados++;
    else if (s === "mantido") c.mantidos++;
    else if (s === "prejudicado") c.prejudicados++;
    else if (s === "nao apreciado") c.naoApreciados++;
    else {
      const rotulo = bruto.trim() || "(sem situação)";
      const outras = (c.outras ??= Object.create(null));
      outras[rotulo] = (outras[rotulo] ?? 0) + 1;
    }
  }
  return c;
}

/**
 * Desfecho do veto pelos dispositivos JÁ votados: derrubar um dispositivo é derrubar o veto
 * naquele ponto. Um veto parcial com dispositivos derrubados e outros mantidos é
 * `derrubadoEmParte`; dispositivos ainda não apreciados não mudam o desfecho do que foi votado
 * (contam à parte). `prejudicado` só quando nada foi votado e nada falta votar.
 */
export function desfechoDoVeto(c: ContagemDispositivos): DesfechoVeto {
  if (c.outras) return "indeterminado";
  if (c.rejeitados > 0) return c.mantidos > 0 ? "derrubadoEmParte" : "derrubado";
  if (c.mantidos > 0) return "mantido";
  if (c.prejudicados > 0 && c.naoApreciados === 0) return "prejudicado";
  return "naoApreciado";
}

/** O que a apuração guarda do resultado de um veto: contagem e a última sessão com votação. */
export function enxugarResultadoVeto(resposta: unknown, codigoVeto?: number): { dispositivos: ContagemDispositivos; ultimaSessao: string | null } {
  // Caminho explícito: `stripWrapper` desembrulharia chaves únicas até dentro do dispositivo de
  // um veto total (Veto > Dispositivos > Dispositivo, cada um com uma chave só).
  const vazio = resposta && typeof resposta === "object" && !Array.isArray(resposta) && Object.keys(resposta).length === 0;
  if (!vazio && codigoVeto !== undefined) {
    const veto = vetoDoResultado(resposta);
    if (codigoPositivo(veto?.Codigo) !== codigoVeto) {
      throw new RootNotFoundError("resultado do veto", "Código ausente ou divergente no resultado do veto da fonte oficial.");
    }
  }
  const lista = vazio ? [] : colecaoOficial(resposta,
    ["ResultadoVetoItemCN.Veto.Dispositivos.Dispositivo", "Veto.Dispositivos.Dispositivo"], "dispositivos do veto");
  const datas = lista.map((d: any) => d?.DataSessao).filter((x: unknown): x is string => typeof x === "string" && x.length > 0).sort();
  return { dispositivos: contarDispositivos(lista), ultimaSessao: datas.at(-1) ?? null };
}

export interface VetoApurado {
  codigo: number | null;
  identificacao: string | null;
  materiaVetada: string | null;
  tipo: string | null;
  assunto: string | null;
  emTramitacao: boolean;
  desfecho: DesfechoVeto;
  dispositivos: ContagemDispositivos;
  ultimaSessao: string | null;
}

/** As relações aritméticas não são verificáveis só pelo esquema de tipos. */
export function conferirTotaisVetos(t: ReturnType<typeof apurarVetos>, apurados: number) {
  const { vetosTotais, vetosParciais, dispositivosVetosParciais, vetosSemTipo, unidadesApuracao } = t;
  const unidades = vetosTotais + dispositivosVetosParciais;
  const contagens = [apurados, vetosTotais, vetosParciais, dispositivosVetosParciais, vetosSemTipo, unidades, t.dispositivos.total,
    ...Object.values(t.desfechos)];
  if (!contagens.every(n => Number.isSafeInteger(n) && n >= 0) ||
      vetosTotais + vetosParciais + vetosSemTipo !== apurados ||
      dispositivosVetosParciais > t.dispositivos.total ||
      (!vetosParciais && dispositivosVetosParciais > 0) ||
      Object.values(t.desfechos).reduce((s, n) => s + n, 0) !== apurados ||
      unidadesApuracao !== (vetosSemTipo ? null : unidades)) {
    throw new Error("Contagens incompatíveis na apuração de vetos.");
  }
}

/** Totais do ano: vetos por desfecho e dispositivos por situação, sobre os vetos lidos. */
export function apurarVetos(vetos: VetoApurado[]) {
  const desfechos: Record<DesfechoVeto, number> = {
    derrubado: 0, derrubadoEmParte: 0, mantido: 0, prejudicado: 0, naoApreciado: 0, indeterminado: 0,
  };
  const dispositivos = { total: 0, rejeitados: 0, mantidos: 0, prejudicados: 0, naoApreciados: 0 };
  let comDispositivosNaoApreciados = 0;
  let vetosTotais = 0, vetosParciais = 0, dispositivosVetosParciais = 0, vetosSemTipo = 0;
  for (const v of vetos) {
    desfechos[v.desfecho]++;
    const d = v.dispositivos;
    dispositivos.rejeitados += d.rejeitados;
    dispositivos.mantidos += d.mantidos;
    dispositivos.prejudicados += d.prejudicados;
    dispositivos.naoApreciados += d.naoApreciados;
    const quantidade = d.rejeitados + d.mantidos + d.prejudicados + d.naoApreciados
      + Object.values(d.outras ?? {}).reduce((s, n) => s + n, 0);
    dispositivos.total += quantidade;
    if (v.tipo === "total") vetosTotais++;
    else if (v.tipo === "parcial") {
      vetosParciais++;
      dispositivosVetosParciais += quantidade;
    } else vetosSemTipo++;
    if (d.naoApreciados > 0 && v.desfecho !== "naoApreciado") comDispositivosNaoApreciados++;
  }
  return {
    desfechos, comDispositivosNaoApreciados, dispositivos,
    vetosTotais, vetosParciais, dispositivosVetosParciais, vetosSemTipo,
    unidadesApuracao: vetosSemTipo ? null : vetosTotais + dispositivosVetosParciais,
    criterioContagem: "Entre os vetos apurados, cada veto total vale uma unidade e cada dispositivo de veto parcial vale uma. " +
      "dispositivos.total conta os registros publicados de todos os tipos. Se totaisCompletos=false, os valores são parciais.",
  };
}

/** Descreve a cobertura e as unidades uma vez por ano, nunca por página. */
function sinteseApuracao(t: ReturnType<typeof apurarVetos>, ano: number, lidos: number, total: number) {
  const { vetosTotais, vetosParciais, vetosSemTipo, dispositivosVetosParciais, unidadesApuracao } = t;
  const cobertura = lidos === total ? `${lidos} ${lidos === 1 ? "veto" : "vetos"} em ${ano}`
    : `Leitura incompleta de ${ano}. Apuração de ${lidos} de ${total} vetos`;
  const tipos = `${vetosTotais} ${vetosTotais === 1 ? "total" : "totais"} e ${vetosParciais} ${vetosParciais === 1 ? "parcial" : "parciais"}`;
  const parciais = vetosParciais === 1 ? "O veto parcial abrange" : "Os vetos parciais abrangem";
  const unidades = unidadesApuracao === null ? "Quantidade de unidades de apuração indeterminada."
    : `${vetosTotais} + ${dispositivosVetosParciais} = ${unidadesApuracao} ${unidadesApuracao === 1 ? "unidade" : "unidades"} de apuração.`;
  return `${cobertura}, sendo ${tipos}${vetosSemTipo ? ` e ${vetosSemTipo} sem tipo identificado` : ""}. ` +
    `${parciais} ${dispositivosVetosParciais} ${dispositivosVetosParciais === 1 ? "dispositivo" : "dispositivos"}. ${unidades}`;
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

/**
 * F08 da varredura de lacunas (01/12/2026): "quantos vetos de um ano foram derrubados" pedia a
 * lista do ano e mais uma chamada por veto (49 a 65 por ano), somadas à mão pelo modelo. Aqui o
 * servidor lê o resultado de cada veto (4 por vez, dentro do balde global: medido 65 vetos em
 * 8,5 s a 8 pedidos/s, sem recusa da fonte), guarda só a contagem por situação e classifica.
 * Veto cujo resultado não pôde ser lido sai em `naoLidos` e os totais avisam que estão incompletos.
 */
async function apuracaoDoAno(ano: number, limite: number, pagina: number, baseUrl: string) {
  const pathLista = `/materia/vetos/${ano}`;
  const { value: lista, fetchedAt: listaEm } = await lerVetos(pathLista, baseUrl);
  const comCodigo = lista.filter((v): v is typeof v & { codigo: number } => v.codigo != null);
  const { lidas, falhas } = await lerFatias(comCodigo, async (v) => {
    const path = `/plenario/resultado/veto/${v.codigo}`;
    const { value, fetchedAt } = await cachedFetchWithMeta(
      "senado_resultado_veto_enxuto", { baseUrl, codigo: v.codigo, formato: 3 }, CACHE_STATIC,
      async () => enxugarResultadoVeto(await upstreamFetch(path, {}, baseUrl), v.codigo),
    );
    return { ...value, fetchedAt: fetchedAt as string | null };
  });
  if (comCodigo.length > 0 && lidas.length === 0) throw falhas[0].erro;
  const porCodigo = new Map(lidas.map((l) => [l.fatia.codigo, l.valor]));
  const apurados: VetoApurado[] = comCodigo.flatMap((v) => {
    const r = porCodigo.get(v.codigo);
    if (!r) return [];
    return [{
      codigo: v.codigo,
      urlResultado: `${baseUrl.replace(/\/$/, "")}/plenario/resultado/veto/${v.codigo}.json`,
      identificacao: v.identificacao,
      materiaVetada: v.materiaVetada?.identificacao ?? null,
      tipo: v.tipo,
      assunto: v.assunto,
      emTramitacao: v.emTramitacao,
      desfecho: desfechoDoVeto(r.dispositivos),
      dispositivos: r.dispositivos,
      ultimaSessao: r.ultimaSessao,
    }];
  });
  const naoLidos = [
    ...falhas.map((f) => f.fatia.identificacao ?? String(f.fatia.codigo)),
    ...lista.filter((v) => v.codigo == null).map((v) => v.identificacao ?? "(veto sem código)"),
  ];
  const totais = apurarVetos(apurados);
  conferirTotaisVetos(totais, apurados.length);
  const { itens: vetos, aviso: avisoDaPagina, ...cabecalho } = paginar(apurados, limite, pagina, "vetos");
  const prox = continuacao(pagina, pagina * limite < apurados.length);
  const avisos = [
    apurados.length > limite ? "Os totais abrangem todas as páginas da apuração. Cite-os uma só vez." : "",
    naoLidos.length
      ? `ATENÇÃO: o resultado de ${naoLidos.length} de ${lista.length} vetos não pôde ser lido agora (${naoLidos.join(", ")}); os totais estão INCOMPLETOS. Repita a consulta. Se a cobertura mudar, reinicie na primeira página.`
      : "",
    totais.vetosSemTipo
      ? "Há veto sem tipo identificado. As contagens por tipo incluem só os identificados e unidadesApuracao é desconhecido."
      : "",
    totais.desfechos.indeterminado
      ? `Desfecho indeterminado em ${totais.desfechos.indeterminado} veto(s) por situação ausente ou desconhecida. Confira dispositivos.outras nos vetos das páginas da apuração.`
      : "",
    avisoDaPagina ?? "",
  ].filter(Boolean).join(" ");
  const prov = provenanceFor("SENADO_LEGIS", baseUrl, pathLista + ".json", {
    dataset_id: `vetos de ${ano} (${pathLista}) e o resultado de cada um`,
    reference_period: String(ano),
    retrieved_at: maisAntigo([listaEm as string, ...lidas.flatMap((l) => (l.valor.fetchedAt ? [l.valor.fetchedAt] : []))]),
  });
  return resultWithProvenance({
    ano,
    modo: "apuracao",
    totalVetos: lista.length,
    vetosApurados: apurados.length,
    totaisCompletos: naoLidos.length === 0,
    sinteseApuracao: sinteseApuracao(totais, ano, apurados.length, lista.length),
    limite, totalPaginas: Math.ceil(apurados.length / limite),
    ...prox,
    argumentosProximaPagina: prox.temMais ? { ano, apuracao: true, limite, pagina: prox.proximaPagina } : null,
    ...totais,
    ...(naoLidos.length ? { naoLidos } : {}),
    ...(avisos ? { aviso: avisos } : {}),
    ...cabecalho,
    vetos,
  }, derivado(prov, NOTA_DERIVACAO_APURACAO_VETOS));
}

/** O invólucro de matéria tem a mesma coleção da rota por veto.
 * A resposta nominal de dispositivo, por sua vez, é uma votação por Casa. */
function validarConsultaVeto(bruto: any, tipo: string, codigo: number) {
  if (tipo === "veto") {
    enxugarResultadoVeto(bruto, codigo);
    return bruto;
  }
  if (bruto && typeof bruto === "object" && !Array.isArray(bruto) && Object.keys(bruto).length === 0) return bruto;
  if (tipo === "dispositivo" && bruto?.ResultadoVetoDispositivoCN) {
    lerVotacaoDispositivo(bruto);
    return bruto;
  }
  const resposta = tipo === "materia" && bruto?.ResultadoVetoMateriaCN
    ? { ResultadoVetoItemCN: bruto.ResultadoVetoMateriaCN } : bruto;
  const veto = resposta?.ResultadoVetoItemCN?.Veto ?? resposta?.Veto;
  if (!codigoPositivo(veto?.Codigo)) throw new RootNotFoundError("código do veto");
  enxugarResultadoVeto(resposta);
  const corresponde = tipo === "materia" ? codigoPositivo(veto.Materia?.Codigo) === codigo
    : ensureArray(veto.Dispositivos.Dispositivo).some((d: any) => codigoPositivo(d.Codigo) === codigo);
  if (!corresponde) throw new RootNotFoundError("vínculo com o veto");
  return resposta;
}

/** Mantém a identificação, os links e os demais campos originais em cada página. */
export function paginaDoVeto(response: any, pagina: number, limite: number) {
  const resultado = stripWrapper(response);
  const veto = vetoDoResultado(response);
  const lista = ensureArray(veto?.Dispositivos?.Dispositivo);
  // A validação do invólucro já ocorreu em enxugarResultadoVeto. Preserve o
  // formato original (inclusive dispositivo único como objeto) se couber.
  const comLista = (itens: unknown[]) => {
    if (!veto) return resultado;
    const parcial = { ...veto, Dispositivos: { ...veto.Dispositivos, Dispositivo: itens } };
    if (resultado.Veto) return { ...resultado, Veto: parcial };
    if (resultado.Dispositivo) return { ...resultado, Dispositivo: itens };
    return parcial;
  };
  const cabecalho = JSON.stringify(comLista([]), null, 2).length;
  if (cabecalho > 32_000) {
    // O próprio cabeçalho é grande demais. A unidade passa a ser o resultado
    // inteiro, transmitido como JSON reconstituível.
    const { itens, ...campos } = paginarPorTamanho([resultado], 1, pagina, "resultados", "", 32_000);
    return { ...campos, resultado: itens[0] ?? null };
  }
  // Cada linha indentada do dispositivo ganha no máximo mais quatro espaços
  // nos níveis de resultado.Veto.Dispositivos. Reserve também o cabeçalho.
  const teto = Math.floor((64_000 - cabecalho) / 2);
  const { itens, ...campos } = paginarPorTamanho(lista, limite, pagina, "dispositivos", "", teto);
  return { ...campos, resultado: pagina === 1 && !campos.temMais && !campos.fragmento ? resultado : comLista(itens) };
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
      limite: z.number().int().min(1).max(15).optional().default(10).describe("Máximo de sessões por página, sujeito ao tamanho da resposta (padrão 10, máx. 15)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página de sessões (padrão 1)"),
    },
    async (params) => {
      try {
        const escopo = params.escopo ?? "dia";
        if (params.dataFim && escopo !== "cn") {
          return toolError("Informe dataFim apenas com escopo=cn.", "contrato");
        }
        const dia = params.data ?? paraCompacta(hojeEmBrasilia());
        const invalida = recusarDataInvalida(dia, params.dataFim);
        if (invalida) return invalida;
        const data = escopo === "mes" ? dia.slice(0, 6) + "01" : dia;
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
        const sessoes = sessoesDaAgenda(response).map(parseSessaoAgenda);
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
    "Para o balanço mensal use escopo=mes e panorama=true. mesCivil delimita o calendário, porCasa conta sessões com itens, sem comissões. Leia todas as páginas. Confira casasDecisoras quando houver prova textual. Resultado das sessões plenárias numa data: itens de pauta apreciados, pareceres e resultados. Retorna `{ data, escopo, total, count, pagina, aviso?, sessoes }` — `total` conta as sessões após o filtro e `count` as da página. Com `escopo=mes` use qualquer data do mês civil, por exemplo {\"escopo\":\"mes\",\"data\":\"20261202\"} para dezembro inteiro. Omite sessões sem itens e informa `sessoesSemItensOmitidas`. Distinga sessões do Senado (SF) e conjuntas (CN) por `casa`. Use `argumentosProximaPagina` até null. Se interromper, declare quantas páginas leu de `totalPaginas`. Conte cada sessão uma vez. Sessões muito longas continuam com `primeiroItem` e `totalItens`. Um texto excepcionalmente longo pode vir marcado como abreviado. Cada sessão traz `codigoSessao`, `numeroSessao` (null sem número válido na fonte), `data`, `hora`, `tipo`, `casa` e `itens` (`codigoMateria`, `identificacao`, `ementa`, `resultado`, `parecer` — `resultado`/`parecer` podem vir `null` em itens ainda não deliberados). O texto de `resultado` é a referência. Ao resumir, inclua o último turno e o destino. Confira `sinteseTurnos`, `turnos` (placar nominal ou null) e `encaminhamento` quando explícitos. Campos ausentes não comprovam ausência de votação. Sem sessão na data, `total` é 0 e `sessoes` vem vazio. `escopo`: sf (Senado), cn (Congresso) ou mes (resumo do mês). Para a pauta prévia use `senado_agenda_plenario`." +
      (server.toolProfile === "openai-app" ? " A orientação de bancada exige o perfil completo."
        : " Para orientação de bancada use `senado_orientacao_bancada`."),
    {
      data: z.string().regex(/^\d{8}$/).describe("Data da sessão (YYYYMMDD); para escopo=mes, qualquer dia do mês"),
      escopo: z.enum(["sf", "cn", "mes"]).optional().default("sf").describe("sf = Senado no dia; cn = Congresso no dia; mes = mês civil da data, com sessões do Senado (SF) e conjuntas (CN) disponíveis"),
      limite: z.number().int().min(1).max(15).optional().default(10).describe("Máximo de sessões por página, sujeito ao tamanho da resposta (padrão 10, máx. 15)"),
      panorama: z.boolean().optional().describe("Para o mês, use true. Preserva resultados e omite ementas e pareceres. Não combine com integra."),
      integra: consultaIntegra.optional().describe("Omita na leitura comum. Se textoAbreviado, copie um objeto de abreviados, recomece em pagina=1 e concatene texto em ordem até temMais=false."),
      pagina: z.number().int().min(1).optional().default(1).describe("Página de sessões (padrão 1). Siga proximaPagina com o mesmo limite até null, mesmo se count=total. Conte cada sessão uma vez."),
    },
    async (params) => {
      try {
        const escopo = params.escopo ?? "sf";
        const invalida = recusarDataInvalida(params.data);
        if (invalida) return invalida;
        const data = escopo === "mes" ? params.data.slice(0, 6) + "01" : params.data;
        if (params.panorama && (escopo !== "mes" || params.integra))
          return toolError("O panorama exige escopo=mes. Omita o campo integra.", "contrato");
        const path = escopo === "cn"
          ? `/plenario/resultado/cn/${data}`
          : escopo === "mes"
            ? `/plenario/resultado/mes/${data}`
            : `/plenario/resultado/${data}`;
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_resultado_plenario", { path }, CACHE_ON_DEMAND,
          () => upstreamFetch(path, {}, baseUrl),
        );
        const sessoes = extractSessoesResultado(response).map(s => projetarSessao(s, params.panorama === true, !!params.integra));
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          reference_period: escopo === "mes" ? carimboDoMes(data) : carimboDoDia(data),
          retrieved_at: fetchedAt,
        });
        if (params.integra) {
          const parte = textoDoItem(sessoes, params.integra, params.pagina ?? 1);
          if (!parte) return toolError("Referência de texto não encontrada ou ambígua. Confira a data, a sessão, a posição e o campo.", "nao_encontrado");
          return resultWithProvenance({ data, escopo, ...parte,
            argumentosProximaPagina: parte.temMais ? { ...params, pagina: parte.proximaPagina } : null,
          }, prov);
        }
        const porCasa: Record<string, number> = {};
        if (escopo === "mes") for (const s of sessoes) {
          if (!s.itens.length) continue;
          const chave = s.casa === "SF" || s.casa === "CN" ? s.casa : "outraOuDesconhecida";
          porCasa[chave] = (porCasa[chave] ?? 0) + 1;
        }
        const pagina = paginarResultado(sessoes, escopo, params.limite ?? 10, params.pagina ?? 1);
        const notas = [
          escopo === "mes" && "O servidor contou e omitiu as sessões sem itens na resposta mensal.",
          pagina.sessoes.some(s => s.itens.some(i => i.turnos || i.encaminhamento || i.casasDecisoras)) &&
            "Casas, turnos, placares e encaminhamento são extraídos de trechos explícitos do resultado publicado.",
        ].filter(Boolean).join(" ");
        return resultWithProvenance({
          data, escopo,
          ...(escopo === "mes" && { mesCivil: {
            inicio: paraISO(data), fim: fimDoMesCivil(data),
            referencia: hojeEmBrasilia(), porCasa,
          } }),
          ...(params.panorama && { panorama: true, camposOmitidos: ["ementa", "parecer"] }),
          ...pagina,
          argumentosProximaPagina: pagina.temMais
            ? { data: params.data, escopo, ...(params.panorama && { panorama: true }), limite: params.limite ?? 10, pagina: pagina.proximaPagina } : null,
        }, notas ? derivado(prov, notas) : prov);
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
        if (params.data && (params.dataInicio || params.dataFim)) {
          return toolError("Informe data ou o par dataInicio e dataFim, sem combinar dia e intervalo.", "contrato");
        }
        const invalida = recusarDataInvalida(params.data, params.dataInicio, params.dataFim);
        if (invalida) return invalida;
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
        const votacoes = colecaoOficial(response, ["votacoes", ""], "orientação de bancada").map(parseOrientacaoVotacao);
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
    'Para listar, use {"ano":2019} ou {"status":"encerrados"}. Para um veto, copie codigo do item cujo campo identificacao corresponde ao VET desejado. ' +
    'Exemplo para VET 60/2019 em senado_resultado_veto com {"codigo":12985,"tipo":"veto","limite":80}. ' +
    'Na lista, limite padrão 50, máximo 80. count conta os vetos da página, total conta os disponíveis em todas. Siga argumentosProximaPagina até null. ' +
    'Cada veto inclui codigo, identificacao, tipo, assunto, emTramitacao e materiaVetada. A lista simples inclui codigoMateriaVeto (da matéria VET), ementa e dataLimiteVotacao (sobrestamento de pauta). ' +
    'Para o balanço anual, use {"ano":2019,"apuracao":true}. O ano é o do veto. A apuração lê cada resultado, com urlResultado, desfecho, dispositivos por situação e ultimaSessao. ' +
    'Confira totaisCompletos e naoLidos. Cite sinteseApuracao uma vez, pois os totais se repetem nas páginas. totalVetos conta a lista anual, vetosApurados conta os lidos. ' +
    'Separe vetosTotais e vetosParciais da contagem de dispositivosVetosParciais. unidadesApuracao soma vetosTotais e dispositivosVetosParciais, ou é null se houver vetosSemTipo. ' +
    'desfechos considera os dispositivos já votados. Parte derrubada e parte mantida dá derrubadoEmParte. Confira comDispositivosNaoApreciados e os casos de desfecho indeterminado.',
    {
      ano: z.number().int().min(1990).max(2100).optional().describe("Vetos do ano informado"),
      status: z.enum(["tramitando", "antes-rcn", "encerrados"]).optional().describe("tramitando = pós-RCN 1/2013 em tramitação (padrão); antes-rcn = anteriores à RCN; encerrados = tramitação encerrada"),
      limite: z.number().int().min(1).max(80).optional().default(50).describe("Máximo de vetos por página (padrão 50, máx. 80)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
      apuracao: z.boolean().optional().describe("Com `ano`: lê o resultado de cada veto do ano e devolve quantos foram derrubados, derrubados em parte, mantidos, prejudicados ou não apreciados, mais a contagem de dispositivos, numa só chamada"),
    },
    async (params) => {
      try {
        if (params.ano && params.status) {
          return toolError("Escolha ano ou status. A consulta anual inclui todas as situações e não aceita o filtro status.",
            "contrato", false, 'Envie apenas {"ano":2019} ou {"status":"encerrados"}. Para apurar o ano, use {"ano":2019,"apuracao":true}.');
        }
        if (params.apuracao) {
          if (!params.ano) {
            return toolError("A apuração (`apuracao: true`) é feita por ano: informe `ano`.", "contrato", false, "Use {\"ano\":2019,\"apuracao\":true} sem status.");
          }
          return await apuracaoDoAno(params.ano, params.limite ?? 50, params.pagina ?? 1, baseUrl);
        }
        const path = params.ano
          ? `/materia/vetos/${params.ano}`
          : params.status === "antes-rcn"
            ? "/materia/vetos/antesrcn"
            : params.status === "encerrados"
              ? "/materia/vetos/encerrados"
              : "/materia/vetos/aposrcn";
        const { value: todos, fetchedAt } = await lerVetos(path, baseUrl);
        const limite = params.limite ?? 50;
        const { itens: vetos, ...pagina } = paginar(todos, limite, params.pagina ?? 1, "vetos");
        const prox = continuacao(pagina.pagina, pagina.pagina * limite < pagina.total);
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path, {
          reference_period: params.ano ? String(params.ano) : undefined,
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          ...pagina,
          limite, totalPaginas: Math.ceil(pagina.total / limite),
          temMais: prox.temMais, proximaPagina: prox.proximaPagina,
          argumentosProximaPagina: prox.temMais ? { ...params, limite, pagina: prox.proximaPagina } : null,
          vetos,
        }, prov);
      } catch (e) {
        if (e instanceof RootNotFoundError) return toolError(e.message, "fonte");
        return errorFrom(e, "Erro ao listar vetos");
      }
    },
  );

  // F5. senado_resultado_veto
  server.tool(
    "senado_resultado_veto",
    'Consulte um veto pelo código interno de senado_vetos ou pelo par numero e ano. Para VET 60/2019, use {"codigo":12985} ou {"numero":60,"ano":2019}. ' +
    'O par requer uma correspondência única na lista anual. Se enviar codigo junto, precisa coincidir. Confira identificacao no retorno. ' +
    'resultado traz o objeto da fonte sem invólucros, situação de cada dispositivo e links para PDFs nominais quando publicados. Não deduza o placar dos dispositivos. ' +
    'Para tipo=materia use codigoMateriaVeto, não o código em materiaVetada. Para tipo=dispositivo use o Codigo do dispositivo. ' +
    'Na votação nominal, reúna resultado.Votacao por Casa. Confira unidadeResultado e ParteVetada. Registros incluem outros tipos além de Sim e Não. ' +
    'Objeto vazio indica ausência de resultado publicado. total conta a unidade indicada, normalmente dispositivos, e count conta os da página. ' +
    'O tamanho da resposta pode encurtar uma página. Siga argumentosProximaPagina até null. Para listar ou apurar o ano use senado_vetos.',
    {
      pagina: z.number().int().positive().default(1).describe("Página de registros, a partir de 1"),
      limite: z.number().int().min(1).max(100).default(100).describe("Até 100 registros por página. Mantenha o limite na continuação."),
      codigo: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).optional().describe("Código interno conforme tipo. Para VET 60/2019 o código é 12985. Envie numero e ano se conhecer apenas a identificação pública."),
      numero: z.number().int().positive().optional().describe("Número público do VET com ano, por exemplo 60 para VET 60/2019. Apenas tipo=veto."),
      ano: z.number().int().min(1990).max(2100).optional().describe("Ano do VET junto com numero, por exemplo 2019."),
      tipo: z.enum(["veto", "materia", "dispositivo"]).optional().default("veto").describe("Define a chave em codigo. Para materia use codigoMateriaVeto da lista simples. Para dispositivo use o Codigo do dispositivo."),
    },
    async (params) => {
      const { numero, ano, tipo = "veto", pagina, limite } = params;
      const dica = tipo === "materia"
        ? "Use o codigoMateriaVeto da lista simples de senado_vetos. O campo materiaVetada identifica o projeto."
        : tipo === "dispositivo"
          ? "Use o Codigo do dispositivo em Dispositivos.Dispositivo do resultado por veto ou matéria."
          : 'Confira codigo e identificacao em senado_vetos. Para VET 60/2019, use {"codigo":12985} ou {"numero":60,"ano":2019}.';
      try {
        let codigo = params.codigo;
        let identificacao: string | null = null;
        let fonteLista: FieldSource | undefined;
        if (numero !== undefined || ano !== undefined) {
          if (tipo !== "veto" || numero === undefined || ano === undefined) {
            return toolError("Informe numero e ano juntos apenas para tipo=veto.", "contrato", false, dica);
          }
          // A lista anual completa é uma só leitura, compartilhada com senado_vetos.
          const pathLista = `/materia/vetos/${ano}`;
          const lista = await lerVetos(pathLista, baseUrl);
          identificacao = `VET ${numero}/${ano}`;
          const candidatos = lista.value.filter(v => v.identificacao === identificacao);
          if (!candidatos.length) {
            return toolError("Identificação do veto não encontrada na lista do ano informado.", "nao_encontrado", false, dica);
          }
          if (candidatos.length !== 1 || candidatos[0].codigo === null) {
            return toolError("Resultado indisponível. A fonte não fornece um código inequívoco para esse veto.", "fonte", false, dica);
          }
          if (codigo !== undefined && candidatos[0].codigo !== codigo) {
            return toolError("Conflito entre codigo e o par numero e ano do veto. Informe uma única identificação ou confira as duas.", "contrato", false, dica);
          }
          codigo = candidatos[0].codigo;
          fonteLista = {
            fields: ["codigo", "identificacao"], source_url: baseUrl.replace(/\/$/, "") + pathLista + ".json",
            ...leituraDoCache(lista),
          };
        }
        if (codigo === undefined) {
          return toolError("Informe codigo ou o par numero e ano do veto.", "contrato", false, dica);
        }
        const path = tipo === "veto" ? `/plenario/resultado/veto/${codigo}` : `/plenario/resultado/veto/${tipo}/${codigo}`;
        const { value, fetchedAt } = await cachedFetchWithMeta(
          "senado_resultado_veto", { baseUrl, path, identificacao, formato: 4 }, CACHE_ON_DEMAND,
          async () => {
            const bruto = validarConsultaVeto(await upstreamFetch(path, {}, baseUrl), tipo, codigo);
            const veto = vetoDoResultado(bruto);
            const publicada = veto ? parseVeto(veto).identificacao : null;
            if (veto && identificacao && publicada !== identificacao) {
              throw new RootNotFoundError("resultado do veto", "Identificação ausente ou divergente entre lista e resultado do veto da fonte oficial.");
            }
            return { bruto, publicada };
          },
        );
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path + ".json", {
          dataset_id: `${tipo}=${codigo}`, retrieved_at: fetchedAt,
          field_sources: fonteLista ? [fonteLista] : undefined,
        });
        const parte = value.bruto?.ResultadoVetoDispositivoCN
          ? paginaDispositivo(value.bruto, pagina, limite)
          : paginaDoVeto(value.bruto, pagina, limite);
        return resultWithProvenance({
          codigo, tipo, identificacao: value.publicada ?? identificacao, limite, ...parte,
          // Fixar o código na continuação permite detectar uma troca de correspondência na lista.
          argumentosProximaPagina: parte.temMais ? { ...params, codigo, pagina: parte.proximaPagina } : null,
        }, prov);
      } catch (e) {
        if (e instanceof RootNotFoundError) return toolError(e.message, "fonte", false, dica);
        return errorFrom(e, "Erro ao obter resultado do veto", "", e instanceof UpstreamError && [400, 404].includes(e.status) ? dica : undefined);
      }
    },
  );

  // F6. senado_encontro_plenario
  server.tool(
    "senado_encontro_plenario",
    "Detalhes de um encontro legislativo (sessão de plenário). Retorna `{ codigo, secao, encontro }`, onde `encontro` é o objeto bruto da API (ou array, quando o upstream traz vários) cujos campos variam conforme a `secao` escolhida: `detalhes` (padrão) traz dados gerais da sessão (tipo, data, situação, presença); `pauta` traz as matérias previstas em `encontro.itensPauta.itemPauta`. `total` conta envelopes e `totalItensPauta` conta itens da pauta inteira, ou null se a coleção não puder ser identificada. `resultado` traz os itens apreciados e seus resultados; `resumo` traz uma síntese. O tamanho pode dividir o encontro. Siga proximaPagina até null. Reúna oradores.orador por trecho.inicio, contando a pauta repetida uma única vez. Inscrição não comprova uso da palavra. Se houver fragmento, concatene fragmento.texto em ordem e leia o JSON. Os usos da palavra (quem falou) são omitidos em todas as seções — vêm contados em `usosDaPalavraOmitidos`, com `aviso`, e a lista paginada de discursos está disponível no perfil completo. `encontro` pode vir vazio se a seção não tiver dados, e a chamada retorna erro se o `codigo` não existir. Obtenha o `codigo` via `senado_agenda_plenario` ou `senado_resultado_plenario`.",
    {
      codigo: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).describe("Código do encontro/sessão"),
      pagina: z.number().int().positive().default(1).describe("Página do encontro a partir de 1"),
      secao: z.enum(["detalhes", "pauta", "resultado", "resumo"]).optional().default("detalhes").describe("Qual seção do encontro consultar"),
    },
    async (params) => {
      try {
        const secao = params.secao ?? "detalhes";
        const path = secao === "detalhes"
          ? `/plenario/encontro/${params.codigo}`
          : `/plenario/encontro/${params.codigo}/${secao}`;
        const { value: { lista, usosDaPalavraOmitidos }, fetchedAt } = await cachedFetchWithMeta(
          "senado_encontro_plenario", { baseUrl, path, formato: 4 }, CACHE_ON_DEMAND,
          async () => {
            const dados = await upstreamFetch(path, {}, baseUrl);
            // Alguns usos da palavra aparecem só em encontroRealizado. Conte os
            // códigos distintos antes de descartar o bloco e preserve os dados da realização.
            const { podado, codigos } = podarUsosPalavra(lerEncontros(dados, secao, params.codigo));
            const lista = (podado as Record<string, unknown>[]).map(({ encontroRealizado, ...resto }) => {
              if (!encontroRealizado || typeof encontroRealizado !== "object") return resto;
              // A segunda representação da pauta é volumosa. O número e os eventos
              // da sessão realizada só aparecem neste bloco.
              const campos = ["codigoEncontroLegislativo", "numEncontro", "dthTerminoPrevista",
                "codigoEventoInicio", "eventoInicio", "codigoEventoTermino", "eventoTermino", "quantidadesParlamentar"];
              const metadados = Object.entries(encontroRealizado).filter(([chave]) => campos.includes(chave));
              return metadados.length ? { ...resto, encontroRealizado: Object.fromEntries(metadados) } : resto;
            });
            return { lista, usosDaPalavraOmitidos: codigos.size };
          },
        );
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, path + ".json", {
          dataset_id: `encontro=${params.codigo}; secao=${secao}`, retrieved_at: fetchedAt,
        });
        const quantidade = secao === "pauta" ? totalItensPauta(lista) : undefined;
        const parte = paginaEncontro(lista.length === 1 ? lista[0] : lista, params.pagina);
        const nota = usosDaPalavraOmitidos === 0 ? undefined :
          `${usosDaPalavraOmitidos} usos da palavra (quem falou e o resumo) foram omitidos. ` +
          (server.toolProfile === "openai-app"
            ? "Consulte senado_notas_taquigraficas com tipo=sessao e id igual ao código da sessão, se houver notas disponíveis. A lista de discursos exige o perfil completo."
            : "Liste-os em senado_discursos_plenario com a data da sessão. Para o texto integral, use senado_discurso_texto.");
        const aviso = [nota, parte.aviso].filter(Boolean).join(" ");
        return resultWithProvenance({
          codigo: params.codigo, secao, ...parte,
          argumentosProximaPagina: parte.temMais ? { ...params, pagina: parte.proximaPagina } : null,
          ...(secao === "pauta" && { totalItensPauta: quantidade }),
          ...(usosDaPalavraOmitidos > 0 && { usosDaPalavraOmitidos }),
          ...(aviso && { aviso }),
        }, quantidade == null ? prov : derivado(prov, "Itens da pauta contados antes de paginar o encontro."));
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
        let linhas = tabelaPlenario(response, params.tabela);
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
