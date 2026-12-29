/**
 * D3 — o servidor lê a camada 3 (as tabelas publicadas do dataset 3.0.0, projetadas no D1 pelo job das
 * observações; nomes em `camada3-tabelas.ts`). Decisões do dono de 22/11/2026 (ROADMAP, item D3):
 *
 *   1. as ferramentas consultam a cópia no D1 por SQL;
 *   2. as séries no tempo entram no `obter_ideia` (apoios, situação) e no `obter_consulta` (votos SIM/NÃO),
 *      só os pontos de mudança, com teto e aviso de corte — nenhuma ferramenta nova;
 *   3. SEMPRE as tabelas novas (MCP = dataset em todo item): o corpus só responde por item que ainda não
 *      entrou na camada 3, com a origem marcada; toda resposta diz de onde e de quando veio cada bloco
 *      (`origem<Bloco>` / `coletadoEm<Bloco>`, os mesmos nomes do dicionário).
 *
 * Tudo aqui devolve `null` quando a camada 3 não está no banco (tabela ainda não criada, cópia vazia,
 * D1 ausente no canal stdio): quem chama cai no caminho de antes (corpus / leitura ao vivo). Situação e contagens ausentes permanecem nulas.
 *
 * As funções de mapeamento são puras e exportadas para os testes; as de leitura só montam SQL estático
 * com parâmetros ligados (`?`).
 */

import { avisarFalhaDoD1, lerD1ComRetentativa, readCurrentItem } from "./store.js";
import { ordenarIdeias, type IdeiaDaLista, type OrdemIdeias } from "./ordem-ideias.js";
import { tabelaC3, TABELA_CONTROLE_C3 } from "./camada3-tabelas.js";
import {
  comPercentuaisDeUmaCasa,
  compararContagem,
  type ConsultaResumo,
  type ConsultaVotoResumo,
  type EventoResumo,
  type IdeiaResumo,
  type VotosPorUf,
} from "./ecidadania.js";
import { isoDeDataExtenso, type Acontecimento, type IdeiaDetalhe, type ProposicaoDaIdeia, type TipoAcontecimento } from "./ideia-detalhe.js";

// ── Tipos das linhas (colunas do dicionário 3.0.0) ────────────────────────────────────────────────

type Txt = string | null;
type Num = number | null;

export interface OrigensDoBloco {
  origemResumo?: Txt;
  coletadoEmResumo?: Txt;
  origemDetalhe?: Txt;
  coletadoEmDetalhe?: Txt;
  origemComentarios?: Txt;
  coletadoEmComentarios?: Txt;
}

export interface LinhaIdeiaC3 extends OrigensDoBloco {
  id: number; titulo: Txt; descricao: Txt; status: Txt; dataProposta: Txt; autorNome: Txt; autorUf: Txt;
  oficinaNivel: Txt; oficinaDataCadastro: Txt; apoios: Num; prazoApoios: Txt; data20mil: Txt; dataSugestao: Txt;
  sugestaoNumero: Num; sugestaoAno: Num; dataDecisaoCdh: Txt; decisaoCdh: Txt; dataPublicacao: Txt; url: string; firstSeenAt: Txt;
}

export interface LinhaProposicaoC3 {
  id: number; data: Txt; transformadaPor: Txt; sexo: Txt; parlamentar: Txt; parlamentarUf: Txt; tipoSigla: Txt;
  tipoNome: Txt; numero: Txt; ano: Num; complemento: Txt; url: Txt; origem: string;
}

export interface LinhaAcontecimentoC3 { id: number; ordem: number; data: Txt; tipo: Txt; texto: string }

export interface PontoApoiosC3 { entity_id: string; origem: string; apoios: Num; desde: string; ate: string; leituras: number }

export interface PontoSituacaoC3 {
  entity_id: string; origem: string; situacao_codigo: Txt; situacao_nome: Txt; status: Txt; desde: string; ate: string; leituras: number;
}

export interface LinhaConsultaC3 extends OrigensDoBloco {
  id: number; materia: Txt; ementa: Txt; votosSim: Num; votosNao: Num; totalVotos: Num; percentualSim: Num; percentualNao: Num;
  autoria: Txt; relator: Txt; status: Txt; url: string; firstSeenAt: Txt;
}

export interface PontoVotosC3 { id: number; voto: "SIM" | "NAO"; votos: Num; desde: string; ate: string; leituras: number; origem: string }

export interface LinhaEventoC3 extends OrigensDoBloco {
  id: number; titulo: Txt; data: Txt; hora: Txt; comissao: Txt; comissaoNomeCompleto: Txt; local: Txt; descricao: Txt;
  videoUrl: Txt; comentarios: Num; status: Txt; url: string; firstSeenAt: Txt;
}

export interface ItemDoEventoC3 { id: number; ordem: number; texto: string; origem: string }

export interface LinhaMateriaC3 {
  codigo: number; materia: Txt; ementa: Txt; autoria: Txt; status: Txt; referencePeriod: Txt; votosSim: Num; votosNao: Num;
  totalVotos: Num; url: string; origem: string; coletadoEm: string;
}

export interface VotosUfC3 { codigo: number; uf: string; sim: Num; nao: Num; desde: string; ate: string }

// ── Proveniência da cópia ─────────────────────────────────────────────────────────────────────────

/** De onde e de quando veio a lista/o item: a cópia da camada 3 e o instante em que ela foi gerada. */
export interface MetaC3 {
  fonte: "camada3";
  /** Instante mais antigo em que as tabelas lidas foram geradas pelo job (o "dado de quando"). */
  lastScrapedAt: string | null;
  possivelDesatualizacao: boolean;
  motivo?: string;
  /** Itens que ainda não entraram na camada 3 e vieram do corpus (origem marcada em cada um). */
  itensDoCorpus?: number;
}

/** As colunas de origem de uma linha, na ordem do dicionário (só as que a linha tem). */
export function origensDa(l: OrigensDoBloco): OrigensDoBloco {
  const o: OrigensDoBloco = {};
  for (const k of ["origemResumo", "coletadoEmResumo", "origemDetalhe", "coletadoEmDetalhe", "origemComentarios", "coletadoEmComentarios"] as const) {
    if (k in l) o[k] = l[k] ?? null;
  }
  return o;
}

/** Item do corpus que ainda não entrou na camada 3: os blocos vêm do corpus, lidos em `scraped_at`. */
export function origensDoCorpus(scrapedAt: string, blocos: readonly ("Resumo" | "Detalhe" | "Comentarios")[]): OrigensDoBloco {
  const o: Record<string, string> = {};
  for (const b of blocos) {
    o[`origem${b}`] = "corpus";
    o[`coletadoEm${b}`] = scrapedAt;
  }
  return o as OrigensDoBloco;
}

// ── Mapeamentos puros: camada 3 → campos que as ferramentas já devolvem ───────────────────────────

