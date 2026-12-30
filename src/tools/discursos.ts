/**
 * Group I — Speeches (3 tools)
 * senado_discursos_senador (enum `tipo`: discursos | apartes), senado_discursos_plenario,
 * senado_discurso_texto
 * (a tabela de tipos de uso da palavra migrou para senado_tabelas_referencia em referencia.ts)
 */

import type { SenadoToolHost } from "../tool-host.js";
import { paginaProcesso } from "./pagina-processo.js";
import { dataAgendaFalas } from "./data-agenda-falas.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { codigoPositivo, errorFrom } from "../utils/validation.js";
import { colecaoOficial, RootNotFoundError } from "../utils/upstream-parse.js";
import { derivado, provenanceFor, resultWithProvenance, withFieldSources } from "../utils/provenance.js";
import { CACHE_DYNAMIC, CACHE_ON_DEMAND } from "../types.js";
import {
  camposDePeriodosNaoLidos, carimboDaJanela, fatiar, filtrarPeriodo, lerFatias, maisAntigo, paraCompacta,
  paraISO, recusarDataInvalida, recusarJanelaInvertida, validarPeriodoSenador, type Fatia,
} from "../utils/janela.js";

/**
 * Aviso anexado quando `tipo=discursos` é chamado sem período. O upstream
 * `/senador/{cod}/discursos` limita a resposta aos últimos 30 dias quando
 * `dataInicio`/`dataFim` são omitidos (documentado no próprio Metadados:
 * "Se não informar o período, serão retornados os discursos dos últimos
 * 30 dias") — o que costuma vir vazio e induzir a conclusão errada de que
 * o senador não discursou. `apartes` não tem essa janela (traz o histórico).
 */
export const DISCURSOS_SEM_PERIODO_AVISO =
  "Sem dataInicio/dataFim, a fonte retorna apenas os discursos dos últimos 30 dias — " +
  "esta lista NÃO é o histórico completo do senador. Para consultar o histórico, informe " +
  "o período explícito (AAAA-MM-DD ou AAAAMMDD), por exemplo desde o início do mandato.";

interface Leitura {
  value: ReturnType<typeof pronunciamentosDaResposta>;
  fetchedAt: string;
  caminho: string;
  fatia?: Fatia;
}

function cobertura(falhas: ReadonlyArray<{ fatia: Fatia }>, ...avisos: (string | undefined)[]) {
  const lacunas = camposDePeriodosNaoLidos(falhas);
  const aviso = [...avisos, lacunas.aviso, falhas.length ? "Total parcial, limitado aos períodos lidos. Se a cobertura mudar, reinicie na primeira página." : undefined]
    .filter(Boolean).join(" ");
  return { ...lacunas, ...(aviso ? { aviso } : {}) };
}

/** Cita só as leituras bem-sucedidas, na ordem das fatias, mesmo quando a primeira falhou. */
function fontesDasFalas(baseUrl: string, lidas: Omit<Leitura, "value">[], parcial: boolean, pedido?: string, dataset_id?: string) {
  const periodos = lidas.flatMap(l => l.fatia ? [carimboDaJanela(l.fatia.inicio, l.fatia.fim)] : []);
  const topo = provenanceFor("SENADO_LEGIS", baseUrl, lidas[0].caminho, {
    dataset_id,
    reference_period: parcial ? periodos.join(", ") : pedido,
    retrieved_at: maisAntigo(lidas.map(l => l.fetchedAt)),
  });
  const prov = withFieldSources(topo, lidas.slice(1).map((l, i) => ({
    fields: ["discursos", "total"],
    source_url: baseUrl.replace(/\/$/, "") + l.caminho,
    reference_period: periodos[i + 1],
    retrieved_at: l.fetchedAt,
  })));
  return { prov, recorte: periodos.length ? { periodosLidos: periodos } : {} };
}

