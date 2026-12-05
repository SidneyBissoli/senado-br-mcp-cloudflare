/**
 * Vetor A — Proveniência no payload, contrato do portfólio (pacote
 * `@sbissoli/mcp-provenance`; a versão EMITIDA é `provenanceContext.contractVersion`).
 *
 * pt-BR adapter over `@sbissoli/mcp-provenance`: o modelo canônico, os modos
 * (`concise`/`detailed`), o determinismo de serialização, o fuso e o rodapé vivem no
 * pacote (ver `docs/contrato-proveniencia-v1.md` lá); este módulo mantém
 * a API interna que as 20 tools consomem (`provenanceFor`, `resultWithProvenance`,
 * `withFieldSources`…), aceitando os nomes de entrada históricos do senado
 * (`dataset_id`, `reference_period`) e mapeando-os ao canônico (`dataset.id`,
 * `data_vintage`).
 *
 * VERSÕES DO CONTRATO NA RESPOSTA (ver README/CHANGELOG):
 *  - v1.0 (release 3.5.0): `structuredContent.provenance` e o espelho em `_meta`
 *    passam a ser a projeção **concise** do contrato, com `null` explícito quando
 *    desconhecido (antes: campos opcionais omitidos).
 *  - v1.1 (release 3.11.0): o concise tem 7 chaves fixas — `source`, `source_url`,
 *    `data_vintage` (ex-`reference_period`), `retrieved_at`, `citation`, `license` e
 *    `retrieval` (diagnóstico medido da ida à origem, ou `null`).
 *  - v1.2 (release 3.17.0): acrescenta ao concise a chave opcional `field_sources`
 *    (sub-fontes por campo), só nas respostas que fundem recortes. Com ela a lib COBRA
 *    que o `retrieved_at` do topo seja o mais antigo entre as sub-fontes (lança
 *    `ProvenanceContractError`, o que derrubaria a tool) — por isso o adaptador o deriva
 *    por construção (`oldestRetrievedAt`), nunca a tool à mão.
 *  - v1.3 (EMITIDA desde a release 3.18.5; o `outputSchema` a aceitava desde a 3.17.0):
 *    o concise leva `revision` SEMPRE (por fonte, em `SOURCES`) e `derived` +
 *    `derivation_note` nos modos `estatisticas` (`derivadoDeEstatisticas`). `notices`
 *    não sai: nenhuma fonte do senado publica aviso junto com o dado. Sem cálculo, as
 *    chaves opcionais ficam AUSENTES, não vazias.
 *  - v2.0 (release 4.1.0, decisão do dono de 04/12/2026): `retrieval` SAI da resposta
 *    (`structuredContent`, `_meta` e rodapé). A resposta ao usuário leva só
 *    proveniência; a medição de obtenção continua sendo passada à lib (que a ignora no
 *    fio) e vai à telemetria (blob11/double4/double5, `src/instrument.ts`).
 *  - O rodapé de texto segue a redação fixada do contrato: linha de fonte
 *    ("Fonte: … · url · dados de … · extraído em …"), linha de licença e o aviso ao
 *    leitor de que a referência completa pode ser solicitada na própria conversa.
 *  - `attribution` (RFC modelcontextprotocol#711) não muda: lista canônica de
 *    `source_url` distintas, incluindo as de `field_sources`.
 *  - O bloco canônico completo (com `dataset`, `api_version`, `field_sources`,
 *    `notices`, `derived`…) é validado server-side a cada build; a projeção `detailed`
 *    existe no contrato mas este servidor emite `concise` (decisão 5 da Fase 0).
 *
 * Três canais para o mesmo envelope (estratégia herdada deste servidor, hoje no
 * pacote): (1) `structuredContent.provenance` + `attribution` — canal parseável visível
 * ao modelo; (2) `_meta` sob chaves namespaced — out-of-band, auditoria/UI, zero tokens;
 * (3) rodapé compacto no `content` — clientes text-only. A medição de Δ tokens
 * (scripts/measure-provenance-tokens.ts, gate §1.7) segue válida: a proveniência não é
 * duplicada no JSON textual.
 *
 * FIDELIDADE do `retrieved_at`: a camada de cache (`cachedFetchWithMeta`) persiste o
 * instante real da ida ao upstream e o devolve mesmo em cache hit; todo caminho que
 * emite proveniência passa esse `retrieved_at` explícito. O default `new Date()` só
 * sobra para catálogos estáticos mantidos em código. Timestamps são serializados no
 * horário de Brasília com offset explícito (-03:00 fixo — o Brasil não adota horário
 * de verão desde 2019); o fuso do IP do requisitante não serve (conectores remotos
 * mostram o IP do backend do provedor de IA, não o da pessoa).
 */