/** Valida o placar na saída. Os leitores do arquivo assinam o módulo do coletor. */
export function comPercentuaisDaConsulta<T extends { votosSim?: unknown; votosNao?: unknown; totalVotos?: unknown }>(c: T): T {
  const { votosSim, votosNao, totalVotos } = c;
  if (typeof votosSim !== "number" || typeof votosNao !== "number" || typeof totalVotos !== "number" ||
      votosSim < 0 || votosNao < 0 || votosSim + votosNao !== totalVotos)
    return { ...c, percentualSim: null, percentualNao: null };
  return comPercentuaisDeUmaCasa(c);
}

/** Consulta da camada 3 no formato da lista (`ConsultaResumo`) + origens. Percentual com uma casa (dataset). */
export function consultaDaC3(l: LinhaConsultaC3): ConsultaResumo & OrigensDoBloco {
  const base = {
    id: l.id, materia: l.materia ?? "", ementa: l.ementa ?? "",
    votosSim: l.votosSim, votosNao: l.votosNao, totalVotos: l.totalVotos,
    percentualSim: null, percentualNao: null,
    autoria: l.autoria, relator: l.relator, status: l.status, url: l.url,
    ...origensDa(l),
  };
  // Não preencher uma lacuna explícita da projeção a partir de outra coluna.
  return l.percentualSim == null || l.percentualNao == null ? base : comPercentuaisDaConsulta(base);
}

export const sugestaoComoTexto = (numero: Num, ano: Num): string | null => (numero !== null && ano !== null ? `SUG ${numero}/${ano}` : null);

/** Proposição da camada 3 no formato do leitor (`ProposicaoDaIdeia`); `ordem` = posição na linha do tempo. */
export function proposicaoDaC3(p: LinhaProposicaoC3, ordem: number | null): ProposicaoDaIdeia {
  return {
    ordem: ordem as number,
    data: p.data,
    transformadaPor: p.transformadaPor as ProposicaoDaIdeia["transformadaPor"],
    sexo: p.sexo as ProposicaoDaIdeia["sexo"],
    parlamentar: p.parlamentar, parlamentarUf: p.parlamentarUf, tipoSigla: p.tipoSigla, tipoNome: p.tipoNome ?? "",
    numero: p.numero === null ? (null as unknown as number) : Number(p.numero), ano: p.ano as number, complemento: p.complemento, url: p.url,
  };
}

const TIPOS_DE_PROPOSICAO = new Set(["cdhTransformou", "adocao", "transformadaEm"]);

/**
 * Proposições do arquivo com a posição na linha do tempo: cada uma nasce de um acontecimento de
 * transformação (`lerItem`), e as duas listas estão na mesma ordem (proposições do mais antigo; a linha
 * do tempo com 0 = o mais recente). Devolve na ordem da PÁGINA (mais recente primeiro), como o leitor.
 * Contagens diferentes = não casa (ordem null), nunca chute.
 */
export function proposicoesComOrdem(props: readonly LinhaProposicaoC3[], linha: readonly LinhaAcontecimentoC3[]): ProposicaoDaIdeia[] {
  const eventos = linha.filter((a) => a.tipo !== null && TIPOS_DE_PROPOSICAO.has(a.tipo)).sort((a, b) => b.ordem - a.ordem);
  const casa = eventos.length === props.length;
  return props.map((p, i) => proposicaoDaC3(p, casa ? eventos[i].ordem : null)).reverse();
}

/** Ideia da camada 3 no formato da lista (`IdeiaResumo`) + origens. `proposicoes` ausente = detalhe nunca lido. */
export function ideiaDaC3(l: LinhaIdeiaC3, proposicoes?: ProposicaoDaIdeia[]): IdeiaResumo & OrigensDoBloco {
  const item: IdeiaResumo & OrigensDoBloco = {
    id: l.id, titulo: l.titulo ?? "", apoios: l.apoios,
    dataPublicacao: l.dataPublicacao, autorUf: l.autorUf, descricao: l.descricao,
    plConvertido: sugestaoComoTexto(l.sugestaoNumero, l.sugestaoAno),
    status: l.status, url: l.url,
  };
  if (l.origemDetalhe) item.proposicoes = proposicoes ?? [];
  // `proposicoes` antes do status/url no leitor antigo; a ordem dos campos não é contrato da saída.
  return { ...item, ...origensDa(l) };
}

/** Evento da camada 3 no formato da lista (`EventoResumo`, sem pauta/convidados) + origens. */
export function eventoDaC3(l: LinhaEventoC3): Omit<EventoResumo, "pauta" | "convidados"> & OrigensDoBloco {
  return {
    id: l.id, titulo: l.titulo ?? "", data: l.data, hora: l.hora, comissao: l.comissao,
    comissaoNomeCompleto: l.comissaoNomeCompleto, local: l.local, descricao: l.descricao, videoUrl: l.videoUrl,
    comentarios: l.comentarios, status: l.status, url: l.url,
    ...origensDa(l),
  };
}

/** Uma UF pode desaparecer da leitura atual. O histórico continua disponível no D1. */
export function votosPorUfDaC3(linhas: readonly VotosUfC3[], coleta: ReadonlyMap<number, string>): Map<number, VotosPorUf> {
  const ultima = new Map<string, VotosUfC3>();
  for (const l of linhas) {
    if (!l.ate || l.ate !== coleta.get(l.codigo)) continue;
    const k = `${l.codigo}|${l.uf}`;
    const a = ultima.get(k);
    if (!a || l.desde > a.desde) ultima.set(k, l);
  }
  const out = new Map<number, VotosPorUf>();
  for (const l of [...ultima.values()].sort((a, b) => (a.uf < b.uf ? -1 : a.uf > b.uf ? 1 : 0))) {
    if (l.sim === null || l.nao === null) continue;
    const m = out.get(l.codigo) ?? {};
    m[l.uf] = { sim: l.sim, nao: l.nao };
    out.set(l.codigo, m);
  }
  return out;
}

export function materiaDaC3(l: LinhaMateriaC3, votosPorUf: VotosPorUf): ConsultaVotoResumo & { origem: string; coletadoEm: string } {
  return {
    id: l.codigo, materia: l.materia ?? "", ementa: l.ementa ?? "", autoria: l.autoria ?? "", status: l.status ?? "",
    votosSim: l.votosSim, votosNao: l.votosNao, totalVotos: l.totalVotos, votosPorUf, url: l.url,
    referencePeriod: l.referencePeriod, origem: l.origem, coletadoEm: l.coletadoEm,
  };
}

// ── Séries: só os pontos de mudança, com teto ─────────────────────────────────────────────────────

/** Pontos mostrados por série; a série inteira está no dataset. */
export const TETO_SERIE = 60;

