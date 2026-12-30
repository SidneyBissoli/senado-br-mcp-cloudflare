/**
 * Group D — Votes (3 tools)
 * senado_obter_votacao, senado_votos_materia, senado_search_votacoes
 *
 * Todos usam o endpoint /votacao (API nova, camelCase, datas ISO), exceto votos_materia
 * que faz a ponte por codigoMateria. search_votacoes absorve o que eram listar_votacoes
 * (janela por ano/mês via dataInicio/dataFim) e votacoes_recentes (parâmetro `dias`).
 */

import { compararTurnos } from "./comparar-turnos.js";
import type { SenadoToolHost } from "../tool-host.js";
import { paginar } from "../utils/paginar.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { toolError, errorFrom, buildParams, ensureArray } from "../utils/validation.js";
import { paginarPorTamanho } from "../utils/paginar-tamanho.js";
import { classeDoVoto, computarPlacar } from "../utils/placar.js";
import { NOTA_DERIVACAO_PLACAR, derivadoSe, provenanceFor, resultWithProvenance, type Provenance } from "../utils/provenance.js";
import { CACHE_ON_DEMAND } from "../types.js";
import {
  camposDePeriodosNaoLidos, carimboDaJanela, lerPorAno, maisAntigo, recusarJanelaInvertida, recusarDataInvalida, hojeEmBrasilia, somarDias,
} from "../utils/janela.js";

