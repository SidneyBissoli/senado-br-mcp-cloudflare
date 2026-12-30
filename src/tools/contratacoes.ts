/**
 * Group Q — Contratações / Procurement (6 tools)
 * senado_contratos, senado_contratacao_detalhe, senado_licitacoes,
 * senado_terceirizados, senado_empresas_contratadas, senado_contratacoes_lista
 *
 * Consumes the ADMINISTRATIVE open data API (adm.senado.gov.br) via admFetch.
 * Responses are flat snake_case JSON arrays.
 */

import { filtrarPorValores } from "../utils/filtro-valores.js";
import type { SenadoToolHost } from "../tool-host.js";
import { paginarComProjecao, paginarPorTamanho } from "../utils/paginar-tamanho.js";
import { paginar } from "../utils/paginar.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { UpstreamError } from "../throttle/upstream.js";
import { admFetch, admFetchLarge } from "../throttle/adm.js";
import { colecaoOficial, RootNotFoundError } from "../utils/upstream-parse.js";
import { codigoPositivo, toolError, errorFrom, buildParams, ensureArray, normalizeText } from "../utils/validation.js";
import { derivadoSe, provenanceFor, resultWithProvenance } from "../utils/provenance.js";
import { CACHE_SEMI_STATIC, CACHE_ON_DEMAND } from "../types.js";

/** Em 2412 a API repetiu os mesmos 135 documentos nos 132 pagamentos.
 * Guarde o vetor uma vez somente se todo o conteúdo e a ordem coincidirem.
 * A chave da seção separa a representação interna do formato anterior. */
function guardarSecao(itens: any[], pagamentos: boolean) {
  const comuns = itens[0]?.documentos_fiscais;
  if (pagamentos && itens.length > 1 && Array.isArray(comuns) && comuns.length) {
    const json = JSON.stringify(comuns);
    if (itens.every(item => JSON.stringify(item?.documentos_fiscais) === json)) {
      return {
        itens: itens.map(({ documentos_fiscais: _docs, ...resto }) => resto),
        comuns,
      };
    }
  }
  return { itens };
}

/** Parse a contract / ata / nota de empenho list item (snake_case). */
export function parseContrato(c: any) {
  return {
    id: c.id ?? null,
    numero: c.numero_formatado || c.numero || null,
    objeto: typeof c.objeto === "string" ? c.objeto : null,
    empresa: c.empresa ? { nome: c.empresa.nome || null, cnpj: c.empresa.cpf_cnpj || null } : null,
    licitacao: c.licitacao?.numero || c.licitacao || null,
    subEspecie: c.sub_especie?.descricao || c.sub_especie?.sigla || c.sub_especie || null,
    dataAssinatura: c.data_assinatura || null,
    vigencia: { inicio: c.data_inicio_vigencia || null, fim: c.data_fim_vigencia || null },
    maoDeObra: c.ind_mao_de_obra === "S" || c.ind_mao_de_obra === true,
    unidadeGestora: c.unidade_gestora?.nome || c.unidade_gestora || null,
  };
}

/**
 * Prune the circular parent `licitacao` object each item of `detalhamentos[]` carries
 * (OBS-20). The upstream repeats the full parent inside every detail, roughly doubling
 * the payload; drop it since the parent is the record itself.
 */
export function podarLicitacao(l: any): any {
  if (!l || typeof l !== "object" || !Array.isArray(l.detalhamentos)) return l;
  return {
    ...l,
    detalhamentos: l.detalhamentos.map((d: any) => {
      if (d && typeof d === "object" && "licitacao" in d) {
        const { licitacao: _omit, ...rest } = d;
        return rest;
      }
      return d;
    }),
  };
}

/** Parse an outsourced collaborator item. */
export function parseTerceirizado(t: any) {
  return {
    nome: t.nome || "",
    cpf: t.cpf || null,
    situacao: t.situacao || null,
    empresa: t.empresa?.nome || t.empresa || null,
    lotacao: t.lotacao || null,
    numeroContrato: t.numeroContrato || null,
  };
}

/** Case/accent-insensitive substring match. */
export function matchesFiltro(value: unknown, filtro: string): boolean {
  if (typeof value !== "string") return false;
  return normalizeText(value).includes(normalizeText(filtro));
}

/**
 * Match a filter against a value that may be a plain string OR a nested object
 * exposing `sigla`/`nome` (e.g. lotacao {sigla,nome}, cargo {nome}). Matching such
 * objects with the string matcher yields "[object Object]" and never matches.
 */