/** Os `teto` pontos mais recentes e o aviso de corte (null = não cortou). */
export function cortar<T>(pontos: readonly T[], teto: number, oQue: string, tabela: string): { pontos: T[]; aviso: string | null } {
  if (pontos.length <= teto) return { pontos: [...pontos], aviso: null };
  return {
    pontos: pontos.slice(pontos.length - teto),
    aviso: `${oQue}: ${pontos.length} pontos de mudança; mostrando os ${teto} mais recentes (a série inteira está no dataset, tabela ${tabela}).`,
  };
}

const porDesde = <T extends { desde: string; ate: string }>(a: T, b: T) => (a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : a.ate < b.ate ? -1 : a.ate > b.ate ? 1 : 0);

export interface PontoDeApoios { apoios: number | null; desde: string; ate: string; origem: string }

/** O corpus antigo registrava ausência de contagem como zero. Não fundir esse
 * ponto com um zero publicado e perder a origem que justifica a ressalva. */
export function apoioValido(valor: number | null): valor is number {
  return valor != null && Number.isSafeInteger(valor) && valor >= 0;
}

const INICIO_CONTAGEM_DE_APOIOS = "2026-10-18";

export function zeroNoResumoAntigo(i: OrigensDoBloco & { apoios: number | null }) {
  return i.apoios === 0 && i.origemResumo === "corpus" &&
    (!i.coletadoEmResumo || i.coletadoEmResumo < INICIO_CONTAGEM_DE_APOIOS);
}

export function zeroDeApoiosAmbiguo(p: Pick<PontoDeApoios, "origem" | "apoios" | "desde">) {
  return p.origem === "corpus" && p.apoios === 0 && p.desde < INICIO_CONTAGEM_DE_APOIOS;
}

/**
 * Apoios no tempo, das séries do arquivo (listagem de cada situação, detalhe) e do corpus, juntas em
 * ordem de `desde`: um ponto novo quando muda o valor ou a ressalva sobre o zero.
 */
export function pontosDeApoios(linhas: readonly PontoApoiosC3[]): PontoDeApoios[] {
  const out: PontoDeApoios[] = [];
  for (const l of [...linhas].sort(porDesde)) {
    const u = out[out.length - 1];
    if (u && u.apoios === l.apoios && zeroDeApoiosAmbiguo(u) === zeroDeApoiosAmbiguo(l)) {
      if (l.ate > u.ate) u.ate = l.ate;
      continue;
    }
    out.push({ apoios: l.apoios, desde: l.desde, ate: l.ate, origem: l.origem });
  }
  return out;
}

export interface SituacaoNoPortal { codigo: string | null; nome: string | null; desde: string; ate: string }
export interface StatusNoCorpus { status: string | null; desde: string }

/** Situação no tempo, nas duas origens que não se misturam (dicionário, `ideias/historico-situacao`). */
export function situacoesNoTempo(linhas: readonly PontoSituacaoC3[]): { portal: SituacaoNoPortal[]; corpus: StatusNoCorpus[] } {
  const ord = [...linhas].sort(porDesde);
  const portal = ord.filter((l) => l.origem !== "corpus").map((l) => ({ codigo: l.situacao_codigo, nome: l.situacao_nome, desde: l.desde, ate: l.ate }));
  const corpus: StatusNoCorpus[] = [];
  for (const l of ord.filter((x) => x.origem === "corpus")) {
    if (corpus.length && corpus[corpus.length - 1].status === l.status) continue;
    corpus.push({ status: l.status, desde: l.desde });
  }
  return { portal, corpus };
}

export interface PontoDeVotos { em: string; votosSim: number | null; votosNao: number | null; origem: string }

/**
 * Votos SIM/NÃO no tempo, em pares: a cada instante em que um dos dois muda (em qualquer origem), o par
 * vigente — o último valor de cada voto visto até ali. Um ponto só quando o par muda.
 */
export function pontosDeVotos(linhas: readonly PontoVotosC3[]): PontoDeVotos[] {
  const ord = [...linhas].sort(porDesde);
  const out: PontoDeVotos[] = [];
  let sim: number | null = null;
  let nao: number | null = null;
  for (const l of ord) {
    if (l.voto === "SIM") sim = l.votos;
    else nao = l.votos;
    const u = out[out.length - 1];
    if (u && u.votosSim === sim && u.votosNao === nao) continue;
    if (u && u.em === l.desde) Object.assign(u, { votosSim: sim, votosNao: nao, origem: l.origem });
    else out.push({ em: l.desde, votosSim: sim, votosNao: nao, origem: l.origem });
  }
  return out;
}

// ── Detalhe da ideia (obter_ideia) a partir da camada 3 ───────────────────────────────────────────

const RE_META = /^Ideia alcançou ([\d.]+) apoios$/;
const RE_ENCERRAMENTO = /^Período de apoio encerrado Esta ideia recebeu (\d+) apoios e não alcançou a meta dentro do prazo\. O período terminou em (.+?)\.$/;

/**
 * Os campos estruturados do leitor (`IdeiaDetalhe`) a partir das colunas e da linha do tempo da camada 3.
 * O que a camada 3 não guarda fica null (o link da Sugestão); `meta` e `encerramento` saem do texto do
 * acontecimento, com as mesmas expressões do leitor.
 */
export function detalheDaC3(l: LinhaIdeiaC3, linha: readonly LinhaAcontecimentoC3[], proposicoes: ProposicaoDaIdeia[]): IdeiaDetalhe {
  const linhaDoTempo: Acontecimento[] = [...linha]
    .sort((a, b) => a.ordem - b.ordem)
    .map((a) => ({ ordem: a.ordem, data: a.data, ativo: a.ordem === 0, tipo: (a.tipo ?? "naoReconhecido") as TipoAcontecimento, texto: a.texto }));
  const meta = linhaDoTempo.map((a) => RE_META.exec(a.texto)).find(Boolean);
  const enc = linhaDoTempo.find((a) => a.tipo === "prazoEncerrado");
  const encM = enc ? RE_ENCERRAMENTO.exec(enc.texto) : null;
  let encerramento: IdeiaDetalhe["encerramento"] = null;
  if (enc && encM) {
    try {
      encerramento = { data: enc.data, apoios: Number(encM[1]), terminouEm: isoDeDataExtenso(encM[2], "camada 3") };
    } catch {
      encerramento = null;
    }
  }
  const ref = l.sugestaoNumero !== null && l.sugestaoAno !== null ? { numero: l.sugestaoNumero, ano: l.sugestaoAno } : null;
  return {
    titulo: l.titulo ?? "",
    descricao: l.descricao,
    apoios: l.apoios,
    autorNome: l.autorNome,
    autorUf: l.autorUf,
    dataProposta: l.dataProposta,
    prazoApoios: l.prazoApoios,
    dataMeta: l.data20mil,
    meta: meta ? Number(meta[1].replace(/\./g, "")) : null,
    sugestao: ref ? { ...ref, data: l.dataSugestao, url: null } : null,
    decisaoCdh: l.decisaoCdh && ref ? { data: l.dataDecisaoCdh, resultado: l.decisaoCdh as "transformou" | "não transformou", sugestao: ref } : null,
    encerramento,
    oficina: l.oficinaNivel ? { nivel: l.oficinaNivel, dataCadastro: l.oficinaDataCadastro ?? "" } : null,
    proposicoes,
    linhaDoTempo,
    avisos: linhaDoTempo
      .filter((a) => a.tipo === "naoReconhecido")
      .map((a) => `acontecimento não reconhecido no item ${a.ordem} (${a.data ?? "sem data"}): "${a.texto.slice(0, 120)}"`),
  };
}