import {
  createProvenanceContext,
  ptBR,
  toCanonicalIso,
  type CanonicalProvenance,
  type ProvenanceInput,
  type RetrievalInput,
} from "@sbissoli/mcp-provenance";
import { currentRetrieval } from "../throttle/upstream.js";

/** Contexto único do servidor: namespace de `_meta`, idioma, fuso e modo default. */
export const provenanceContext = createProvenanceContext({
  metaNamespace: "com.sidneybissoli.senado",
  locale: "pt-BR",
  timezone: { offset: "-03:00", label: "horário de Brasília" },
  defaultMode: "concise",
  contractVersion: "2.0",
});

/** Envelope canônico do contrato (pós-validação). */
export type Provenance = CanonicalProvenance;

const BRASILIA = provenanceContext.timezone;

/**
 * Converte um instante para ISO-8601 no fuso de Brasília (ex.: "2026-07-14T21:23:45-03:00").
 * Datas puras (sem hora) e strings não-parseáveis passam inalteradas — nunca corrompe um
 * vintage "2026-06-28" nem inventa horário onde não há.
 */
export const toBrasiliaIso = (value: string | Date): string => toCanonicalIso(value, BRASILIA);

/**
 * Versão humana do `retrieved_at` (já normalizado p/ Brasília):
 * "14/07/2026 às 21:23 (horário de Brasília)"; datas puras viram "14/07/2026". Strings
 * fora do padrão passam inalteradas.
 */
export const humanizeRetrievedAt = (value: string): string =>
  ptBR.formatTimestamp(value, "horário de Brasília");

/**
 * Sub-fonte por campo, nos nomes de entrada históricos do senado (`reference_period`);
 * mapeada ao canônico (`data_vintage`) no build. Usada pelas poucas tools cuja resposta
 * funde recortes/endpoints upstream (ex.: `senado_obter_materia` secao=detalhe).
 */
export interface FieldSource {
  fields: string[];
  source_url: string;
  dataset_id?: string;
  reference_period?: string;
  retrieved_at?: string;
  /**
   * `true` = servida do cache do servidor (L0/L1), `false` = buscada nesta chamada.
   * Omitido = não distingue (snapshot embutido no bundle, corpus do D1) — sai `null`,
   * nunca chutado. Para leituras de `cachedFetchWithMeta`, use `leituraDoCache`.
   */
  served_from_cache?: boolean | null;
}

const toCanonicalFieldSource = (fs: FieldSource) => ({
  fields: fs.fields,
  source_url: fs.source_url,
  dataset_id: fs.dataset_id ?? null,
  data_vintage: fs.reference_period ?? null,
  retrieved_at: fs.retrieved_at ?? null,
  served_from_cache: fs.served_from_cache ?? null,
});

/**
 * Instante e origem de uma leitura de `cachedFetchWithMeta`, nos nomes da sub-fonte:
 * `{ retrieved_at, served_from_cache }`. Entrada de cache sem envelope (anterior ao
 * `fetchedAt` persistido) volta com `fromCache: true` e o instante de AGORA — o `true`
 * continua verdadeiro; o instante é o melhor que a camada sabe.
 */
export const leituraDoCache = (m: { fetchedAt: string; fromCache: boolean }) => ({
  retrieved_at: m.fetchedAt,
  served_from_cache: m.fromCache,
});

/** Campos por chamada, nos nomes históricos do senado. */
interface ExtraInput {
  dataset_id?: string;
  reference_period?: string;
  retrieved_at?: string;
  api_version?: string;
  field_sources?: FieldSource[];
  /**
   * Medição da ida à origem (entrada da lib; no contrato 2.0 não sai na resposta). Omitido, vai a MEDIÇÃO da
   * chamada corrente (`currentRetrieval()`: o coletor que `instrumentTool` abre
   * por chamada de tool — ver src/throttle/upstream.ts); `null` explícito diz
   * "não medido" (dado local, D1, cache puro).
   */
  retrieval?: RetrievalInput | null;
}