/** O código da sessão leva às notas. Número e código da sessão legislativa são outras chaves. */
function idDaSessao(valor: unknown) {
  if (typeof valor !== "number" && !(typeof valor === "string" && /^\d+$/.test(valor))) return null;
  const id = Number(valor);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

const NOTA_TIPOS = "Contagens por tipo de uso da palavra calculadas sobre os registros lidos após os filtros e antes da paginação.";
const CRITERIO_ORADORES = "Cada codigoParlamentar válido conta uma vez entre todos os tipos de pronunciamento dos períodos lidos, antes da paginação.";

export function contarFalas(
  itens: ReadonlyArray<{ tipoUsoPalavra?: unknown; codigoSessao?: number | null; codigoParlamentar?: number | null }>,
  tipo: string, plenario?: { parcial: boolean },
) {
  const totais = new Map<string | null, number>();
  // Mesmo conjunto para todas as sessões e meses. A rota por senador não traz
  // o código individual em cada item e não participa desta contagem.
  const oradores = plenario ? new Set<number>() : null;
  let semCodigo = 0;
  let temSessao = false;
  for (const item of itens) {
    const chave = typeof item.tipoUsoPalavra === "string" ? item.tipoUsoPalavra.trim() || null : null;
    totais.set(chave, (totais.get(chave) ?? 0) + 1);
    temSessao ||= item.codigoSessao != null;
    if (oradores) {
      if (item.codigoParlamentar == null) semCodigo++;
      else oradores.add(item.codigoParlamentar);
    }
  }
  return {
    unidade: tipo === "apartes" ? "apartes" : "pronunciamentos",
    porTipoUsoPalavra: Array.from(totais, ([tipoUsoPalavra, total]) => ({ tipoUsoPalavra, total })),
    ...(oradores ? {
      oradoresDistintos: oradores.size,
      pronunciamentosComCodigoParlamentar: itens.length - semCodigo,
      pronunciamentosSemCodigoParlamentar: semCodigo,
      contagemOradoresCompleta: !plenario?.parcial && semCodigo === 0,
      criterioOradores: CRITERIO_ORADORES,
    } : {}),
    ...(temSessao ? {
      comoConsultarNotas: "Em senado_notas_taquigraficas, use tipo=sessao e id igual a codigoSessao. A cobertura das notas varia por sessão.",
    } : {}),
  };
}

/**
 * Monta o payload de `senado_discursos_senador`, anexando `aviso` quando
 * `tipo=discursos` foi consultado sem período (janela upstream de 30 dias —
 * ver DISCURSOS_SEM_PERIODO_AVISO).
 */
export function buildDiscursosSenadorResult(
  codigoSenador: number,
  tipo: string,
  discursos: any[],
  temPeriodo: boolean,
  falhas: ReadonlyArray<{ fatia: Fatia }> = [],
  pag: { limite: number; pagina: number; casa?: string; dataInicio?: string; dataFim?: string } = { limite: 50, pagina: 1 },
): Record<string, unknown> {
  // Paginado desde a varredura de lacunas de 30/11/2026: os apartes de uma carreira longa (Renan
  // Calheiros, código 70) chegavam a 80 mil caracteres, no limite do que o cliente recebe.
  const { aviso: avisoPagina, ...pagina } = paginarDiscursos(discursos, pag.limite, pag.pagina,
    { ...pag, codigoSenador, tipo });
  return {
    codigoSenador,
    tipo,
    ...pagina,
    ...contarFalas(discursos, tipo),
    ...(tipo === "apartes" ? {
      criterioApartes: "codigoSenador e nomeAparteante identificam quem fez o aparte. O código do pronunciamento, o tipo, o resumo e a íntegra se referem à fala do orador principal, identificado por codigoParlamentar e nomeParlamentar quando disponíveis.",
    } : {}),
    ...cobertura(falhas, tipo === "discursos" && !temPeriodo ? DISCURSOS_SEM_PERIODO_AVISO : undefined, avisoPagina),
  };
}

/**
 * Pronunciamentos (ou apartes) de uma resposta de `/senador/{cod}/{tipo}`, com o nome do
 * parlamentar — que a fonte manda uma vez só, em Parlamentar.IdentificacaoParlamentar — em cada item.
 */
export function pronunciamentosDaResposta(response: unknown, tipo: string, codigoSenador?: number) {
  const r = response as any;
  const raiz = tipo === "apartes" ? r?.ApartesParlamentar : r?.DiscursosParlamentar;
  const id = raiz?.Parlamentar?.IdentificacaoParlamentar;
  if (codigoSenador !== undefined && id?.CodigoParlamentar !== undefined &&
      codigoPositivo(id.CodigoParlamentar) !== codigoSenador) {
    throw new RootNotFoundError("identificação do parlamentar nos pronunciamentos");
  }
  // Para um dia sem falas a fonte identifica o parlamentar e devolve o
  // contêiner nulo. A chave ausente, uma folha nula ou outro ID não provam vazio.
  if (tipo === "discursos" && codigoSenador !== undefined &&
      codigoPositivo(id?.CodigoParlamentar) === codigoSenador &&
      raiz?.Parlamentar?.Pronunciamentos === null) return [];
  const nomeParlamentar = id?.NomeParlamentar ?? null;
  const caminhos = tipo === "apartes"
    ? ["ApartesParlamentar.Parlamentar.Apartes.Aparte", "Apartes.Aparte"]
    : ["DiscursosParlamentar.Parlamentar.Pronunciamentos.Pronunciamento", "Pronunciamentos.Pronunciamento"];
  return colecaoOficial(response, caminhos, "pronunciamentos do senador")
    .map((item: any) => {
      const d = parseDiscursoResumo(item);
      if (tipo !== "apartes") return { ...d, nomeParlamentar: d.nomeParlamentar ?? nomeParlamentar };
      // A identificação no cabeçalho é do aparteante. O registro descreve o discurso aparteado.
      const orador = item.Orador ?? item.Pronunciamento?.Orador;
      return {
        ...d,
        nomeAparteante: nomeParlamentar,
        codigoParlamentar: codigoPositivo(orador?.CodigoParlamentar),
        nomeParlamentar: orador?.NomeParlamentar || null,
        partido: orador?.SiglaPartidoParlamentarNaData || d.partido,
        uf: orador?.UfParlamentarNaData || d.uf,
      };
    });
}

/** Discursos de uma resposta de `/plenario/lista/discursos/{di}/{df}` (v4: Sessoes.Sessao[].Pronunciamentos). */
export function discursosDoPlenario(response: unknown) {
  // Sessoes nulo é o vazio conhecido (BUG-024). Uma chave renomeada deixa a leitura incompleta.
  if ((response as any)?.DiscursosSessao?.Sessoes === null) return [];
  const sessoes = colecaoOficial(response, ["DiscursosSessao.Sessoes.Sessao"], "sessões do plenário");
  return sessoes.flatMap(s => colecaoOficial(s, ["Pronunciamentos.Pronunciamento"], "pronunciamentos da sessão")
    .map(p => ({ ...parseDiscursoPlenario(p), codigoSessao: idDaSessao(s.CodigoSessao) })));
}

/**
 * Página de `senado_discursos_plenario`. Até a 3.27.0 a tool devolvia o período
 * inteiro: um único dia de plenário cheio (08/11/2023, 118 pronunciamentos)
 * dava 228 mil caracteres, o cliente recusava a resposta e o modelo não
 * conseguia dizer nem QUANTOS discursos houve (achado da avaliação de
 * respostas, camada 4b, 30/11/2026). `total` responde a contagem sem precisar
 * de todas as páginas; `aviso` só quando há mais do que veio.
 */
export function paginarDiscursos<T>(todos: T[], limite: number, pagina: number, filtros: Record<string, unknown> = {}) {
  const { itens: discursos, ...cabecalho } = paginaProcesso(todos, { ...filtros, limite, pagina }, limite);
  const unidade = filtros.tipo === "apartes" ? "apartes" : "pronunciamentos";
  return {
    ...cabecalho,
    ...(cabecalho.temMais && {
      aviso: `Exibindo ${discursos.length} de ${todos.length} ${unidade}. Copie argumentosProximaPagina (pagina=${pagina + 1}) sem mudar o limite.`,
    }),
    discursos,
  };
}

/** Parse a speech summary from the senator or plenary speeches endpoint. */
export function parseDiscursoResumo(d: any) {
  const pronunciamento = d.Pronunciamento || d;
  return {
    codigoSessao: idDaSessao(pronunciamento.SessaoPlenaria?.CodigoSessao ?? pronunciamento.sessaoPlenaria?.codigoSessao),
    partido: pronunciamento.SiglaPartidoParlamentarNaData ?? pronunciamento.siglaPartidoParlamentarNaData ?? null,
    uf: pronunciamento.UfParlamentarNaData ?? pronunciamento.ufParlamentarNaData ?? null,
    codigo: pronunciamento.CodigoPronunciamento || pronunciamento.codigoPronunciamento || null,
    data: pronunciamento.DataPronunciamento || pronunciamento.dataPronunciamento || null,
    casa: pronunciamento.SiglaCasaPronunciamento || pronunciamento.siglaCasa || null,
    tipoUsoPalavra: pronunciamento.TipoUsoPalavra?.Descricao ||
      pronunciamento.tipoUsoPalavra || null,
    resumo: pronunciamento.TextoResumo || pronunciamento.resumo || null,
    indexacao: pronunciamento.Indexacao || pronunciamento.indexacao || null,
    url: pronunciamento.UrlTexto || pronunciamento.urlTexto || null,
    nomeParlamentar: pronunciamento.NomeParlamentar || pronunciamento.nomeParlamentar || null,
  };
}

/**
 * Parse a plenary pronouncement from the v4 service
 * (DiscursosSessao.Sessoes.Sessao[].Pronunciamentos.Pronunciamento[]) — different field
 * names from the per-senator endpoint (Data/Resumo/NomeAutor, not DataPronunciamento/...).
 */
export function parseDiscursoPlenario(p: any) {
  return {
    codigo: p.CodigoPronunciamento || p.id || null,
    data: p.Data || null,
    casa: p.Casa || null,
    tipoUsoPalavra: p.TipoUsoPalavra?.Descricao || null,
    resumo: p.Resumo || null,
    indexacao: p.Indexacao || null,
    url: p.TextoIntegral || null,
    nomeParlamentar: p.NomeAutor || null,
    codigoParlamentar: codigoPositivo(p.CodigoParlamentar),
    partido: p.Partido || null,
    uf: p.UF || null,
  };
}

export function registerDiscursosTools(server: SenadoToolHost, baseUrl: string) {
  // I1. senado_discursos_senador (tipo: discursos | apartes)
  server.tool(
    "senado_discursos_senador",
    "Lista pronunciamentos ou apartes de um senador. Sem período, discursos abrange apenas os últimos 30 dias e apartes, todo o histórico. Discursos com período são lidos ano a ano. Confira periodosNaoLidos antes de usar total. A unidade identifica o que foi contado e porTipoUsoPalavra separa categorias antes da paginação. O tipo Discurso é só uma delas. Copie argumentosProximaPagina até null, preservando o limite. trecho indica posições inclusivas a partir de 1. Em apartes, codigoSenador e nomeAparteante identificam quem fez a intervenção. nomeParlamentar e codigoParlamentar identificam o orador principal, a quem se referem o resumo e a íntegra. Partido e UF são os da data da fala, quando disponíveis. Obtenha codigoSenador em senado_listar_senadores, use codigo em senado_discurso_texto e codigoSessao como id em senado_notas_taquigraficas. Para todos os senadores no Plenário use senado_discursos_plenario.",
    {
      codigoSenador: z.number().int().positive().describe("Código único do senador"),
      tipo: z.enum(["discursos", "apartes"]).optional().default("discursos").describe("discursos = pronunciamentos próprios (padrão); apartes = intervenções em discursos de outros — altera a fonte e o conteúdo retornado"),
      casa: z.string().optional().describe("Restringe à casa: SF (Senado Federal) ou CN (Congresso Nacional); vazio traz ambas"),
      dataInicio: dataAgendaFalas.optional().describe("AAAA-MM-DD ou AAAAMMDD, como 2023-11-01. Para discursos, envie com dataFim."),
      dataFim: dataAgendaFalas.optional().describe("Fim em AAAA-MM-DD ou AAAAMMDD. Para discursos, envie com dataInicio."),
      limite: z.number().int().min(1).max(60).optional().default(50).describe("De 1 a 60 por página. Use limite=50 e mantenha nas próximas páginas."),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const invertida = params.tipo === "apartes"
          ? recusarDataInvalida(params.dataInicio, params.dataFim) ?? recusarJanelaInvertida(params.dataInicio, params.dataFim)
          : validarPeriodoSenador(params.dataInicio, params.dataFim);
        if (invertida) return invertida;
        const tipo = params.tipo ?? "discursos";
        const path = `/senador/${params.codigoSenador}/${tipo}`;
        const ler = async (qp: Record<string, string>): Promise<Leitura> => {
          const busca = new URLSearchParams(qp);
          busca.sort();
          const caminho = path + ".json" + (busca.size ? "?" + busca : "");
          const leitura = await cachedFetchWithMeta(
            "senado_discursos_senador",
            { baseUrl, codigo: params.codigoSenador, tipo, ...qp, formato: tipo === "apartes" ? 3 : 2 },
            CACHE_DYNAMIC,
            async () => pronunciamentosDaResposta(await upstreamFetch(path, qp, baseUrl), tipo, params.codigoSenador),
          );
          return { ...leitura, caminho };
        };
        const base: Record<string, string> = params.casa ? { casa: params.casa } : {};

        let leituras: Leitura[];
        let falhas: Array<{ fatia: Fatia }> = [];
        if (tipo === "apartes") {
          // The source ignores the period for apartes (always the full history, measured
          // 30/10/2026); the window is applied below, in-Worker.
          leituras = [await ler(base)];
        } else if (params.dataInicio && params.dataFim) {
          // Over 1 year the source keeps only the LAST 12 months, silently (measured 30/10/2026:
          // 2024–2026 came back from 11/11/2025 on): read one calendar year per call.
          const r = await lerFatias(fatiar(params.dataInicio, params.dataFim, "ano"), (f) =>
            ler({ ...base, dataInicio: paraCompacta(f.inicio), dataFim: paraCompacta(f.fim) }),
          );
          if (r.lidas.length === 0 && r.falhas.length > 0) throw r.falhas[0].erro;
          leituras = r.lidas.map(({ valor, fatia }) => ({ ...valor, fatia }));
          falhas = r.falhas;
        } else {
          leituras = [await ler(base)];
        }
        let discursos = leituras.flatMap(l => l.value);
        if (tipo === "apartes") discursos = filtrarPeriodo(discursos, (d) => d.data, params.dataInicio, params.dataFim);
        const pedido = params.dataInicio && params.dataFim ? carimboDaJanela(params.dataInicio, params.dataFim)
          : params.dataInicio ? `desde ${paraISO(params.dataInicio)}`
          : params.dataFim ? `até ${paraISO(params.dataFim)}` : undefined;
        const { prov, recorte } = fontesDasFalas(baseUrl, leituras, falhas.length > 0, pedido,
          `codigoParlamentar=${params.codigoSenador}; tipo=${tipo}`);
        const pagina = buildDiscursosSenadorResult(
          params.codigoSenador, tipo, discursos, Boolean(params.dataInicio || params.dataFim),
          falhas, { ...params, limite: params.limite ?? 50, pagina: params.pagina ?? 1 },
        );
        return resultWithProvenance({ ...pagina, ...recorte }, derivado(prov, NOTA_TIPOS));
      } catch (e) {
        return errorFrom(e, "Erro ao obter pronunciamentos do senador");
      }
    },
  );

  // I2. senado_discursos_plenario
  server.tool(
    "senado_discursos_plenario",
    "Para um dia, repita a data em dataInicio e dataFim. Para contar e dar dois exemplos, use limite=2 e incluirIndexacao=false. Confira a cobertura. Copie argumentosProximaPagina até null sem mudar o limite (padrão 20, máximo 35). trecho indica posições inclusivas a partir de 1. count conta a página. Nos períodos lidos, total conta pronunciamentos, oradoresDistintos conta códigos parlamentares únicos e porTipoUsoPalavra separa os tipos, inclusive Discurso. Confira contagemOradoresCompleta, periodosNaoLidos e aviso. Os totais se repetem nas páginas. Para a íntegra use codigo em senado_discurso_texto. Para notas use codigoSessao como id em senado_notas_taquigraficas. Por parlamentar use senado_discursos_senador.",
    {
      dataInicio: dataAgendaFalas.describe("Início em AAAA-MM-DD ou AAAAMMDD, por exemplo 2023-11-08."),
      dataFim: dataAgendaFalas.describe("Fim em AAAA-MM-DD ou AAAAMMDD, por exemplo 20231108."),
      limite: z.number().int().min(1).max(35).optional().default(20).describe("De 1 a 35 por página, padrão 20. Para a maior página, envie limite=35."),
      pagina: z.number().int().min(1).optional().default(1).describe("Página de pronunciamentos (padrão 1)"),
      incluirIndexacao: z.boolean().optional().describe("Padrão true. Use false para omitir só a indexação de cada fala e reduzir a resposta."),
    },
    async (params) => {
      try {
        const invertida = recusarDataInvalida(params.dataInicio, params.dataFim)
          ?? recusarJanelaInvertida(params.dataInicio, params.dataFim);
        if (invertida) return invertida;
        // The source refuses (HTTP 400, generic) a window over 1 month — fim ≤ início + 1 mês,
        // measured 30/10/2026: read one calendar month per call.
        const fatias = fatiar(params.dataInicio, params.dataFim, "mes");
        const caminho = (f: Fatia) => `/plenario/lista/discursos/${paraCompacta(f.inicio)}/${paraCompacta(f.fim)}`;
        const { lidas, falhas } = await lerFatias(fatias, (f) =>
          cachedFetchWithMeta(
            "senado_discursos_plenario",
            // A projeção anterior podia aceitar prefixos numéricos em CodigoParlamentar.
            { baseUrl, dataInicio: paraCompacta(f.inicio), dataFim: paraCompacta(f.fim), formato: 3 },
            CACHE_DYNAMIC,
            async () => discursosDoPlenario(await upstreamFetch(caminho(f), {}, baseUrl)),
          ),
        );
        if (lidas.length === 0 && falhas.length > 0) throw falhas[0].erro;
        const todos = lidas.flatMap(({ valor }) => valor.value);
        const contagens = contarFalas(todos, "discursos", { parcial: falhas.length > 0 });
        const avisoOradores = contagens.pronunciamentosSemCodigoParlamentar
          ? "Pronunciamentos sem código parlamentar válido entram no total, mas não identificam oradores. A contagem de oradores é mínima."
          : undefined;
        const limite = params.limite ?? 20;
        const pagina = paginarDiscursos(todos, limite, params.pagina ?? 1, params);
        const leituras = lidas.map(({ valor, fatia }) => ({ ...valor, fatia, caminho: caminho(fatia) + ".json" }));
        const { prov, recorte } = fontesDasFalas(baseUrl, leituras, falhas.length > 0,
          carimboDaJanela(params.dataInicio, params.dataFim),
          fatias.length > 1 ? `pronunciamentos do plenário em ${lidas.length} de ${fatias.length} meses` : undefined);
        const { discursos, ...resumo } = pagina;
        return resultWithProvenance(
          {
            periodo: { dataInicio: params.dataInicio, dataFim: params.dataFim },
            ...resumo,
            ...contagens,
            ...recorte,
            ...cobertura(falhas, pagina.aviso, avisoOradores),
            ...(params.incluirIndexacao === false ? {
              indexacaoIncluida: false,
              discursos: discursos.map(({ indexacao: _, ...fala }) => fala),
            } : { discursos }),
          },
          derivado(prov, NOTA_TIPOS + " Oradores contados por códigos parlamentares distintos."),
        );
      } catch (e) {
        return errorFrom(e, "Erro ao obter discursos do plenário");
      }
    },
  );

  // I3. senado_discurso_texto
  // This endpoint returns plain text, not JSON. Use direct fetch with cachedFetch.
  server.tool(
    "senado_discurso_texto",
    "Obtém o texto integral de um único pronunciamento pelo `codigoPronunciamento`. Retorna `{ codigoPronunciamento, texto }`, onde `texto` é a transcrição completa (string, podendo ter dezenas de KB — não é truncada nem paginada); `codigo` inexistente ou discurso sem texto retorna erro. Obtenha o `codigoPronunciamento` antes via `senado_discursos_senador` ou `senado_discursos_plenario` (campo `codigo`). Para apenas listar/filtrar discursos (resumo, data, autor) use aquelas ferramentas; esta traz o texto de um discurso já identificado.",
    {
      codigoPronunciamento: z.number().int().positive().describe("Código do pronunciamento (campo `codigo` de senado_discursos_senador ou senado_discursos_plenario); um por discurso"),
    },
    async (params) => {
      try {
        const { value: texto, fetchedAt } = await cachedFetchWithMeta<string>(
          "senado_discurso_texto",
          { codigo: params.codigoPronunciamento },
          CACHE_ON_DEMAND,
          async () => {
            // This endpoint serves ONLY text/plain; the ".json" suffix (or Accept:
            // application/json) forces content negotiation to JSON -> HTTP 406. No suffix
            // + Accept including text/plain -> 200. Pelo `upstreamFetch` em modo texto
            // desde a 3.11.0 (antes: `fetch` cru, sem retry nem contagem no `retrieval`).
            const text = (await upstreamFetch(
              `/discurso/texto-integral/${params.codigoPronunciamento}`,
              {},
              baseUrl,
              { noJsonSuffix: true, text: true, accept: "text/plain, application/json" },
            )) as string;
            // Try to parse as JSON first — API might wrap the text
            try {
              const json = JSON.parse(text);
              // If it's an object with a text field, extract it
              if (json && typeof json === "object") {
                return json.TextoIntegral || json.textoIntegral || json.texto || text;
              }
              return text;
            } catch {
              // Not JSON — return raw text
              return text;
            }
          },
        );
        const prov = provenanceFor(
          "SENADO_LEGIS", baseUrl, `/discurso/texto-integral/${params.codigoPronunciamento}`,
          { dataset_id: `codigoPronunciamento=${params.codigoPronunciamento}`, retrieved_at: fetchedAt },
        );
        return resultWithProvenance(
          { codigoPronunciamento: params.codigoPronunciamento, texto },
          prov,
        );
      } catch (e) {
        return errorFrom(e, "Erro ao obter texto do discurso");
      }
    },
  );
}