// ── Leitura no D1 ─────────────────────────────────────────────────────────────────────────────────

const T = {
  ideias: tabelaC3("ideias/ideias"),
  proposicoes: tabelaC3("ideias/proposicoes"),
  linhaDoTempo: tabelaC3("ideias/linha-do-tempo"),
  serieApoios: tabelaC3("ideias/serie-apoios"),
  situacao: tabelaC3("ideias/historico-situacao"),
  consultas: tabelaC3("consultas/consultas"),
  serieVotos: tabelaC3("consultas/serie-votos"),
  eventos: tabelaC3("eventos/eventos"),
  pauta: tabelaC3("eventos/pauta"),
  convidados: tabelaC3("eventos/convidados"),
  materias: tabelaC3("consultas_votos/materias"),
  votosUf: tabelaC3("consultas_votos/votos-uf"),
};

// Colunas listadas à mão (a `chave` interna nunca sai); o teste confere contra o dicionário.
export const COLS_IDEIA =
  "id, titulo, descricao, status, dataProposta, autorNome, autorUf, oficinaNivel, oficinaDataCadastro, apoios, prazoApoios, data20mil, " +
  "dataSugestao, sugestaoNumero, sugestaoAno, dataDecisaoCdh, decisaoCdh, dataPublicacao, url, firstSeenAt, " +
  "origemResumo, coletadoEmResumo, origemDetalhe, coletadoEmDetalhe";
export const COLS_CONSULTA =
  "id, materia, ementa, votosSim, votosNao, totalVotos, percentualSim, percentualNao, autoria, relator, status, url, firstSeenAt, " +
  "origemResumo, coletadoEmResumo, origemDetalhe, coletadoEmDetalhe";
export const COLS_EVENTO =
  "id, titulo, data, hora, comissao, comissaoNomeCompleto, local, descricao, videoUrl, comentarios, status, url, firstSeenAt, " +
  "origemResumo, coletadoEmResumo, origemDetalhe, coletadoEmDetalhe, origemComentarios, coletadoEmComentarios";
const COLS_PROPOSICAO = "id, data, transformadaPor, sexo, parlamentar, parlamentarUf, tipoSigla, tipoNome, numero, ano, complemento, url, origem";

/**
 * Quando as tabelas foram geradas (o mais antigo) e se a cópia vale: todas presentes e com linhas.
 * Null = a camada 3 não está no banco (ou a leitura falhou) → o chamador usa o caminho de antes.
 */
export async function metaDaC3(db: D1Database | undefined, tabelas: readonly string[], staleMaxMin: number, now = new Date(), falhou?: () => void): Promise<MetaC3 | null> {
  if (!db) return null;
  try {
    return await lerD1ComRetentativa("metaDaC3", async () => {
      const marcas = tabelas.map(() => "?").join(",");
      const rs = await db
        .prepare(`SELECT tabela, gerado_em, linhas FROM ${TABELA_CONTROLE_C3} WHERE tabela IN (${marcas})`)
        .bind(...tabelas)
        .all<{ tabela: string; gerado_em: string | null; linhas: number }>();
      const linhas = rs.results ?? [];
      if (linhas.length !== tabelas.length || linhas.some((l) => !l.linhas)) return null;
      const geradoEm = linhas.map((l) => l.gerado_em ?? "").sort()[0] || null;
      const idadeMin = geradoEm ? (now.getTime() - new Date(geradoEm).getTime()) / 60000 : Infinity;
      const velha = idadeMin > staleMaxMin;
      return { fonte: "camada3", lastScrapedAt: geradoEm, possivelDesatualizacao: velha, ...(velha ? { motivo: "camada3-desatualizada" } : {}) };
    });
  } catch (e) {
    falhou?.();
    avisarFalhaDoD1("metaDaC3", e);
    return null;
  }
}

/** Linhas do corpus de uma entidade que ainda não entraram na camada 3 (payload + instante). */
async function doCorpusForaDaC3(db: D1Database, entidade: string, tabela: string, idCol: string): Promise<Array<{ payload: Record<string, unknown>; scrapedAt: string }>> {
  const rs = await db
    .prepare(`SELECT scraped_at, payload_json FROM ecidadania_current WHERE entidade = ? AND entity_id NOT IN (SELECT ${idCol} FROM ${tabela})`)
    .bind(entidade)
    .all<{ scraped_at: string; payload_json: string }>();
  return (rs.results ?? []).map((r) => ({ payload: JSON.parse(r.payload_json) as Record<string, unknown>, scrapedAt: r.scraped_at }));
}

export interface ListaC3<T> {
  items: T[];
  meta: MetaC3;
  /** Só na lista paginada no banco (ideias): o total depois do filtro, para a página dizer quantas há. */
  total?: number;
}

/** O D1 classifica apenas chaves e números. Os textos vêm depois de LIMIT.
 * A projeção tem precedência sobre o corpus, inclusive em páginas vazias. */