export function matchesFiltroCampo(value: unknown, filtro: string): boolean {
  if (typeof value === "string") return matchesFiltro(value, filtro);
  if (value && typeof value === "object") {
    const v = value as Record<string, unknown>;
    return (
      (typeof v.sigla === "string" && matchesFiltro(v.sigla, filtro)) ||
      (typeof v.nome === "string" && matchesFiltro(v.nome, filtro))
    );
  }
  return false;
}

/** Sequência de registro da fonte, sem inferir cronologia de assinatura. */
export function ordenarEPaginar<T>(lista: T[], ordem: "asc" | "desc", offset: number, limite: number): T[] {
  const ordenada = ordem === "desc" ? [...lista].reverse() : lista;
  return ordenada.slice(offset, offset + limite);
}

/** A data civil ISO válida é ordenável como texto. Valores ausentes e
 * inválidos ficam no fim nas duas direções, com desempate pelo menor ID. */
export function porAssinatura<T extends { dataAssinatura?: unknown; id?: unknown }>(
  lista: readonly T[], ordem: "asc" | "desc",
) {
  const linhas = lista.map(item => {
    const valor = item.dataAssinatura;
    const data = typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor)
      && Number.isFinite(Date.parse(valor)) && new Date(valor).toISOString().startsWith(valor) ? valor : null;
    const id = typeof item.id === "number" || typeof item.id === "string" ? Number(item.id) : NaN;
    return { item, data, id: Number.isSafeInteger(id) && id > 0 ? id : Number.MAX_SAFE_INTEGER };
  });
  linhas.sort((a, b) => {
    if (a.data === b.data) return a.id - b.id;
    if (a.data === null) return 1;
    if (b.data === null) return -1;
    return (a.data < b.data ? -1 : 1) * (ordem === "asc" ? 1 : -1);
  });
  return {
    ordenada: linhas.map(l => l.item),
    semDataAssinaturaValida: linhas.filter(l => l.data === null).length,
  };
}

/** Não deixar que a coerção de true, [1] ou "1e0" confirme o pai 1. */
export function contemId(lista: unknown, id: number): boolean {
  return Array.isArray(lista) && lista.some(c => codigoPositivo(c?.id) === id);
}

// Estas listas também confirmam o pai após um 404. Só guardar uma coleção
// reconhecida, com a mesma chave na consulta direta e na conferência.
function lerListaDeContratacoes(tipo: string, admBaseUrl: string) {
  const contratos = tipo === "contratos";
  return cachedFetchWithMeta(
    contratos ? "senado_contratos" : "senado_contratacoes_lista",
    { admBaseUrl, tipo, formato: 2 }, CACHE_SEMI_STATIC,
    async () => {
      const ler = contratos ? admFetchLarge : admFetch;
      const dados = await ler(`/contratacoes/${tipo}`, {}, admBaseUrl);
      return colecaoOficial(dados, [""], "lista de contratações", item =>
        item.id != null ? codigoPositivo(item.id) !== null
          : "numero" in item || "numero_formatado" in item || "objeto" in item);
    },
  );
}

// Os campos dos registros são opcionais. Um objeto de erro sem nenhum
// campo da seção não pode ser contado como item e confirmar a contratação.
const camposDaSecao = {
  itens: ["numero", "descricao", "quantidade", "data_atualizacao"],
  pagamentos: ["observacao", "multa", "glosa", "descricao_despesa", "valor_cobrado", "documentos_fiscais"],
  garantias: ["tipo", "valor", "data_vencimento"],
  aditivos: ["numero", "valor", "data_assinatura", "data_publicacao", "data_atualizacao"],
  acionamentos: ["numero", "objeto"],
};

/**
 * A contratação `id` existe na lista-pai de `tipo`?
 *
 * POR QUE ISTO EXISTE. A API administrativa responde **404 com corpo vazio**
 * tanto para sub-recurso de pai INEXISTENTE quanto para seção legitimamente
 * VAZIA — medido em 24/09/2026: `/contratos/99999999/itens` e
 * `/contratos/541/itens` (pai real, seção sem registro) dão o mesmo 404, e
 * `/contratos/632/itens` dá 200. A fonte não distingue os dois, então a borda
 * da rede também não pode: é a única rota adm que fica em `on404: "empty"`, e
 * o preço disso é desfazer a ambiguidade AQUI.
 *
 * A presença confirma o pai. A ausência só é conclusiva se houver garantia
 * de cobertura, que as listas padrão de contratos, atas e notas não oferecem.
 */