/**
 * `retrieved_at` do topo de uma resposta que funde sub-fontes: o MAIS ANTIGO entre o
 * topo informado e as sub-fontes (contrato §3, "nada aqui é mais velho que isto"). A
 * partir da v1.2 a lib lança `ProvenanceContractError` se o topo for mais novo que
 * alguma sub-fonte — e o erro derruba a tool. Derivar aqui, no único ponto por onde
 * passam todas as `field_sources`, torna a regra verdadeira por construção: nenhuma
 * tool escolhe o instante do topo à mão. Sub-fonte sem instante (`undefined`/`null`)
 * não conta; sem topo informado, o mais antigo das sub-fontes substitui o "agora" que
 * o builder usaria (que seria mais novo que elas).
 */
export function oldestRetrievedAt(
  top: string | undefined,
  fieldSources: ReadonlyArray<{ retrieved_at?: string | null }> | undefined,
): string | undefined {
  let oldest = top;
  let oldestMs = top !== undefined ? Date.parse(top) : Number.NaN;
  for (const fs of fieldSources ?? []) {
    if (fs.retrieved_at == null) continue;
    const ms = Date.parse(fs.retrieved_at);
    if (Number.isNaN(ms)) continue;
    if (oldest === undefined || Number.isNaN(oldestMs) || ms < oldestMs) {
      oldest = fs.retrieved_at;
      oldestMs = ms;
    }
  }
  return oldest;
}

const extraToCanonical = (extra: ExtraInput = {}) => {
  const retrieved_at = oldestRetrievedAt(extra.retrieved_at, extra.field_sources);
  return {
    ...(extra.dataset_id !== undefined ? { dataset: extra.dataset_id } : {}),
    ...(extra.reference_period !== undefined ? { data_vintage: extra.reference_period } : {}),
    ...(retrieved_at !== undefined ? { retrieved_at } : {}),
    ...(extra.api_version !== undefined ? { api_version: extra.api_version } : {}),
    ...(extra.field_sources !== undefined
      ? { field_sources: extra.field_sources.map(toCanonicalFieldSource) }
      : {}),
    retrieval: extra.retrieval !== undefined ? extra.retrieval : currentRetrieval(),
  };
};

/**
 * Situação de revisão por fonte (contrato v1.3, `revision`; decisão do dono de 08/10/2026:
 * `current` em todas as fontes do senado, `final` em nenhuma — só com prova da fonte).
 * A `note` só repete o que o servidor JÁ diz nas instructions (`src/app-surface.ts`) sobre
 * os dados administrativos; nas demais fontes não há texto publicado, então `null`.
 * Sai no concise de toda resposta (v1.3).
 */
const REVISAO_VIGENTE = { status: "current", note: null } as const;
const REVISAO_ADMINISTRATIVA = {
  status: "current",
  note: "Dados administrativos são os que o Senado publica no instante da extração e podem ser corrigidos depois.",
} as const;