export async function rankingConsultasDaC3(db: D1Database | undefined, staleMaxMin: number, opts: {
  modo: "volume" | "consenso" | "polarizada"; status: string; minimo: number;
  margem: number; percentual: number; limite: number; pagina: number;
}) {
  const meta = await metaDaC3(db, [T.consultas], staleMaxMin);
  if (!db || !meta) return null;
  const { modo, status, minimo, margem, percentual, limite, pagina } = opts;
  // A classificação usa votos, inclusive quando o corpus só guarda o percentual inteiro.
  // O corte compara produtos. Só a ordenação precisa da razão e só a exibição arredonda.
  const parte = modo === "consenso" ? "max(sim, nao)" : "abs(sim - nao)";
  const medida = modo === "volume" ? "votos" :
    `CASE WHEN temPercentuais AND votos > 0 AND sim >= 0 AND nao >= 0 AND sim + nao = votos THEN ${parte} END`;
  // Uma soma contraditória não pode desaparecer como se fosse uma lacuna de percentual.
  // Aplicar a validação ao recorte antes do corte percentual, inclusive em página vazia.
  const invalido = modo === "volume" ? "0" : `selecionada AND (
    sim < 0 OR nao < 0 OR sim > votos OR nao > votos OR sim + nao <> votos
  )`;
  const nota = modo === "volume" ? "votos" : "1.0 * medida / votos";
  const corte = modo === "volume" ? "1" : `100 * medida ${modo === "consenso" ? ">=" : "<="} ? * votos`;
  const ordem = modo === "volume" ? "nota DESC, chave ASC"
    : (modo === "consenso" ? "nota DESC" : "nota ASC") + ", extra DESC, chave DESC";
  const args = [status, status, minimo];
  if (modo !== "volume") args.push(modo === "consenso" ? percentual : margem);
  // Só a classificação estreita é reutilizada pelas contagens e pela página.
  // Sem MATERIALIZED, o SQLite pode reler as duas fontes ao ordenar a página.
  const sql = `WITH origens AS (
      SELECT id AS chave, 0 AS extra, status AS situacao,
        totalVotos AS votos, votosSim AS sim, votosNao AS nao,
        (percentualSim IS NOT NULL AND percentualNao IS NOT NULL) AS temPercentuais
      FROM ${T.consultas}
      UNION ALL
      SELECT entity_id, 1, json_extract(payload_json,'$.status'),
        json_extract(payload_json,'$.totalVotos'),
        json_extract(payload_json,'$.votosSim'),
        json_extract(payload_json,'$.votosNao'), 1
      FROM ecidadania_current WHERE entidade='consultas'
        AND entity_id NOT IN (SELECT id FROM ${T.consultas})
    ), notas AS (
      SELECT chave, extra, situacao, votos, sim, nao, ${medida} AS medida,
        ((?='todas' OR situacao=?) AND votos>=?) AS selecionada FROM origens
    ), classificadas AS MATERIALIZED (
      SELECT chave, extra, ${nota} AS nota, (situacao IS NULL OR medida IS NULL) AS incompleta,
        (${invalido}) AS inconsistente, (selecionada AND ${corte}) AS elegivel FROM notas
    ), pagina AS (
      SELECT chave, extra, nota FROM classificadas WHERE elegivel ORDER BY ${ordem} LIMIT ? OFFSET ?
    ), totais AS (
      SELECT count(*) AS universoTotal, coalesce(sum(extra),0) AS complementos,
        count(*) FILTER (WHERE inconsistente) AS erros,
        count(*) FILTER (WHERE incompleta) AS lacunas, count(*) FILTER (WHERE elegivel) AS quantidade FROM classificadas
    )
    SELECT totais.*, pagina.*, ${COLS_CONSULTA.split(", ").map(k => "c." + k).join(", ")},
      e.payload_json, e.scraped_at
    FROM totais LEFT JOIN pagina ON 1=1
    LEFT JOIN ${T.consultas} c ON pagina.extra=0 AND c.id=pagina.chave
    LEFT JOIN ecidadania_current e ON pagina.extra=1 AND e.entidade='consultas' AND e.entity_id=pagina.chave
    ORDER BY ${ordem.replace(/(chave|nota|extra)/g, "pagina.$1")}`;
  type Linha = LinhaConsultaC3 & { chave: number | null; extra: number; universoTotal: number;
    complementos: number; erros: number; lacunas: number; quantidade: number; payload_json: string; scraped_at: string };
  const { results } = await lerD1ComRetentativa("rankingConsultasDaC3", () =>
    db.prepare(sql).bind(...args, limite, (pagina - 1) * limite).all<Linha>());
  const { universoTotal, quantidade, complementos } = results[0];
  const items = results.filter(r => r.chave !== null).map(r => r.extra
    ? { ...comPercentuaisDaConsulta(JSON.parse(r.payload_json) as ConsultaResumo), ...origensDoCorpus(r.scraped_at, ["Resumo", "Detalhe"]) }
    : consultaDaC3(r));
  return { items, total: quantidade, inconsistente: results[0].erros > 0, lacunas: results[0].lacunas, universo: universoTotal, meta: { ...meta, itensDoCorpus: complementos } };
}

/** Todas as consultas: camada 3 + as do corpus que ainda não entraram (origem marcada). */
export async function consultasDaC3(db: D1Database | undefined, staleMaxMin: number,
  pagina?: { status: string; offset: number; limite: number }): Promise<ListaC3<ConsultaResumo & OrigensDoBloco> | null> {
  const meta = await metaDaC3(db, [T.consultas], staleMaxMin);
  if (!meta || !db) return null;
  try {
    return await lerD1ComRetentativa("consultasDaC3", async () => {
      const extras = (await doCorpusForaDaC3(db, "consultas", T.consultas, "id"))
        .map((e) => ({ ...comPercentuaisDaConsulta(e.payload as unknown as ConsultaResumo), ...origensDoCorpus(e.scrapedAt, ["Resumo", "Detalhe"]) }));
      const base = `SELECT ${COLS_CONSULTA} FROM ${T.consultas}`;
      const dados = { ...meta, itensDoCorpus: extras.length };
      if (!pagina) {
        const rs = await db.prepare(base + " ORDER BY id DESC").all<LinhaConsultaC3>();
        return { items: [...extras, ...rs.results.map(consultaDaC3)], meta: dados };
      }
      // O corpus complementar precede a projeção. Descontá-lo do deslocamento,
      // mantendo a mesma ordem e sem inferir situação.
      const { status, limite, offset } = pagina;
      const todos = status === "todas";
      const antes = todos ? extras : extras.filter(e => e.status === status);
      const trecho = antes.slice(offset, offset + limite);
      const onde = todos ? "" : " WHERE status = ?";
      const args = todos ? [] : [status];
      const contar = db.prepare(`SELECT COUNT(*) AS n FROM ${T.consultas}${onde}`);
      const n = (await (todos ? contar : contar.bind(status)).first<{ n: number }>())!.n;
      const total = n + antes.length;
      if (trecho.length < limite && offset < total) {
        const rs = await db.prepare(base + onde + " ORDER BY id DESC LIMIT ? OFFSET ?")
          .bind(...args, limite - trecho.length, Math.max(0, offset - antes.length)).all<LinhaConsultaC3>();
        trecho.push(...rs.results.map(consultaDaC3));
      }
      return { items: trecho, meta: dados, total };
    });
  } catch (e) {
    avisarFalhaDoD1("consultasDaC3", e);
    return null;
  }
}

/** Todos os eventos (sem pauta/convidados): camada 3 + os do corpus que ainda não entraram. */
export async function eventosDaC3(db: D1Database | undefined, staleMaxMin: number): Promise<ListaC3<Omit<EventoResumo, "pauta" | "convidados"> & OrigensDoBloco> | null> {
  const meta = await metaDaC3(db, [T.eventos], staleMaxMin);
  if (!meta || !db) return null;
  try {
    return await lerD1ComRetentativa("eventosDaC3", async () => {
      const rs = await db.prepare(`SELECT ${COLS_EVENTO} FROM ${T.eventos} ORDER BY id DESC`).all<LinhaEventoC3>();
      const extras = await doCorpusForaDaC3(db, "eventos", T.eventos, "id");
      const items = [
        ...extras.map((e) => {
          const { pauta: _p, convidados: _c, ...resto } = e.payload as unknown as EventoResumo;
          return { ...resto, ...origensDoCorpus(e.scrapedAt, ["Resumo", "Detalhe", "Comentarios"]) };
        }),
        ...(rs.results ?? []).map(eventoDaC3),
      ];
      return { items, meta: { ...meta, itensDoCorpus: extras.length } };
    });
  } catch (e) {
    avisarFalhaDoD1("eventosDaC3", e);
    return null;
  }
}