/** Convert YYYYMMDD → YYYY-MM-DD (required by /votacao endpoint). */
export function toISODate(yyyymmdd: string): string {
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

/** Format Date as YYYY-MM-DD. */
export function formatISO(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Last day of a month. */
export function lastDayOfMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

/** Single-letter result codes returned by /votacao (OBS-4). */
export const RESULTADO_VOTACAO: Record<string, string> = {
  A: "Aprovada",
  R: "Rejeitada",
  P: "Prejudicada",
};

/**
 * Expand the raw `resultadoVotacao` code into a human/LLM-friendly label (OBS-4),
 * keeping the raw code in `resultadoCodigo`. Unknown codes (or already-expanded
 * text) pass through unchanged as `resultado`.
 */
export function expandirResultado(code: any): { resultado: string | null; resultadoCodigo: string | null } {
  if (code == null || code === "") return { resultado: null, resultadoCodigo: null };
  const raw = String(code).trim();
  return { resultado: RESULTADO_VOTACAO[raw.toUpperCase()] ?? raw, resultadoCodigo: raw };
}

/**
 * Provenance of a plenary vote response (contract v1.3): `derived` only when at least one item's
 * tally was counted from the nominal votes (`placarComputado`); totals the source publishes are
 * copied and do not mark the block.
 */
export const provenanceDaVotacao = (prov: Provenance, votacoes: ReadonlyArray<{ placarComputado?: boolean }>): Provenance =>
  derivadoSe(prov, votacoes.some((v) => v.placarComputado === true), NOTA_DERIVACAO_PLACAR);

/** Parse a single vote item from the /votacao endpoint (flat camelCase). */
export function parseVotacaoItem(v: any, includeVotos = false, votosParciais = false) {
  const votosRaw = Array.isArray(v.votos) ? v.votos : [];
  let totalSim = v.totalVotosSim ?? null;
  let totalNao = v.totalVotosNao ?? null;
  let totalAbstencao = v.totalVotosAbstencao ?? null;
  let placarComputado = false;
  // Open roll calls return null totals but still carry votos[]; recompute the tally
  // (counting only Sim/Nao/Abstencao and excluding non-vote codes like P-NRV/AP/LS).
  if (!votosParciais && v.votacaoSecreta !== "S" && totalSim == null && totalNao == null && totalAbstencao == null && votosRaw.length > 0) {
    const placar = computarPlacar(votosRaw);
    if (placar.sim + placar.nao + placar.abstencao > 0) {
      totalSim = placar.sim;
      totalNao = placar.nao;
      totalAbstencao = placar.abstencao;
      placarComputado = true;
    }
  }
  const { resultado, resultadoCodigo } = expandirResultado(v.resultadoVotacao);
  const result: any = {
    codigoSessao: v.codigoSessao || null,
    codigoVotacao: v.codigoSessaoVotacao || null,
    data: v.dataSessao ? v.dataSessao.split("T")[0] : "",
    materia: v.identificacao || (v.sigla ? `${v.sigla} ${v.numero}/${v.ano}` : null),
    codigoMateria: v.codigoMateria || null,
    ementa: v.ementa || null,
    descricao: v.descricaoVotacao || null,
    resultado,
    resultadoCodigo,
    totalSim,
    totalNao,
    totalAbstencao,
    ...(placarComputado ? { placarComputado: true } : {}),
    secreta: v.votacaoSecreta === "S",
  };
  if (includeVotos && votosRaw.length > 0) {
    result.votos = votosRaw.map((vt: any) => ({
      codigoSenador: vt.codigoParlamentar || 0,
      nomeSenador: vt.nomeParlamentar || "",
      partido: vt.siglaPartidoParlamentar || null,
      uf: vt.siglaUFParlamentar || null,
      voto: vt.descricaoVotoParlamentar || vt.siglaVotoParlamentar || "",
      classe: classeDoVoto(vt.siglaVotoParlamentar || vt.descricaoVotoParlamentar, result.secreta),
    }));
  }
  return result;
}

/**
 * Os DOIS espaços de numeração que o item de `/votacao` carrega ao mesmo tempo.
 *
 * | campo da fonte        | exemplo  | o que é                          |
 * |-----------------------|----------|----------------------------------|
 * | `codigoSessao`        | 581816   | a sessão plenária (6 dígitos)    |
 * | `codigoSessaoVotacao` | 7101     | a votação dentro dela (4 dígitos)|
 *
 * `/votacao` só filtra pelo primeiro: medido em 24/09/2026,
 * `?codigoSessao=581816` devolve 3 votações e 81 votos nominais, enquanto
 * `?codigoSessao=7101` devolve `[]`. E a fonte **ignora filtro desconhecido**
 * em vez de recusá-lo — `?codigoSessaoVotacao=7101` devolve a base inteira
 * (1,77 MB) —, então não existe filtro server-side pelo código da votação:
 * resolver é do nosso lado ([[esquema-que-nao-recusa-responde-outra-pergunta]]).
 */
export const CAMPO_SESSAO = "codigoSessao";
export const CAMPO_VOTACAO = "codigoSessaoVotacao";

/**
 * Acha, numa lista crua de `/votacao`, o item cujo `codigoSessaoVotacao` é
 * `codigo`. Devolve `undefined` quando não está na janela.
 *
 * Existe separada do handler para a guarda poder exercitá-la sem montar URL —
 * o conferidor não pode reusar o caminho do defeito
 * ([[guarda-que-reusa-o-padrao-do-defeito]]).
 */
export function acharPorCodigoVotacao(lista: unknown, codigo: number): any | undefined {
  return ensureArray(lista).find((v: any) => {
    const bruto = v?.[CAMPO_VOTACAO];
    if (bruto === null || bruto === undefined || bruto === "") return false;
    return Number(bruto) === codigo;
  });
}

const paginaDeVotos = {
  pagina: z.number().int().positive().default(1).describe("Página de votações. Siga proximaPagina até null."),
  limite: z.number().int().min(1).max(100).default(50).describe("Máximo de votações por página. Mantenha o mesmo limite ao continuar."),
};

function dadosDeVotacoes(votacoes: ReturnType<typeof parseVotacaoItem>[], limite: number, pagina: number,
  chave: { codigoSessao: number } | { codigoMateria: number }) {
  const { itens, ...cabecalho } = paginarPorTamanho(votacoes, limite, pagina, "votações", "votos");
  // Conserva a forma direta para a votação única, inclusive na busca por ano.
  if ("codigoSessao" in chave && votacoes.length === 1 && itens.length === 1) {
    return { ...itens[0], ...cabecalho };
  }
  return { ...chave, ...cabecalho, votacoes: itens };
}

export function registerVotacoesTools(server: SenadoToolHost, baseUrl: string) {
  // D3. senado_obter_votacao
  server.tool(
    "senado_obter_votacao",
    "Obtém detalhes de uma votação de **plenário**, incluindo votos nominais. `codigoVotacao` aceita OS DOIS códigos que a fonte publica para a mesma votação: o `codigoVotacao` de 4 dígitos (ex.: 7101 — o que `senado_search_votacoes` e `senado_votacoes_senador` devolvem nesse campo) ou o `codigoSessao` de 6 dígitos da sessão plenária (ex.: 581816). Com o código da votação retorna aquela votação; com o da sessão retorna `{ codigoSessao, count, votacoes }` com as votações da página e total de decisões. Siga proximaPagina com o mesmo limite e reúna votos por código e trecho.inicio. Só classe=divulgado revela o voto. Participação e outros registros não indicam a escolha. Cada votação traz placar, `resultado` legível + `resultadoCodigo` bruto, `secreta` e `votos[]` (`codigoSenador`, `nomeSenador`, `partido`, `uf`, `voto`). Resolver o código de 4 dígitos exige varrer uma janela temporal: por padrão a janela recente da fonte (~12 meses); para votação mais antiga informe `ano`. Código que não existe em nenhum dos dois espaços retorna erro — nunca lista vazia. Atenção: códigos de `senado_votacao_comissao` e o `codigoVotacao` de `senado_orientacao_bancada` pertencem a OUTROS espaços de numeração e não são válidos aqui.",
    {
      ...paginaDeVotos,
      codigoVotacao: z.number().int().positive().describe("Código da votação (4 dígitos, ex. 7101) OU o codigoSessao da sessão plenária (6 dígitos, ex. 581816) — os dois são aceitos"),
      ano: z.number().int().min(1990).max(2100).optional().describe("Só para código de votação de 4 dígitos ANTERIOR aos últimos ~12 meses: o ano em que a votação ocorreu, para abrir a janela de busca"),
    },
    async (params) => {
      try {
        const codigo = params.codigoVotacao;
        // PASSO 1 — tentar como codigoSessao, o ÚNICO filtro que a fonte honra.
        const qp = { [CAMPO_SESSAO]: String(codigo) };
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_obter_votacao",
          { codigo },
          CACHE_ON_DEMAND,
          () => upstreamFetch("/votacao", qp, baseUrl),
        );
        const votacoes = ensureArray(response).map((v: any) => parseVotacaoItem(v, true));
        if (votacoes.length > 0) {
          const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/votacao", {
            dataset_id: `${CAMPO_SESSAO}=${codigo}`,
            reference_period: votacoes[0]?.data || undefined,
            retrieved_at: fetchedAt,
          });
          return resultWithProvenance(
            dadosDeVotacoes(votacoes, params.limite, params.pagina, { codigoSessao: codigo }),
            provenanceDaVotacao(prov, votacoes),
          );
        }

        // PASSO 2 — vazio não é resposta: o número pode ser do OUTRO espaço.
        // Até 24/09/2026 o handler paravaaqui e devolvia `{count: 0}` — para
        // 7101, que é a votação do PLP 124/2022 com 69 Sim. Pior que zero
        // calado: indistinguível do zero de um id inventado.
        const janela: Record<string, string> = params.ano
          ? { dataInicio: `${params.ano}-01-01`, dataFim: `${params.ano}-12-31` }
          : {};
        const { value: cru, fetchedAt: fetchedAtJanela } = await cachedFetchWithMeta(
          "senado_obter_votacao_janela",
          janela,
          CACHE_ON_DEMAND,
          () => upstreamFetch("/votacao", janela, baseUrl),
        );
        const achado = acharPorCodigoVotacao(cru, codigo);
        if (achado) {
          const votacao = parseVotacaoItem(achado, true);
          return resultWithProvenance(
            dadosDeVotacoes([votacao], params.limite, params.pagina, { codigoSessao: votacao.codigoSessao }),
            provenanceDaVotacao(provenanceFor("SENADO_LEGIS", baseUrl, "/votacao", {
              dataset_id: `${CAMPO_VOTACAO}=${codigo}`,
              reference_period: votacao.data || undefined,
              retrieved_at: fetchedAtJanela,
            }), [votacao]),
          );
        }

        // PASSO 3 — não está em nenhum dos dois espaços: ausência TIPADA.
        const ondeProcurou = params.ano
          ? `no ano ${params.ano}`
          : "na janela recente da fonte (~12 meses)";
        return toolError(
          `Não existe votação de plenário com o código ${codigo}: ele não é ` +
            `codigoSessao de nenhuma sessão nem codigoVotacao ${ondeProcurou}.` +
            (params.ano
              ? " Confira o ano e o código em senado_search_votacoes."
              : " Se a votação é anterior, informe o `ano`; ou obtenha o código em" +
                " senado_search_votacoes. O `codigoVotacao` de senado_orientacao_bancada" +
                " pertence a outro espaço de numeração e não é aceito aqui."),
          "nao_encontrado",
        );
      } catch (e) {
        return errorFrom(e, "Votação não encontrada");
      }
    },
  );

  // D4. senado_votos_materia (migrated to v3 /votacao?codigoMateria — legacy endpoint deprecated)
  server.tool(
    "senado_votos_materia",
    "Para comparar os dois turnos nominais de uma PEC, use compararTurnos=true. Leia comparacao na primeira página, null se não houver par inequívoco e público. Obtém as votações de uma matéria pelo `codigoMateria`. Siga proximaPagina com o mesmo limite. Se houver trecho, reúna votos por código e posição. Só classe=divulgado indica a escolha. Retorna `{ codigoMateria, total, count, votacoes }`, cada item com `data`, `descricao`, `resultado` e placar (`totalSim`/`totalNao`/`totalAbstencao`); com `incluirVotos: true` (padrão false) acrescenta `votos[]` (nome, partido, uf e voto de cada senador). Obtenha o `codigoMateria` via `senado_buscar_materias` ou `senado_obter_materia`.",
    {
      ...paginaDeVotos,
      codigoMateria: z.number().int().positive().describe("Código único da matéria"),
      compararTurnos: z.boolean().optional().describe("Compara por código parlamentar sem exigir incluirVotos. Ausência de registro não é abstenção."),
      incluirVotos: z.boolean().optional().default(false).describe("Incluir votos nominais de cada senador"),
    },
    async (params) => {
      try {
        const { value: response, fetchedAt } = await cachedFetchWithMeta(
          "senado_votos_materia",
          { codigo: params.codigoMateria },
          CACHE_ON_DEMAND,
          () => upstreamFetch("/votacao", { codigoMateria: String(params.codigoMateria) }, baseUrl),
        );
        const votacoes = ensureArray(response).map((v: any) =>
          parseVotacaoItem(v, params.incluirVotos ?? false),
        );
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/votacao", {
          dataset_id: `codigoMateria=${params.codigoMateria}`,
          reference_period: votacoes[0]?.data || undefined,
          retrieved_at: fetchedAt,
        });
        const dados = dadosDeVotacoes(votacoes, params.limite, params.pagina, { codigoMateria: params.codigoMateria });
        const comparar = params.compararTurnos && params.pagina === 1;
        if (!comparar) return resultWithProvenance(dados, provenanceDaVotacao(prov, votacoes));
        const nominais = params.incluirVotos ? votacoes : ensureArray(response).map(v => parseVotacaoItem(v, true));
        const comparacao = compararTurnos(nominais, params.codigoMateria);
        return resultWithProvenance({ comparacao, ...dados }, derivadoSe(prov, true,
          "Comparação de registros nominais dos turnos da PEC pelo código parlamentar." +
          (votacoes.some(v => v.placarComputado) ? " " + NOTA_DERIVACAO_PLACAR : "")));
      } catch (e) {
        return errorFrom(e, "Erro ao obter votações da matéria");
      }
    },
  );

  // D5. senado_search_votacoes (GET /votacao — busca/listagem flexível do plenário)
  server.tool(
    "senado_search_votacoes",
    "Busca e lista votações do plenário combinando critérios opcionais. Janela temporal: informe `dias` (últimos N dias, 1-365) para atividade recente, OU `dataInicio`/`dataFim` (YYYYMMDD) para um período arbitrário — para um ano inteiro use `dataInicio: \"AAAA0101\"` e `dataFim: \"AAAA1231\"`. Demais filtros: `idProcesso`, `codigoMateria`, `sigla`/`numero`/`ano` da matéria, `codigoParlamentar` e `siglaVotoParlamentar`. Retorna `{ total, count, pagina, aviso?, votacoes }` ordenadas da mais recente para a mais antiga — `total` é o nº de votações do filtro, `count` o da página (`limite` padrão 50, máx. 100, `pagina`); cada item traz `codigoSessao`, `data`, `materia`, `codigoMateria`, `resultado` e placar (`totalSim`/`totalNao`/`totalAbstencao`), sem votos nominais. Com filtro de parlamentar ou voto, só há placar quando a fonte informa os totais coletivos. Use `senado_obter_votacao` com codigoVotacao e ano da decisão para o detalhe individual. Para a sessão inteira, passe o código da sessão em codigoVotacao e siga proximaPagina até o fim.",
    {
      dias: z.number().int().min(1).max(365).optional().describe("Janela: votações dos últimos N dias (ignorado se dataInicio/dataFim forem informados)"),
      dataInicio: z.string().regex(/^\d{8}$/).optional().describe("Data início (YYYYMMDD)"),
      dataFim: z.string().regex(/^\d{8}$/).optional().describe("Data fim (YYYYMMDD)"),
      idProcesso: z.number().int().optional().describe("ID do processo legislativo"),
      codigoMateria: z.number().int().optional().describe("Código da matéria"),
      sigla: z.string().optional().describe("Sigla do tipo de matéria"),
      numero: z.number().int().optional().describe("Número da matéria"),
      ano: z.number().int().optional().describe("Ano do NÚMERO da matéria (o 2019 de 'PEC 45/2019'), com `sigla` e `numero`; não é o ano das votações: para votações de um ano use `dataInicio`/`dataFim`"),
      codigoParlamentar: z.number().int().optional().describe("Código do parlamentar"),
      siglaVotoParlamentar: z.string().optional().describe("Tipo de voto do parlamentar"),
      limite: z.number().int().min(1).max(100).optional().default(50).describe("Máximo de votações por página (padrão 50, máx. 100) — um ano passa de 100"),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const invalida = recusarDataInvalida(params.dataInicio, params.dataFim);
        if (invalida) return invalida;
        const invertida = recusarJanelaInvertida(params.dataInicio, params.dataFim);
        if (invertida) return invertida;
        let di = params.dataInicio ? toISODate(params.dataInicio) : undefined;
        let df = params.dataFim ? toISODate(params.dataFim) : undefined;
        if (params.dias && !di && !df) {
          df = hojeEmBrasilia();
          di = somarDias(df, 1 - params.dias);
        }
        const padrao = !(di && df) && [params.idProcesso, params.codigoMateria, params.numero,
          params.ano, params.codigoParlamentar].every(v => v === undefined);
        const recorte = padrao
          ? `Últimos 12 meses até ${hojeEmBrasilia()} (padrão documentado${di || df ? ", uma única data informada" : ""})`
          : undefined;
        const ler = (janela: { dataInicio?: string; dataFim?: string }) => {
          const qp = buildParams({
            ...janela,
            idProcesso: params.idProcesso,
            codigoMateria: params.codigoMateria,
            sigla: params.sigla,
            numero: params.numero,
            ano: params.ano,
            codigoParlamentar: params.codigoParlamentar,
            siglaVotoParlamentar: params.siglaVotoParlamentar,
          });
          return cachedFetchWithMeta("senado_search_votacoes", qp, CACHE_ON_DEMAND, () => upstreamFetch("/votacao", qp, baseUrl));
        };
        const { leituras, falhas } = await lerPorAno(di, df, ler);
        const parciais = params.codigoParlamentar != null || !!params.siglaVotoParlamentar;
        const votacoes = leituras
          .flatMap((l) => ensureArray(l.value))
          .map((v: any) => parseVotacaoItem(v, false, parciais))
          .sort((a, b) => (b.data || "").localeCompare(a.data || ""));
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, "/votacao", {
          reference_period: di && df ? carimboDaJanela(di, df) : recorte || di || df || undefined,
          retrieved_at: maisAntigo(leituras.map((l) => l.fetchedAt)),
        });
        const { itens, ...pagina } = paginar(votacoes, params.limite ?? 50, params.pagina ?? 1, "votações", "ou reduza o período");
        const avisoPlacar = parciais && itens.some(v => v.totalSim == null || v.totalNao == null || v.totalAbstencao == null)
          ? "Placar coletivo indisponível onde faltam totais. O filtro recorta os votos individuais. Repita a busca sem codigoParlamentar e sem siglaVotoParlamentar para consultar o plenário."
          : undefined;
        const lacunas = camposDePeriodosNaoLidos(falhas);
        const aviso = [recorte && `${recorte}. O total pode ser parcial. Informe dataInicio e dataFim para fixar o período.`, pagina.aviso, lacunas.aviso].filter(Boolean).join(" ");
        return resultWithProvenance(
          { ...pagina, votacoes: itens, ...lacunas, ...(aviso && { aviso }), ...(avisoPlacar && { avisoPlacar }) },
          provenanceDaVotacao(prov, itens),
        );
      } catch (e) {
        return errorFrom(e, "Erro na busca de votações");
      }
    },
  );
}