/** Metadados estáticos por fonte upstream. source_url é montado por chamada (endpoint real). */
export const SOURCES = {
  /** API legislativa — legis.senado.leg.br/dadosabertos (votações, processos, matérias…). */
  SENADO_LEGIS: {
    source: "Senado Federal — Dados Abertos (Legislativo)",
    citation:
      "Fonte: Senado Federal, Portal de Dados Abertos (Legislativo) — legis.senado.leg.br/dadosabertos.",
    license: "Dados Abertos do Senado Federal — uso livre com atribuição da fonte.",
    revision: REVISAO_VIGENTE,
  },
  /** API administrativa — adm.senado.gov.br/adm-dadosabertos (CEAPS, folha, contratos…). */
  SENADO_ADM: {
    source: "Senado Federal — Dados Abertos (Administrativo)",
    citation:
      "Fonte: Senado Federal, Portal de Dados Abertos (Administrativo) — adm.senado.gov.br/adm-dadosabertos.",
    license: "Dados Abertos do Senado Federal — uso livre com atribuição da fonte.",
    revision: REVISAO_ADMINISTRATIVA,
  },
  /** Portal institucional — estrutura organizacional (www12.senado.leg.br/institucional/estrutura). */
  SENADO_INSTITUCIONAL: {
    source: "Senado Federal — Portal Institucional (Estrutura Organizacional)",
    citation:
      "Fonte: Senado Federal, Portal Institucional — Estrutura Organizacional (www12.senado.leg.br/institucional/estrutura).",
    license: "Dados Abertos do Senado Federal — uso livre com atribuição da fonte.",
    revision: REVISAO_VIGENTE,
  },
  /** Portal e-Cidadania — www12.senado.leg.br/ecidadania. */
  ECIDADANIA: {
    source: "Senado Federal — Portal e-Cidadania",
    citation: "Fonte: Senado Federal, Portal e-Cidadania — www12.senado.leg.br/ecidadania.",
    license: "Dados Abertos do Senado Federal — uso livre com atribuição da fonte.",
    revision: REVISAO_VIGENTE,
  },
  /** Feed de execução orçamentária/financeira — www.senado.gov.br/bi-arqs/Arquimedes/Financeiro. */
  SENADO_ORCAMENTO_EXEC: {
    source: "Senado Federal — Execução Orçamentária e Financeira",
    citation:
      "Fonte: Senado Federal — Dados Abertos Orçamentários (Arquimedes/Financeiro) — senado.gov.br.",
    license: "Dados Abertos do Senado Federal — uso livre com atribuição da fonte.",
    revision: REVISAO_ADMINISTRATIVA,
  },
  /** Acervo histórico de votos das consultas e-Cidadania — CSV Arquimedes (bi-arqs/.../ecidadania). */
  ECIDADANIA_ARQUIMEDES: {
    source: "Senado Federal — e-Cidadania (acervo histórico de votos, Arquimedes)",
    citation:
      "Fonte: Senado Federal — e-Cidadania, acervo de votos por matéria/UF (Arquimedes/DadosAbertos) — senado.gov.br.",
    license: "Dados Abertos do Senado Federal — uso livre com atribuição da fonte.",
    revision: REVISAO_VIGENTE,
  },
} as const;

/** URL canônica do CSV Arquimedes de votos das consultas e-Cidadania (source_url da proveniência). */
export const ECIDADANIA_ARQUIMEDES_CSV_URL =
  "https://www.senado.gov.br/bi-arqs/Arquimedes/ecidadania/DadosAbertos/Proposi%C3%A7%C3%B5es-com-votos.csv";

type SourceKey = keyof typeof SOURCES;

/**
 * Monta um envelope canônico validado a partir dos nomes de entrada históricos.
 * `retrieved_at` faz default para o instante atual — só catálogos estáticos em código
 * caem no default; tudo que vem do upstream passa o `retrieved_at` real preservado pela
 * camada de cache.
 */
export function buildProvenance(input: {
  source: string;
  source_url: string;
  citation: string;
  license: string;
  dataset_id?: string;
  reference_period?: string;
  retrieved_at?: string;
  api_version?: string;
  field_sources?: FieldSource[];
  retrieval?: RetrievalInput | null;
  /** Situação de revisão (v1.3) — passe a da fonte (`SOURCES.X.revision`). */
  revision?: { status: "current" | "provisional" | "final"; note: string | null } | null;
}): Provenance {
  const { source, source_url, citation, license, revision, ...extra } = input;
  return provenanceContext.build({
    source,
    source_url,
    citation,
    license,
    ...(revision !== undefined ? { revision } : {}),
    ...extraToCanonical(extra),
  });
}

/**
 * Atalho para fontes conhecidas: preenche source/citation/license do registry e monta
 * `source_url` como `${baseUrl}${path}`. Passe `dataset_id`/`reference_period` quando houver.
 */
export function provenanceFor(
  key: SourceKey,
  baseUrl: string,
  path: string,
  extra?: ExtraInput,
): Provenance {
  return provenanceContext.from(SOURCES[key], {
    source_url: `${baseUrl.replace(/\/$/, "")}${path}`,
    ...extraToCanonical(extra),
  });
}

/** Base canônica do portal e-Cidadania (source_url dos tools do Grupo G). */
export const ECIDADANIA_BASE_URL = "https://www12.senado.leg.br/ecidadania";