export type MateriaDoAcervo = ConsultaVotoResumo & { origem: string; coletadoEm: string };

/**
 * O acervo de votos por UF: as matérias (com os totais), e os votos por UF só onde fazem falta — os da
 * UF pedida, para o recorte e a ordenação (`uf`), e o mapa inteiro só das matérias que vão na resposta
 * (`completar`). Ler as ~155 mil linhas de votos por UF a cada chamada seria 10× o que o corpus lia.
 * As matérias do corpus que ainda não entraram na camada 3 já trazem o mapa inteiro.
 */
export async function acervoDaC3(
  db: D1Database | undefined,
  staleMaxMin: number,
  uf?: string,
  codigo?: number,
): Promise<(ListaC3<MateriaDoAcervo> & { completar: (itens: MateriaDoAcervo[]) => Promise<MateriaDoAcervo[]> }) | null> {
  const meta = await metaDaC3(db, [T.materias, T.votosUf], staleMaxMin);
  if (!meta || !db) return null;
  try {
    return await lerD1ComRetentativa("acervoDaC3", async () => {
      const selecionar = `SELECT codigo, materia, ementa, autoria, status, referencePeriod, votosSim, votosNao, totalVotos, url, origem, coletadoEm FROM ${T.materias}`;
      if (codigo !== undefined) {
        // Os índices por código já existem. Ler todas as UFs do mesmo corte de uma só vez,
        // inclusive quando há filtro por UF. Uma matéria projetada prevalece sobre o corpus.
        const m = await db.prepare(`${selecionar} WHERE codigo = ?`).bind(codigo).first<LinhaMateriaC3>();
        const items: MateriaDoAcervo[] = [];
        if (m) {
          const rs = await db.prepare(`SELECT codigo, uf, sim, nao, desde, ate FROM ${T.votosUf} WHERE codigo = ? AND ate = ?`)
            .bind(codigo, m.coletadoEm).all<VotosUfC3>();
          const mapa = votosPorUfDaC3(rs.results ?? [], new Map([[codigo, m.coletadoEm]]));
          items.push(materiaDaC3(m, mapa.get(codigo) ?? {}));
        } else {
          const extra = await readCurrentItem(db, "consultas_votos", codigo);
          if (extra) items.push({ ...extra.item, origem: "corpus", coletadoEm: extra.scrapedAt });
        }
        return { items, meta: { ...meta, itensDoCorpus: m ? 0 : items.length }, completar: async (pagina: MateriaDoAcervo[]) => pagina };
      }
      const [ms, vs] = await Promise.all([
        db.prepare(selecionar).all<LinhaMateriaC3>(),
        uf ? db.prepare(`SELECT codigo, uf, sim, nao, desde, ate FROM ${T.votosUf} WHERE uf = ?`).bind(uf).all<VotosUfC3>() : Promise.resolve({ results: [] as VotosUfC3[] }),
      ]);
      const daUf = votosPorUfDaC3(vs.results ?? [], new Map(uf ? (ms.results ?? []).map(m => [m.codigo, m.coletadoEm] as const) : []));
      const extras = await doCorpusForaDaC3(db, "consultas_votos", T.materias, "codigo");
      const doBanco = new Set<number>();
      const items: MateriaDoAcervo[] = [
        ...extras.map((e) => ({ ...(e.payload as unknown as ConsultaVotoResumo), origem: "corpus", coletadoEm: e.scrapedAt })),
        ...(ms.results ?? []).map((m) => {
          doBanco.add(m.codigo);
          return materiaDaC3(m, daUf.get(m.codigo) ?? {});
        }),
      ];
      const completar = async (itens: MateriaDoAcervo[]): Promise<MateriaDoAcervo[]> => {
        const codigos = itens.filter((i) => doBanco.has(i.id)).map((i) => i.id);
        if (!codigos.length) return itens;
        const rs = await db
          .prepare(`SELECT codigo, uf, sim, nao, desde, ate FROM ${T.votosUf} WHERE codigo IN (${codigos.map(() => "?").join(",")})`)
          .bind(...codigos)
          .all<VotosUfC3>();
        const mapa = votosPorUfDaC3(rs.results ?? [], new Map(itens.map(i => [i.id, i.coletadoEm])));
        return itens.map((i) => (doBanco.has(i.id) ? { ...i, votosPorUf: mapa.get(i.id) ?? {} } : i));
      };
      return { items, meta: { ...meta, itensDoCorpus: extras.length }, completar };
    });
  } catch (e) {
    avisarFalhaDoD1("acervoDaC3", e);
    return null;
  }
}

/**
 * Proposições das ideias de uma página (só as que têm detalhe lido). Do arquivo: a tabela da camada 3
 * com a posição casada na linha do tempo. Do corpus: a lista que o corpus guarda (já com a posição).
 */
async function proposicoesDe(db: D1Database, linhas: readonly LinhaIdeiaC3[]): Promise<Map<number, ProposicaoDaIdeia[]>> {
  const out = new Map<number, ProposicaoDaIdeia[]>();
  const arq = linhas.filter((l) => l.origemDetalhe === "arquivo").map((l) => l.id);
  const cor = linhas.filter((l) => l.origemDetalhe === "corpus").map((l) => l.id);
  if (arq.length) {
    const m = arq.map(() => "?").join(",");
    const [ps, ls] = await Promise.all([
      db.prepare(`SELECT ${COLS_PROPOSICAO} FROM ${T.proposicoes} WHERE id IN (${m}) AND origem = 'arquivo'`).bind(...arq).all<LinhaProposicaoC3>(),
      db.prepare(`SELECT id, ordem, data, tipo, texto FROM ${T.linhaDoTempo} WHERE id IN (${m}) AND tipo IN ('cdhTransformou','adocao','transformadaEm')`).bind(...arq).all<LinhaAcontecimentoC3>(),
    ]);
    for (const id of arq) {
      const p = (ps.results ?? []).filter((x) => x.id === id);
      if (p.length) out.set(id, proposicoesComOrdem(p, (ls.results ?? []).filter((x) => x.id === id)));
    }
  }
  if (cor.length) {
    const m = cor.map(() => "?").join(",");
    const rs = await db
      .prepare(`SELECT entity_id, json_extract(payload_json, '$.proposicoes') AS p FROM ecidadania_current WHERE entidade = 'ideias' AND entity_id IN (${m})`)
      .bind(...cor)
      .all<{ entity_id: number; p: string | null }>();
    for (const r of rs.results ?? []) {
      const lista = r.p ? (JSON.parse(r.p) as ProposicaoDaIdeia[]) : [];
      if (lista.length) out.set(Number(r.entity_id), lista);
    }
  }
  return out;
}