export function existenciaNaLista(lista: unknown, id: number, coberturaCompleta: boolean) {
  if (!Array.isArray(lista)) return "falha";
  if (contemId(lista, id)) return "confirmada";
  return coberturaCompleta ? "ausente" : "cobertura";
}

export async function paiExiste(tipo: string, id: number, admBaseUrl: string) {
  try {
    const { value } = await lerListaDeContratacoes(tipo, admBaseUrl);
    return existenciaNaLista(value, id, false);
  } catch (e) {
    if (e instanceof RootNotFoundError) return "falha" as const;
    if (!(e instanceof UpstreamError) || e.classe === "defeito") throw e;
    return "falha" as const;
  }
}

/** O ID da empresa e o número impresso nunca substituem a chave da contratação.
 * Em RP e NE, o mesmo ID na lista específica pode indicar outro documento. */
export function vinculoDaEmpresa(c: any) {
  const sigla = c?.sub_especie?.sigla;
  const subEspecie = typeof sigla === "string" ? sigla.trim().toUpperCase() || null : null;
  const tipo = subEspecie === "RP" ? "atas_registro_preco"
    : subEspecie === "NE" ? "notas_empenho" : subEspecie === "CT" ? "contratos" : null;
  const bruto = c?.id;
  const id = typeof bruto === "string" && /^\d+$/.test(bruto) ? Number(bruto) : bruto;
  const numero = c?.numero_formatado || c?.numero;
  const idVinculo = typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
  return {
    idVinculo,
    idContratacao: subEspecie === "CT" ? idVinculo : null,
    numero: typeof numero === "string" || typeof numero === "number" ? numero : null,
    subEspecie, tipo,
  };
}

/** Na captura, os vetores de atas e notas repetem contratos. Contar apenas as
 * ocorrências em contratos, sem somar os vetores ou deduzir IDs distintos. */
export function empresaComVinculos(e: any) {
  const conhecidos = Array.isArray(e.contratos);
  const vinculos = conhecidos ? (e.contratos as unknown[]).map(vinculoDaEmpresa) : [];
  const totais = new Map<string, number>();
  for (const v of vinculos) {
    const sigla = v.subEspecie ?? "semSigla";
    totais.set(sigla, (totais.get(sigla) ?? 0) + 1);
  }
  const ct = vinculos.filter(v => v.subEspecie === "CT");
  return {
    idEmpresa: e.id ?? null, id: e.id ?? null, nome: e.nome || "", cnpj: e.cpf_cnpj || null,
    totalVinculos: conhecidos ? vinculos.length : null,
    porSubEspecie: conhecidos ? Object.fromEntries(totais) : null,
    totalContratos: conhecidos ? ct.length : null,
    contratos: ct.slice(0, 30).map(v => v.numero),
    vinculos,
  };
}

const documento = z.string().regex(/^[.\/\s-]*\d[\d.\/\s-]*$/, "Informe dígitos do CNPJ/CPF, com ou sem pontuação.");

/** Só a pontuação de formatação pode desaparecer. A máscara separa trechos visíveis
 * e impede tratar uma sequência parcial como o documento inteiro. */
function documentoComparavel(valor: unknown): string {
  return typeof valor === "string" ? valor.replace(/[.\/\s-]/g, "") : "";
}