/**
 * Atalho para os tools do e-Cidadania (Grupo G). Diferente das demais fontes, o dado é lido
 * do D1 (listas) ou raspado ao vivo (detalhes); por isso o `retrieved_at` deve vir do
 * `meta.lastScrapedAt` (idade real do dado em D1) nos tools de lista, ou do `fetchedAt` do
 * cache nos tools de detalhe — passe-o explicitamente. `pathOrUrl` é o caminho do recurso no
 * portal (ex.: "/principalmateria") OU uma URL canônica completa do item (começando com "http").
 */
export function provenanceEcidadania(
  pathOrUrl: string,
  extra?: Pick<ExtraInput, "dataset_id" | "reference_period" | "retrieved_at" | "retrieval">,
): Provenance {
  const source_url = pathOrUrl.startsWith("http")
    ? pathOrUrl
    : `${ECIDADANIA_BASE_URL}${pathOrUrl}`;
  return provenanceContext.from(SOURCES.ECIDADANIA, { source_url, ...extraToCanonical(extra) });
}

/**
 * Proveniência da tool de votos históricos do e-Cidadania (entidade `consultas_votos`). O dado NÃO
 * vem do portal nem da API, e sim do CSV Arquimedes — então `source_url` é a URL do CSV (constante),
 * `reference_period` é o carimbo "dados atualizados até" do próprio arquivo (passado pela tool a
 * partir do payload) e `retrieved_at` é o `lastScrapedAt` do corpus em D1 (idade real do dado).
 */
export function provenanceArquimedesVotos(
  extra?: Pick<ExtraInput, "reference_period" | "retrieved_at" | "retrieval">,
): Provenance {
  return provenanceContext.from(SOURCES.ECIDADANIA_ARQUIMEDES, {
    source_url: ECIDADANIA_ARQUIMEDES_CSV_URL,
    dataset: "consultas_votos",
    ...extraToCanonical(extra),
  });
}

/**
 * Anexa proveniência por-campo a um envelope (granularidade nível-campo). Use nas poucas
 * tools cuja resposta funde campos de mais de um endpoint upstream — o `source_url` de topo
 * cobre o grosso do payload e cada `FieldSource` atribui os campos específicos à sua origem.
 * O envelope é re-validado inteiro no contrato (build).
 *
 * REGRA (decisão do dono, 13/10/2026): só entra como sub-fonte a leitura que VIRA CAMPO da
 * resposta. Leitura só de resolução ou checagem — sigla→código da comissão, o id do processo
 * antes da tramitação, a confirmação do pai em `senado_contratacao_detalhe` — fica de fora.
 * Se entrasse, a regra do topo = mais antigo faria a resposta inteira dizer "dados de ontem"
 * porque a tabela de siglas está em cache desde ontem, com os campos lidos agora (aviso falso
 * de desatualização). Custo aceito: uma tradução errada por cache velho (código recriado na
 * fonte) não aparece no bloco — risco baixo, os códigos são estáveis.
 */
export function withFieldSources(prov: Provenance, fieldSources: FieldSource[]): Provenance {
  if (fieldSources.length === 0) return prov;
  // O topo passa a ser o mais antigo entre ele e as sub-fontes (ver `oldestRetrievedAt`).
  const retrieved_at = oldestRetrievedAt(prov.retrieved_at, fieldSources) ?? prov.retrieved_at;
  return provenanceContext.build({
    ...prov,
    retrieved_at,
    field_sources: fieldSources.map(toCanonicalFieldSource),
  } as ProvenanceInput);
}

/**
 * Nota fixa dos modos `estatisticas` (mesma redação do ibge-br-mcp, adaptada à fonte):
 * a distribuição, os agregados e o ranking são cálculo deste servidor; cada valor
 * individual citado é o que o Senado publica.
 */
export const NOTA_DERIVACAO_ESTATISTICAS =
  "Estatísticas (distribuição, agregados e rankings) computadas pelo servidor a partir dos registros brutos retornados pela fonte; os valores individuais permanecem os originais do Senado Federal.";

/**
 * Notas fixas dos demais cálculos do servidor (contrato v1.3, 3.19.0). Uma por TIPO de
 * cálculo, não por tool: o leitor precisa saber o que foi calculado, não onde.
 */