export interface PaginaDeIdeias {
  status?: string;
  ordenacao?: OrdemIdeias;
  limite: number;
  offset: number;
}

type IdeiaComOrigem = IdeiaDaLista & OrigensDoBloco;

function ideiaParaLista(linha: LinhaIdeiaC3, props?: ProposicaoDaIdeia[]): IdeiaComOrigem {
  return { ...ideiaDaC3(linha, props), dataProposta: linha.dataProposta, prazoApoios: linha.prazoApoios, apoios: linha.apoios };
}

/** Intercala a janela da projeção com ideias novas do corpus na mesma ordem. */
export async function paginaDeIdeiasDaC3(
  db: D1Database | undefined,
  staleMaxMin: number,
  p: PaginaDeIdeias,
): Promise<(ListaC3<IdeiaComOrigem> & { temValor: boolean }) | null> {
  const meta = await metaDaC3(db, [T.ideias, T.proposicoes, T.linhaDoTempo], staleMaxMin);
  if (!meta || !db) return null;
  try {
    return await lerD1ComRetentativa("paginaDeIdeiasDaC3", async () => {
      const ordenacao = p.ordenacao ?? { campo: "id", ordem: "desc" };
      const { sql, comparar, coluna } = ordenarIdeias(ordenacao);
      const onde = p.status ? "WHERE status = ?" : "";
      const extras = (await doCorpusForaDaC3(db, "ideias", T.ideias, "id"))
        .map((e) => ({ ...(e.payload as unknown as IdeiaDaLista), ...origensDoCorpus(e.scrapedAt, ["Resumo", "Detalhe"]) }))
        .filter((i) => !p.status || i.status === p.status);
      // Com E extras, a posição de cada linha da projeção aumenta de zero a E.
      // As linhas anteriores a offset - E ficam antes da página mesmo no pior caso.
      // Ordene só as chaves no banco. Traga o conteúdo apenas da janela que pode entrar.
      const inicio = Math.max(0, p.offset - extras.length);
      const deslocamento = p.offset - inicio;
      const limite = deslocamento + p.limite;
      const stmt = db.prepare(`SELECT ${COLS_IDEIA} FROM ${T.ideias} WHERE id IN (
        SELECT id FROM ${T.ideias} ${onde} ORDER BY ${sql} LIMIT ? OFFSET ?)`);
      const rs = await (p.status ? stmt.bind(p.status, limite, inicio) : stmt.bind(limite, inicio)).all<LinhaIdeiaC3>();
      type Candidata = { item: IdeiaComOrigem; linha?: LinhaIdeiaC3 };
      const todas: Candidata[] = [...extras.map((item) => ({ item })), ...(rs.results ?? []).map((linha) => ({ item: ideiaParaLista(linha), linha }))];
      todas.sort((x, y) => comparar(x.item, y.item));
      const fatia = todas.slice(deslocamento, deslocamento + p.limite);
      const props = await proposicoesDe(db, fatia.flatMap((c) => (c.linha ? [c.linha] : [])));
      const items = fatia.map((c) => (c.linha ? ideiaParaLista(c.linha, props.get(c.linha.id)) : c.item));
      // O aviso de ausência considera a consulta inteira, até numa página só de nulos.
      // Se a janela já trouxe um valor, basta a contagem normal.
      const valorNaJanela = todas[0]?.item[coluna] != null;
      const conferir = inicio > 0 && !valorNaJanela && coluna !== "id";
      const valores = conferir ? `, COUNT(${coluna}) AS preenchidos` : "";
      const contagem = db.prepare(`SELECT COUNT(*) AS n${valores} FROM ${T.ideias} ${onde}`);
      const totais = await (p.status ? contagem.bind(p.status) : contagem).first<{ n: number; preenchidos?: number }>();
      const total = Number(totais?.n ?? 0) + extras.length;
      const temValor = coluna === "id" ? total > 0 : valorNaJanela || Number(totais?.preenchidos ?? 0) > 0;
      return { items, temValor, total, meta: { ...meta, itensDoCorpus: extras.length } };
    });
  } catch (e) {
    avisarFalhaDoD1("paginaDeIdeiasDaC3", e);
    return null;
  }
}

/**
 * As ideias para a sugestão de tema da enquete: quantas foram analisadas, quantas passam do mínimo de
 * apoios e as `topo` mais apoiadas — no banco, sem trazer as ~123 mil linhas.
 */
export async function ideiasParaEnqueteDaC3(
  db: D1Database | undefined,
  staleMaxMin: number,
  o: { apenasAbertas: boolean; minimo: number; topo: number },
): Promise<{ analisadas: number; semApoios: number; zerosAmbiguos: number; qualificadas: number; topo: Array<IdeiaResumo & OrigensDoBloco>; meta: MetaC3 } | null> {
  const meta = await metaDaC3(db, [T.ideias], staleMaxMin);
  if (!meta || !db) return null;
  try {
    return await lerD1ComRetentativa("ideiasParaEnqueteDaC3", async () => {
      const onde = o.apenasAbertas ? "WHERE status = 'aberta'" : "";
      const e = o.apenasAbertas ? "AND" : "WHERE";
      // A mesma ressalva da série vale para o resumo antigo. Filtrar antes do LIMIT.
      const ambiguo = `(apoios = 0 AND origemResumo IS 'corpus' AND COALESCE(coletadoEmResumo, '') < '${INICIO_CONTAGEM_DE_APOIOS}')`;
      // Com mínimo positivo, zero nunca é elegível. Contar pelo índice sem ler origem e data.
      const zeros = o.minimo === 0 ? `COUNT(CASE WHEN ${ambiguo} THEN 1 END)` : "0";
      // A afinidade INTEGER do SQLite ainda aceita textos e frações. O mesmo
      // critério precisa valer no total, na seleção, no complemento e fora da C3.
      const contagem = "typeof(apoios) = 'integer' AND apoios BETWEEN 0 AND 9007199254740991";
      const elegivel = `apoios >= ? AND ${contagem}${o.minimo === 0 ? " AND NOT " + ambiguo : ""}`;
      const [n, top] = await Promise.all([
        db.prepare(`SELECT COUNT(*) AS n, COUNT(*) - COUNT(CASE WHEN ${contagem} THEN 1 END) AS faltantes,
          ${zeros} AS zeros,
          COUNT(CASE WHEN ${elegivel} THEN 1 END) AS qualificadas FROM ${T.ideias} ${onde}`)
          .bind(o.minimo).first<{ n: number; faltantes: number; zeros: number; qualificadas: number }>(),
        db.prepare(`SELECT ${COLS_IDEIA} FROM ${T.ideias} ${onde} ${e} ${elegivel} ORDER BY apoios DESC, id DESC LIMIT ?`).bind(o.minimo, o.topo).all<LinhaIdeiaC3>(),
      ]);
      const extras = (await doCorpusForaDaC3(db, "ideias", T.ideias, "id"))
        .map((x) => ({ ...(x.payload as unknown as IdeiaResumo), ...origensDoCorpus(x.scrapedAt, ["Resumo", "Detalhe"]) }))
        .filter((i) => !o.apenasAbertas || i.status === "aberta");
      const extrasQ = extras.filter((i) => apoioValido(i.apoios) && i.apoios >= o.minimo && !zeroNoResumoAntigo(i));
      const topo = [...extrasQ, ...(top.results ?? []).map((l) => ideiaDaC3(l))].sort((a, b) => compararContagem(a.apoios, b.apoios, false) || b.id - a.id).slice(0, o.topo);
      return {
        semApoios: (n?.faltantes ?? 0) + extras.filter(i => !apoioValido(i.apoios)).length,
        zerosAmbiguos: o.minimo === 0 ? (n?.zeros ?? 0) + extras.filter(zeroNoResumoAntigo).length : 0,
        analisadas: (n?.n ?? 0) + extras.length,
        qualificadas: (n?.qualificadas ?? 0) + extrasQ.length,
        topo, meta: { ...meta, itensDoCorpus: extras.length },
      };
    });
  } catch (e) {
    avisarFalhaDoD1("ideiasParaEnqueteDaC3", e);
    return null;
  }
}