export function registerContratacoesTools(server: SenadoToolHost, admBaseUrl: string) {
  // Q1. senado_contratos
  server.tool(
    "senado_contratos",
    "Filtre antes de paginar e pare quando encontrar os contratos relevantes. Busca contratos administrativos do Senado por fornecedor, CNPJ, ano, número, objeto ou mão de obra (lista padrão da API, sem garantia de cobertura histórica, filtrada no Worker; busca parcial sem acento em objeto/fornecedor/número). Retorna `{ total, count, pagina, aviso?, contratos }`, onde cada item traz `id`, `numero`, `objeto`, `empresa {nome, cnpj}`, `subEspecie`, `dataAssinatura`, `vigencia` e `unidadeGestora`. A lista não informa o valor global. No detalhe, confira os campos preenchidos. Em `garantias`, `valor` indica o valor garantido. Em `pagamentos`, `valor_cobrado` indica a cobrança, quando publicada. Em `aditivos`, `valor` se refere ao termo aditivo. Nenhum desses campos comprova pagamento efetivo ou valor global. Ausência ou nulo não significa zero. A lista mistura subespécies (CT = contratos, AC = acordos de cooperação, TD = termos de doação etc.); distinga pelo campo `subEspecie` retornado. Paginado por `limite` (padrão 50, máx. 80) e `pagina`, com `aviso` quando há mais. Use o `id` retornado em `senado_contratacao_detalhe` para itens, pagamentos, garantias ou aditivos.",
    {
      fornecedor: z.string().optional().describe("Nome do fornecedor (busca parcial)"),
      cnpj: documento.optional().describe("CNPJ/CPF exato do fornecedor, com ou sem pontuação"),
      ano: z.number().int().min(1990).max(2100).optional().describe("Ano do contrato"),
      numero: z.string().optional().describe("Número do contrato (busca parcial)"),
      objeto: z.string().optional().describe("Texto no objeto do contrato"),
      maoDeObra: z.boolean().optional().describe("Apenas contratos com mão de obra residente"),
      limite: z.number().int().min(1).max(80).optional().default(50).describe("Máximo de contratos por página (padrão 50, máx. 80)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        // The upstream filters server-side but case/accent-sensitively (and rejects the
        // mao-de-obra param with HTTP 400), so fetch the default list once (cached) and filter
        // in-Worker for reliable, accent-insensitive results.
        const { value: response, fetchedAt } = await lerListaDeContratacoes("contratos", admBaseUrl);
        let filtrados = response.map(parseContrato);
        if (params.objeto) filtrados = filtrados.filter((c) => matchesFiltro(c.objeto, params.objeto!));
        if (params.fornecedor) filtrados = filtrados.filter((c) => matchesFiltro(c.empresa?.nome, params.fornecedor!));
        if (params.numero) filtrados = filtrados.filter((c) => matchesFiltro(c.numero, params.numero!));
        if (params.cnpj !== undefined) {
          const alvo = documentoComparavel(params.cnpj);
          filtrados = filtrados.filter((c) => documentoComparavel(c.empresa?.cnpj) === alvo);
        }
        if (params.ano) filtrados = filtrados.filter((c) => String(c.dataAssinatura || "").startsWith(String(params.ano)));
        if (params.maoDeObra !== undefined) filtrados = filtrados.filter((c) => c.maoDeObra === params.maoDeObra);
        const { itens: contratos, ...pagina } = paginar(filtrados, params.limite ?? 50, params.pagina ?? 1, "contratos", "ou refine os filtros");
        const filtrosContrato = [
          params.ano ? `ano=${params.ano}` : null,
          params.objeto ? `objeto=${params.objeto}` : null,
          params.fornecedor ? `fornecedor=${params.fornecedor}` : null,
          params.numero ? `numero=${params.numero}` : null,
          params.cnpj ? `cnpj=${params.cnpj}` : null,
          params.maoDeObra !== undefined ? `maoDeObra=${params.maoDeObra}` : null,
        ].filter((x): x is string => !!x);
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, "/api/v1/contratacoes/contratos", {
          dataset_id: ["contratos", ...filtrosContrato].join("; "),
          reference_period: params.ano ? String(params.ano) : undefined,
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          ...pagina,
          cobertura: "Lista padrão da API administrativa, sem filtro de situação na origem. A ausência nesta lista não comprova inexistência do contrato.",
          contratos,
        }, prov);
      } catch (e) {
        if (e instanceof RootNotFoundError) return toolError(e.message, "fonte");
        return errorFrom(e, "Erro ao buscar contratos");
      }
    },
  );

  // Q2. senado_contratacao_detalhe
  server.tool(
    "senado_contratacao_detalhe",
    "Detalha uma seção específica de uma contratação já identificada pelo `id`. `tipo` indica a natureza do registro: `contratos` (contrato firmado; padrão), `atas_registro_preco` (compromisso de preços para compras futuras) ou `notas_empenho` (reserva orçamentária do gasto). `secao` escolhe o aspecto: `itens`, `pagamentos`, `garantias` (qualquer `tipo`), `aditivos` (só `contratos`) ou `acionamentos` (só `atas_registro_preco`). Retorna `{ id, tipo, secao, total, count, pagina, aviso?, itens }` com os registros brutos da seção (campos conforme a API administrativa), paginados por `limite` (padrão 100, máx. 300) e `pagina`. O tamanho pode reduzir a página. Siga `proximaPagina` com o mesmo limite até null, mesmo com count zero. Total conta registros da fonte. Use `primeiroRegistro` e `trecho.inicio` para reunir documentos fiscais, contando cada cobrança uma vez. Se houver `fragmento`, concatene o texto em ordem e leia o JSON do registro. Em seção sem registros, confira `existencia`. Com a contratação confirmada, total zero indica seção vazia. Se a lista não confirmar o ID, a existência fica indeterminada, com total nulo e aviso. A lista não informa o valor global. No detalhe, confira os campos preenchidos. Em `garantias`, `valor` indica o valor garantido. Em `pagamentos`, `valor_cobrado` indica a cobrança, quando publicada. Em `aditivos`, `valor` se refere ao termo aditivo. Nenhum desses campos comprova pagamento efetivo ou valor global. Ausência ou nulo não significa zero. Para contratos, obtenha o `id` via `senado_contratos`.",
      {
        id: z.number().int().positive().describe("ID da contratação (campo 'id' das listas de contratos/atas/empenhos)"),
        tipo: z.enum(["contratos", "atas_registro_preco", "notas_empenho"]).optional().default("contratos").describe("contratos = contrato firmado (padrão); atas_registro_preco = compromisso de preços p/ compras futuras; notas_empenho = reserva orçamentária do gasto"),
        secao: z.enum(["itens", "pagamentos", "garantias", "aditivos", "acionamentos"]).describe("Aspecto a detalhar: itens/pagamentos/garantias (qualquer tipo); aditivos (só contratos); acionamentos (só atas_registro_preco)"),
        limite: z.number().int().min(1).max(300).optional().default(100).describe("Máximo de itens por página (padrão 100, máx. 300). Siga proximaPagina com o mesmo limite"),
        pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
      },
    async (params) => {
      try {
        const tipo = params.tipo ?? "contratos";
        let path: string;
        if (params.secao === "aditivos") {
          if (tipo !== "contratos") return toolError("A seção 'aditivos' só existe para tipo=contratos.", "contrato");
          path = `/contratacoes/contratos/${params.id}/aditivos`;
        } else if (params.secao === "acionamentos") {
          if (tipo !== "atas_registro_preco") return toolError("A seção 'acionamentos' só existe para tipo=atas_registro_preco.", "contrato");
          path = `/contratacoes/atas_registro_preco/${params.id}/acionamentos`;
        } else {
          path = `/contratacoes/${tipo}/${params.id}/${params.secao}`;
        }
        const { value: secao, fetchedAt } = await cachedFetchWithMeta(
          "senado_contratacao_detalhe",
          { admBaseUrl, tipo, id: params.id, secao: params.secao, formato: 3 },
          CACHE_ON_DEMAND,
          // `empty` sobrescreve o `absent` que `admFetch` passou a usar em
          // 24/09/2026: aqui o 404 é mesmo ambíguo (ver `paiExiste`), e quem
          // desfaz a ambiguidade é a conferência do pai, logo abaixo.
          async () => {
            const dados = await admFetch(path, {}, admBaseUrl, { on404: "empty" });
            const itens = colecaoOficial(dados, [""], "detalhe da contratação", item =>
              codigoPositivo(item.id) !== null || camposDaSecao[params.secao].some(campo => campo in item));
            return guardarSecao(itens, params.secao === "pagamentos");
          },
        );
        const todos = secao.comuns
          ? secao.itens.map(item => ({ ...item, documentos_fiscais: secao.comuns }))
          : secao.itens;
        // Só uma seção sem registros exige conferir a lista-pai. Uma página
        // além do fim de uma seção preenchida não precisa dessa leitura.
        const existencia = todos.length ? "confirmada" : await paiExiste(tipo, params.id, admBaseUrl);
        if (existencia === "ausente") return toolError("Contratação não encontrada no cadastro completo.", "nao_encontrado");
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, `/api/v1${path}`, {
          dataset_id: `${tipo}=${params.id}; secao=${params.secao}`, retrieved_at: fetchedAt,
        });
        const identificacao = { id: params.id, tipo, secao: params.secao };
        if (existencia !== "confirmada") {
          const motivo = existencia === "falha" ? "Falhou a conferência na lista da contratação."
            : "O ID não consta da lista padrão, cuja cobertura pode ser parcial.";
          return resultWithProvenance({
            ...identificacao, existencia: "indeterminada", motivo: existencia,
            aviso: motivo + " Existência indeterminada. Não é possível confirmar se a seção está vazia.",
            total: null, count: null, pagina: params.pagina ?? 1, itens: [],
          }, prov);
        }
        // Os documentos fiscais aninhados podem exceder o limite até com poucos pagamentos.
        const { itens: daPagina, ...pagina } = paginarPorTamanho(
          todos, params.limite ?? 100, params.pagina ?? 1, "registros", "documentos_fiscais",
        );
        return resultWithProvenance({
          ...identificacao, existencia,
          ...pagina,
          itens: daPagina,
        }, prov);
      } catch (e) {
        if (e instanceof RootNotFoundError) return toolError(e.message, "fonte");
        return errorFrom(e, "Erro ao obter detalhe da contratação");
      }
    },
  );

  // Q3. senado_licitacoes
  server.tool(
    "senado_licitacoes",
    "Busca licitações do Senado. Use o número próprio da licitação (por exemplo, `19/2018`). Se só tiver o contrato, busque por um trecho curto e específico do objeto ou use `senado_empresas_contratadas` para cruzar o fornecedor. Retorna `{ total, count, pagina, aviso?, licitacoes }` com os registros brutos da API administrativa, paginados (`limite` padrão 20, máx. 30 — cada licitação traz edital e itens; `pagina`). Exige ao menos `numero` ou `objeto` (sem filtro retorna erro). Para o contrato resultante de uma licitação, use `senado_contratos`.",
    {
      numero: z.string().optional().describe("Número exato da licitação, distinto do número do contrato."),
      objeto: z.string().optional().describe("Texto no objeto da licitação"),
      limite: z.number().int().min(1).max(30).optional().default(20).describe("Máximo de licitações por página (padrão 20, máx. 30 — cada uma traz edital e itens)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const qp = buildParams({
          numeroEquals: params.numero,
          objetoContains: params.objeto,
        });
        if (Object.keys(qp).length === 0) {
          return toolError("Informe 'numero' ou 'objeto' para a busca.", "contrato");
        }
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_licitacoes", { admBaseUrl, ...qp }, CACHE_SEMI_STATIC,
          () => admFetch("/contratacoes/licitacoes", qp, admBaseUrl),
        );
        const todos = ensureArray(response);
        const filtrosLicitacao = [
          params.numero ? `numero=${params.numero}` : null,
          params.objeto ? `objeto=${params.objeto}` : null,
        ].filter((x): x is string => !!x);
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, "/api/v1/contratacoes/licitacoes", {
          dataset_id: ["licitacoes", ...filtrosLicitacao].join("; "),
          retrieved_at: fetchedAt,
        });
        const { itens, ...pagina } = paginar(todos, params.limite ?? 20, params.pagina ?? 1, "licitações", "ou refine o `objeto`");
        return resultWithProvenance({ ...pagina, licitacoes: itens.map(podarLicitacao) }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao buscar licitações");
      }
    },
  );

  // Q4. senado_terceirizados
  server.tool(
    "senado_terceirizados",
    "Lista colaboradores terceirizados do Senado, filtráveis (busca parcial, sem acento) por nome, empresa contratada ou lotação. Retorna `{ total, count, pagina, aviso?, terceirizados }`, cada item com `nome`, `cpf`, `situacao`, `empresa`, `lotacao` e `numeroContrato`. A lista completa é baixada e filtrada no Worker; resultados paginados por `limite` (padrão 50, máx. 200) e `pagina`, com `aviso` quando há mais. Para a empresa contratante e seus contratos, use `senado_empresas_contratadas`.",
    {
      nome: z.string().optional().describe("Nome do colaborador (busca parcial)"),
      empresa: z.string().optional().describe("Nome da empresa contratada (busca parcial)"),
      lotacao: z.string().optional().describe("Lotação/setor (busca parcial)"),
      limite: z.number().int().min(1).max(200).optional().default(50).describe("Máximo de terceirizados por página (padrão 50, máx. 200)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_terceirizados", { admBaseUrl }, CACHE_SEMI_STATIC,
          () => admFetch("/contratacoes/terceirizados", {}, admBaseUrl),
        );
        let lista = ensureArray(response).map(parseTerceirizado);
        if (params.nome) lista = lista.filter((t) => matchesFiltro(t.nome, params.nome!));
        if (params.empresa) lista = lista.filter((t) => matchesFiltro(t.empresa || "", params.empresa!));
        if (params.lotacao) lista = lista.filter((t) => matchesFiltroCampo(t.lotacao, params.lotacao!));
        const filtrosTerceirizado = [
          params.nome ? `nome=${params.nome}` : null,
          params.empresa ? `empresa=${params.empresa}` : null,
          params.lotacao ? `lotacao=${params.lotacao}` : null,
        ].filter((x): x is string => !!x);
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, "/api/v1/contratacoes/terceirizados", {
          dataset_id: ["terceirizados", ...filtrosTerceirizado].join("; "),
          retrieved_at: fetchedAt,
        });
        const { itens: daPagina, ...pagina } = paginar(lista, params.limite ?? 50, params.pagina ?? 1, "terceirizados", "ou refine os filtros");
        return resultWithProvenance({ ...pagina, terceirizados: daPagina }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao listar terceirizados");
      }
    },
  );

  // Q5. senado_empresas_contratadas
  server.tool(
    "senado_empresas_contratadas",
    "Busca por nome (mín. 3 caracteres) ou CNPJ/CPF parcial. `idEmpresa` e seu alias `id` identificam a empresa. Em `vinculos`, apenas CT fornece `idContratacao` para `senado_contratacao_detalhe`. Para atas (RP) e notas (NE), procure o número e a empresa em `senado_contratacoes_lista` e use o ID da lista específica quando houver correspondência inequívoca. Nunca use `idVinculo` como ID de detalhe. `totalVinculos` e `porSubEspecie` contam ocorrências por empresa. `totalContratos` conta só CT e `contratos` resume até 30 números de CT. Consulte todos os vínculos seguindo `proximaPagina` com os mesmos filtros e limite (padrão 20 empresas, máx. 100). Em `trecho`, reúna as partes de uma mesma empresa e conte os totais uma vez.",
    {
      nome: z.string().trim().min(3).optional().describe("Nome da empresa (busca parcial, mín. 3 caracteres)"),
      cnpj: documento
        .optional().describe("Busca parcial por pelo menos um dígito de CNPJ/CPF, com ou sem pontuação"),
      limite: z.number().int().min(1).max(100).optional().default(20).describe("Máximo de empresas por página (padrão 20, máx. 100)"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        if (!params.nome && params.cnpj === undefined) {
          return toolError("Informe 'nome' ou 'cnpj' para a busca.", "contrato");
        }
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_empresas_contratadas", { admBaseUrl }, CACHE_SEMI_STATIC,
          () => admFetchLarge("/contratacoes/empresas", {}, admBaseUrl),
        );
        if (!Array.isArray(response)) return toolError("Formato inválido da lista de empresas.", "contrato");
        let empresas = response;
        if (params.nome) empresas = empresas.filter((e: any) => matchesFiltro(e.nome, params.nome!));
        if (params.cnpj !== undefined) {
          const alvo = documentoComparavel(params.cnpj);
          empresas = empresas.filter((e: any) =>
            documentoComparavel(e.cpf_cnpj).includes(alvo));
        }
        const { itens, ...pagina } = paginarComProjecao(
          empresas, empresaComVinculos, params.limite ?? 20, params.pagina ?? 1, "empresas", "vinculos",
        );
        const filtrosEmpresa = [
          params.nome ? `nome=${params.nome}` : null,
          params.cnpj ? `cnpj=${params.cnpj}` : null,
        ].filter((x): x is string => !!x);
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, "/api/v1/contratacoes/empresas", {
          dataset_id: ["empresas", ...filtrosEmpresa].join("; "),
          retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          ...pagina,
          cobertura: "A ausência na lista não comprova inexistência. Totais nulos indicam coleção indisponível.",
          orientacao: "idEmpresa e id identificam a empresa. Para CT, use tipo e idContratacao quando preenchidos. Para RP e NE, confirme empresa e número em senado_contratacoes_lista. O idVinculo pode apontar para outro documento na rota de detalhe.",
          empresas: itens,
        }, derivadoSe(prov, itens.length > 0, "Ocorrências por sigla no vetor contratos de cada empresa. totalContratos conta apenas CT."));
      } catch (e) {
        return errorFrom(e, "Erro ao buscar empresas contratadas");
      }
    },
  );

  // Q6. senado_contratacoes_lista
  server.tool(
    "senado_contratacoes_lista",
    "Lista, conforme `tipo`, atas de registro de preço, notas de empenho ou menores aprendizes do Senado, com filtro textual opcional aplicado no Worker sobre todos os campos. Retorna `{ tipo, count, total, registros }`; para `atas_registro_preco`/`notas_empenho` cada registro segue o formato de contrato (`id`, `numero`, `objeto`, `empresa`, `subEspecie`, `vigencia`...), enquanto `menores_aprendizes` vêm como registros brutos da API (campos não normalizados). Por padrão, `ordenarPor=registro` segue a sequência da fonte (asc) ou a inverte (desc, padrão), sem inferir datas. Para atas e notas, use `ordenarPor=assinatura` e `ordem=asc` para a assinatura mais antiga ou `desc` para a mais recente. Datas ausentes ou inválidas ficam no fim, com desempate por ID crescente. `offset` pula registros após ordenar. Limitado a `limite` (padrão 50, máx. 100), com `aviso` ao truncar; `tipo` sem registros retorna lista vazia. Para aprofundar uma ata/empenho, use o `id` em `senado_contratacao_detalhe`.",
    {
      tipo: z.enum(["atas_registro_preco", "notas_empenho", "menores_aprendizes"]).describe("Qual lista consultar"),
      filtro: z.string().optional().describe("Filtro textual (empresa, objeto, etc.)"),
      ordenarPor: z.enum(["registro", "assinatura"]).optional().default("registro").describe("Sequência da fonte ou data de assinatura (apenas atas e notas)"),
      ordem: z.enum(["asc", "desc"]).optional().default("desc").describe("asc = crescente, desc = decrescente (padrão)"),
      offset: z.number().int().min(0).optional().default(0).describe("Registros a pular após a ordenação (paginação; padrão: 0)"),
      limite: z.number().int().min(1).max(100).optional().default(50).describe("Máximo de resultados (padrão 50, máx. 100; pagine com `offset`)"),
    },
    async (params) => {
      try {
        const ordenarPor = params.ordenarPor ?? "registro";
        if (ordenarPor === "assinatura" && params.tipo === "menores_aprendizes") {
          return toolError("A ordem por assinatura só existe para atas e notas de empenho.", "contrato");
        }
        const { value: response, fetchedAt } = params.tipo === "menores_aprendizes"
          ? await cachedFetchWithMeta(
              "senado_contratacoes_lista", { admBaseUrl, tipo: params.tipo }, CACHE_SEMI_STATIC,
              () => admFetch("/contratacoes/menores_aprendizes", {}, admBaseUrl),
            )
          : await lerListaDeContratacoes(params.tipo, admBaseUrl);
        const limite = params.limite ?? 50;
        const offset = params.offset ?? 0;
        const ordem = params.ordem ?? "desc";
        const brutos = ensureArray(response);
        const contratos = params.tipo === "menores_aprendizes" ? null : filtrarPorValores(brutos.map(parseContrato), params.filtro);
        const lista = contratos ?? filtrarPorValores(brutos, params.filtro);
        const datas = ordenarPor === "assinatura" && contratos ? porAssinatura(contratos, ordem) : null;
        const registros = datas ? datas.ordenada.slice(offset, offset + limite) : ordenarEPaginar(lista, ordem, offset, limite);
        const proximo = offset + registros.length;
        const prov = provenanceFor("SENADO_ADM", admBaseUrl, `/api/v1/contratacoes/${params.tipo}`, {
          dataset_id: `tipo=${params.tipo}`, retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          tipo: params.tipo,
          ordenarPor, ordem, offset,
          criterio: datas
            ? "Assinatura, com desempate por ID crescente. Registros sem data válida ficam no fim."
            : "Sequência da fonte, sem garantia de ordem de assinatura.",
          ...(datas && { semDataAssinaturaValida: datas.semDataAssinaturaValida }),
          count: registros.length,
          total: lista.length,
          ...(proximo < lista.length && {
            aviso: `Use offset=${proximo} com os mesmos filtros e ordenação para continuar.`,
          }),
          registros,
        }, derivadoSe(prov, !!datas, "Contagem de registros filtrados sem data de assinatura ISO válida."));
      } catch (e) {
        if (e instanceof RootNotFoundError) return toolError(e.message, "fonte");
        return errorFrom(e, "Erro ao consultar lista de contratações");
      }
    },
  );
}