/** Somas, contagens e médias por grupo (modos agregados, `valorTotal`, contagens por unidade/partido/UF). */
export const NOTA_DERIVACAO_SOMAS =
  "Totais, contagens e médias por grupo calculados pelo servidor a partir dos registros da fonte; os valores individuais permanecem os originais do Senado Federal.";
/** `bruto` das remunerações: soma dos sete componentes da folha. */
export const NOTA_DERIVACAO_BRUTO =
  "A remuneração bruta é a soma, feita pelo servidor, dos sete componentes publicados pela fonte, que permanecem os originais.";
/** Servidores sob uma unidade: classificação de cada lotação no organograma, feita pelo servidor. */
export const NOTA_DERIVACAO_SUBORDINADAS =
  "Servidores atribuídos a cada unidade e contados pelo servidor, cruzando a lotação de cada um com o organograma publicado; o total é um piso (lotações não reconhecidas ficam de fora).";
/** Placar de votação do plenário contado dos votos nominais (votação aberta sem totais na fonte). */
export const NOTA_DERIVACAO_PLACAR =
  "Totais de votos contados pelo servidor a partir dos votos nominais, porque a fonte não publica o placar desta votação.";
/** Placar de votação de comissão contado dos votos, quando a fonte não traz os totais. */
export const NOTA_DERIVACAO_PLACAR_COMISSAO =
  "Totais de votos de pelo menos uma votação contados pelo servidor a partir dos votos de cada parlamentar, porque a fonte não publicou o placar dela.";
/** Percentuais (e o total, quando ausente) das consultas públicas do e-Cidadania. */
export const NOTA_DERIVACAO_PERCENTUAIS =
  "Percentuais de sim e não, e o total de votos quando a fonte não o publica, calculados pelo servidor a partir dos votos da fonte.";
/** Polarização, consenso e ordem por participação no e-Cidadania. */
export const NOTA_DERIVACAO_RANKING_ECIDADANIA =
  "Polarização, consenso e ordem por participação calculados pelo servidor a partir dos votos e apoios publicados pela fonte.";
/** Data de criação estimada das ideias legislativas. */
export const NOTA_DERIVACAO_DATA_ESTIMADA =
  "A data de criação é estimada pelo servidor (fim do prazo de apoio menos 120 dias); a fonte não a publica.";
/** Situação de uma ideia fora do corpus: classificada pelo servidor a partir da linha do tempo. */
export const NOTA_DERIVACAO_STATUS_IDEIA =
  "A situação da ideia foi classificada pelo servidor a partir da linha do tempo publicada, porque a ideia ainda não está no corpus; a categoria do portal, quando lida da listagem, prevalece.";
/** Legislatura vigente: número e datas da fonte; só o rótulo do período é composto. */
export const NOTA_DERIVACAO_LEGISLATURA =
  "Número, início e fim da legislatura são os publicados pela fonte para a data de hoje; o período (anos) é composto pelo servidor a partir dessas duas datas.";

/** Vínculo do item do e-Cidadania com a matéria oficial (E1.d): o vínculo é do projeto, os autores são cópia. */
export const NOTA_DERIVACAO_VINCULOS =
  "O vínculo com a matéria oficial (materiasOficiais: casa, código, método e situação da leitura) é feito pelo projeto, pelo número que o portal usa ou pelo link publicado na ideia, nunca por nome; os autores são cópia do que o Senado e a Câmara publicam.";
/** Matérias por partido (`senado_buscar_materias` com `agruparPor: "partido"`): partido lido do texto de autoria. */
export const NOTA_DERIVACAO_POR_PARTIDO =
  "Matérias contadas por partido pelo servidor: o partido de cada autor é o que a fonte publica entre parênteses no texto de autoria (\"Senador X (PL/RJ)\") — a fonte não diz se é o partido do dia da apresentação ou o de hoje; coautoria conta uma vez para cada partido presente; \"PODE\" e \"PODEMOS\" são o mesmo partido e saem juntos. Os registros individuais permanecem os originais.";
/** Apuração dos vetos de um ano (`senado_vetos` com `apuracao`): desfecho classificado pelo servidor. */
export const NOTA_DERIVACAO_APURACAO_VETOS =
  "O desfecho de cada veto (derrubado, derrubado em parte, mantido, prejudicado, não apreciado) e as contagens do ano são classificados pelo servidor a partir da situação de cada dispositivo publicada pela fonte, que permanece a original.";