export interface IdeiaDaC3 {
  linha: LinhaIdeiaC3;
  detalhe: IdeiaDetalhe;
  serieApoios: PontoApoiosC3[];
  situacoes: PontoSituacaoC3[];
  meta: MetaC3;
}

/** Uma ideia inteira da camada 3, ou null (fora da camada 3, ou camada 3 ausente). */
export async function ideiaInteiraDaC3(db: D1Database | undefined, id: number, staleMaxMin: number): Promise<IdeiaDaC3 | null> {
  const meta = await metaDaC3(db, [T.ideias, T.proposicoes, T.linhaDoTempo, T.serieApoios, T.situacao], staleMaxMin);
  if (!meta || !db) return null;
  try {
    return await lerD1ComRetentativa("ideiaInteiraDaC3", async () => {
      const linha = await db.prepare(`SELECT ${COLS_IDEIA} FROM ${T.ideias} WHERE id = ?`).bind(id).first<LinhaIdeiaC3>();
      if (!linha) return null;
      const [tl, ap, si, props] = await Promise.all([
        db.prepare(`SELECT id, ordem, data, tipo, texto FROM ${T.linhaDoTempo} WHERE id = ? ORDER BY ordem`).bind(id).all<LinhaAcontecimentoC3>(),
        db.prepare(`SELECT entity_id, origem, apoios, desde, ate, leituras FROM ${T.serieApoios} WHERE entity_id = ?`).bind(String(id)).all<PontoApoiosC3>(),
        db.prepare(`SELECT entity_id, origem, situacao_codigo, situacao_nome, status, desde, ate, leituras FROM ${T.situacao} WHERE entity_id = ?`).bind(String(id)).all<PontoSituacaoC3>(),
        proposicoesDe(db, [linha]),
      ]);
      const detalhe = detalheDaC3(linha, tl.results ?? [], props.get(id) ?? []);
      return { linha, detalhe, serieApoios: ap.results ?? [], situacoes: si.results ?? [], meta };
    });
  } catch (e) {
    avisarFalhaDoD1("ideiaInteiraDaC3", e);
    return null;
  }
}

/** Distingue ausência do item de falha de leitura para orientar a consulta ao portal.
 * A falha da série não invalida a apuração. Série nula é indisponível, vazia foi lida sem pontos. */
export async function consultaInteiraDaC3(
  db: D1Database | undefined,
  id: number,
  staleMaxMin: number,
): Promise<{ linha: LinhaConsultaC3; serie: PontoVotosC3[] | null; meta: MetaC3 }
  | { motivo: "sem-banco" | "falha" | "sem-projecao" | "sem-item" }> {
  if (!db) return { motivo: "sem-banco" };
  let falhou = false;
  const completa = await metaDaC3(db, [T.consultas, T.serieVotos], staleMaxMin, new Date(), () => { falhou = true; });
  const meta = completa ?? await metaDaC3(db, [T.consultas], staleMaxMin, new Date(), () => { falhou = true; });
  if (!meta) return { motivo: falhou ? "falha" : "sem-projecao" };

  let linha: LinhaConsultaC3 | null;
  try {
    linha = await lerD1ComRetentativa("consultaInteiraDaC3", () =>
      db.prepare(`SELECT ${COLS_CONSULTA} FROM ${T.consultas} WHERE id = ?`).bind(id).first<LinhaConsultaC3>());
  } catch (e) {
    avisarFalhaDoD1("consultaInteiraDaC3", e);
    return { motivo: "falha" };
  }
  if (!linha) return { motivo: "sem-item" };
  if (!completa) return { linha, serie: null, meta };
  try {
    const s = await lerD1ComRetentativa("serieVotosDaC3", () =>
      db.prepare(`SELECT id, voto, votos, desde, ate, leituras, origem FROM ${T.serieVotos} WHERE id = ?`).bind(id).all<PontoVotosC3>());
    return { linha, serie: s.results ?? null, meta };
  } catch (e) {
    avisarFalhaDoD1("serieVotosDaC3", e);
    return { linha, serie: null, meta };
  }
}

/** Um evento da camada 3 com pauta e convidados, ou null. */
export async function eventoInteiroDaC3(
  db: D1Database | undefined,
  id: number,
  staleMaxMin: number,
): Promise<{ linha: LinhaEventoC3; pauta: string[]; convidados: string[]; meta: MetaC3 } | null> {
  const meta = await metaDaC3(db, [T.eventos, T.pauta, T.convidados], staleMaxMin);
  if (!meta || !db) return null;
  try {
    return await lerD1ComRetentativa("eventoInteiroDaC3", async () => {
      const linha = await db.prepare(`SELECT ${COLS_EVENTO} FROM ${T.eventos} WHERE id = ?`).bind(id).first<LinhaEventoC3>();
      if (!linha) return null;
      const [p, c] = await Promise.all([
        db.prepare(`SELECT texto FROM ${T.pauta} WHERE id = ? ORDER BY ordem`).bind(id).all<{ texto: string }>(),
        db.prepare(`SELECT texto FROM ${T.convidados} WHERE id = ? ORDER BY ordem`).bind(id).all<{ texto: string }>(),
      ]);
      return { linha, pauta: (p.results ?? []).map((x) => x.texto), convidados: (c.results ?? []).map((x) => x.texto), meta };
    });
  } catch (e) {
    avisarFalhaDoD1("eventoInteiroDaC3", e);
    return null;
  }
}