/**
 * Acrescenta sub-fontes às que o bloco já tem (`withFieldSources` sozinho as SUBSTITUI). O topo passa
 * a ser o mais antigo entre todas, como em `withFieldSources`.
 */
export function comMaisFontes(prov: Provenance, extras: FieldSource[]): Provenance {
  if (extras.length === 0) return prov;
  const atuais: FieldSource[] = (prov.field_sources ?? []).map((f) => ({
    fields: [...f.fields], source_url: f.source_url,
    ...(f.dataset_id != null ? { dataset_id: f.dataset_id } : {}),
    ...(f.data_vintage != null ? { reference_period: f.data_vintage } : {}),
    ...(f.retrieved_at != null ? { retrieved_at: f.retrieved_at } : {}),
    served_from_cache: f.served_from_cache ?? null,
  }));
  return withFieldSources(prov, [...atuais, ...extras]);
}

/**
 * Marca o bloco como derivado (contrato v1.3): `derived: true` + a nota dada. Aplique por
 * último, sobre o bloco já completo (inclusive o de `withFieldSources`); o envelope é
 * re-validado inteiro no contrato (build).
 */
export function derivado(prov: Provenance, nota: string): Provenance {
  return provenanceContext.build({
    ...prov,
    derived: true,
    derivation_note: nota,
  } as ProvenanceInput);
}

/** `derivado` só quando `calculou`; senão o bloco volta intacto (sem `derived`). */
export function derivadoSe(prov: Provenance, calculou: boolean, nota: string): Provenance {
  return calculou ? derivado(prov, nota) : prov;
}

/** `derivado` com a nota dos modos `estatisticas`. */
export function derivadoDeEstatisticas(prov: Provenance): Provenance {
  return derivado(prov, NOTA_DERIVACAO_ESTATISTICAS);
}

/** Rodapé de texto do contrato: fonte · url · vintage · extração, licença e aviso ao leitor. */
export const provenanceFooter = (p: Provenance | Provenance[]): string =>
  provenanceContext.footer(p);

/**
 * Chaves namespaced do espelho em `_meta` (nível de resultado). O prefixo reverse-DNS
 * (`com.sidneybissoli.senado/…`) evita colisão com o namespace reservado do MCP
 * (`modelcontextprotocol.io/`, `mcp.*`) e com o namespace `openai/…` das anotações do
 * ChatGPT App. Mantê-las estáveis — consumidores de auditoria/UI leem por estas chaves.
 */
export const PROVENANCE_META_KEY = provenanceContext.metaKeys.provenance;
export const ATTRIBUTION_META_KEY = provenanceContext.metaKeys.attribution;

/**
 * Variante de `toolResult` que injeta o envelope de proveniência nos três canais
 * (`provenanceContext.result`): `structuredContent.provenance` (projeção concise) +
 * `attribution`; espelho em `_meta` sob as chaves namespaced; e bloco de texto =
 * `JSON(data)` (SEM provenance — Δ tokens, gate §1.7) + rodapé compacto.
 * `data` deve ser um objeto (structuredContent precisa ser objeto).
 */
export const resultWithProvenance = (
  data: Record<string, unknown>,
  provenance: Provenance,
): {
  // Index signature exigida pelo tipo de retorno dos callbacks do MCP SDK.
  [x: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  structuredContent: Record<string, unknown>;
  _meta: Record<string, unknown>;
} => ({ ...provenanceContext.result(data, provenance) });

/**
 * Os dois canais não-textuais do envelope (`structuredContent.provenance` +
 * `attribution`, e o espelho em `_meta`) SEM o bloco de texto — para tools cujo
 * `content` é ditado por um contrato externo e não pode levar rodapé (`search`/
 * `fetch` do Deep Research, em `src/tools/deep-research.ts`, cujo texto tem de
 * ser exatamente o JSON do contrato). Deriva do mesmo `provenanceContext.result`
 * das outras tools, então o portão de proveniência continua único.
 */
export function provenanceExtras(
  provenance: Provenance | Provenance[],
): { structured: Record<string, unknown>; meta: Record<string, unknown> } {
  const { structuredContent, _meta } = provenanceContext.result({}, provenance);
  return { structured: structuredContent, meta: _meta };
}
