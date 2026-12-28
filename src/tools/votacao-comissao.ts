/**
 * Group M — VotacaoComissao / Committee Voting (1 tool)
 * senado_votacao_comissao (enum `por`: comissao | senador | materia)
 */

import type { SenadoToolHost } from "../tool-host.js";
import { paginarPorTamanho } from "../utils/paginar-tamanho.js";
import { z } from "zod";
import { cachedFetchWithMeta } from "../cache/manager.js";
import { upstreamFetch } from "../throttle/upstream.js";
import { toolError, errorFrom, buildParams, codigoPositivo, ensureArray } from "../utils/validation.js";
import { digArrayRoot } from "../utils/upstream-parse.js";
import { provenanceFor, resultWithProvenance } from "../utils/provenance.js";
import { CACHE_DYNAMIC } from "../types.js";
import { carimboDaJanela, paraISO, recusarDataInvalida, recusarJanelaInvertida } from "../utils/janela.js";

const VOTACAO_COMISSAO_ROOT = [["VotacoesComissao", "Votacoes", "Votacao"]];

/** Zero é um total válido. Uma lacuna não equivale a zero. */
function totalPublicado(valor: unknown): number | null {
  if (typeof valor !== "number" && (typeof valor !== "string" || !/^[0-9]+$/.test(valor))) return null;
  const n = Number(valor);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

// As rotas não atestam a completude do vetor nominal. Mesmo na CCJ há listas
// repetidas e abstenções cuja recontagem diverge da publicação.
export function placarDaComissao(votacao: any) {
  return {
    totalSim: totalPublicado(votacao.TotalVotosSim),
    totalNao: totalPublicado(votacao.TotalVotosNao),
    totalAbstencao: totalPublicado(votacao.TotalVotosAbstencao),
  };
}

export function parseVotacaoComissao(v: any) {
  const votacao = v.Votacao || v;
  const votos = ensureArray(votacao.Votos?.Voto ?? votacao.votos).map((vt: any) => ({
    codigoSenador: codigoPositivo(vt.CodigoParlamentar ?? vt.codigoParlamentar),
    nome: vt.NomeParlamentar || vt.nomeParlamentar || null,
    partido: vt.SiglaPartidoParlamentar || vt.SiglaPartido || vt.siglaPartido || null,
    voto: vt.QualidadeVoto || vt.DescricaoVoto || vt.descricaoVoto || vt.Voto || vt.voto || null,
  }));
  const reuniao = votacao.CodigoReuniao ?? votacao.codigoReuniao;
  return {
    codigo: votacao.CodigoVotacao || votacao.codigoVotacao || null,
    data: votacao.DataHoraInicioReuniao || votacao.DataVotacao || votacao.Data || null,
    comissao: votacao.SiglaColegiado || votacao.SiglaComissao || votacao.siglaComissao || null,
    reuniao: reuniao ?? null,
    codigoReuniao: codigoPositivo(reuniao),
    materia: votacao.IdentificacaoMateria || votacao.DescricaoIdentificacaoMateria || null,
    descricao: votacao.DescricaoVotacao || votacao.descricaoVotacao || null,
    ...placarDaComissao(votacao),
    votos,
  };
}

type Votacao = ReturnType<typeof parseVotacaoComissao>;

function votoIndividual(v: Votacao, codigo: number) {
  const registros = v.votos.filter(voto => voto.codigoSenador === codigo);
  const voto = registros[0]?.voto;
  return registros.length === 1 && typeof voto === "string" && voto.trim() ? voto : null;
}

/** A URL preserva os filtros pedidos. O selo identifica a data das reuniões exibidas. */
export function periodoDasReunioes(itens: Votacao[], inicio?: string, fim?: string) {
  const janela = inicio && fim ? carimboDaJanela(inicio, fim) : undefined;
  const dias = itens.map(v => diaDaReuniao(v.data));
  if (!dias.length || dias.includes("")) return janela;
  dias.sort();
  const primeira = dias[0];
  const ultima = dias[dias.length - 1];
  return primeira === ultima ? primeira : carimboDaJanela(primeira, ultima);
}

function diaDaReuniao(data: unknown): string {
  if (typeof data !== "string") return "";
  const dia = paraISO(data.slice(0, 10));
  return recusarDataInvalida(dia) ? "" : dia;
}

/** A origem pode ignorar a janela. Sem dia utilizável, a linha não comprova presença no período. */
export function filtrarPorData<T extends { data: string | null }>(itens: T[], di?: string, df?: string) {
  if (!di && !df) return itens;
  const inicio = di && paraISO(di);
  const fim = df && paraISO(df);
  return itens.filter(v => {
    const dia = diaDaReuniao(v.data);
    return dia && (!inicio || dia >= inicio) && (!fim || dia <= fim);
  });
}

export function registerVotacaoComissaoTools(server: SenadoToolHost, baseUrl: string) {
  // M1. senado_votacao_comissao (por: comissao | senador | materia)
  server.tool(
    "senado_votacao_comissao",
    "Lista votações em comissões, no máximo 25 por página. Copie `argumentosProximaPagina` para continuar. O parâmetro `por` (padrão `comissao`) define o eixo da consulta: " +
      "`por: comissao` → exige `siglaComissao`; lista as votações daquela comissão. " +
      "`por: senador` → exige `codigoSenador`; lista votações retornadas para o senador (filtro opcional `comissao`). Só atribua voto com `votoSenador` confirmado. " +
      "`por: materia` → exige `sigla`, `numero` e `ano` (ex.: PL 2630/2020); lista votações vinculadas à proposição (filtro opcional `comissao`). A fonte pode omitir emendas. Confira `avisoCobertura`. " +
      "Filtre por data da reunião com `dataInicio` e `dataFim` (AAAAMMDD). Prefira janelas de até três meses. O ano da proposição identifica a matéria. " +
      "Cada item de `votacoes` informa data e hora de início da reunião, comissão, matéria, descrição do objeto votado, `codigoReuniao` para senado_reuniao_comissao e votos com `codigoSenador` numérico. Sem código válido, a ligação fica nula. Em por=senador, `votoSenador` exige um registro nominal único com o código pedido. Confira o objeto de cada decisão, inclusive emendas. " +
      "Use somente os totais publicados (`totalSim`, `totalNao`, `totalAbstencao`). Valor ausente fica null. A lista nominal pode ser parcial ou repetida. " +
      "O total conta votações e count conta itens desta página. Siga proximaPagina com os mesmos filtros e limite enquanto temMais. Uma votação em partes (trecho de votos ou fragmento JSON) conta uma vez. " +
      "Obtenha siglas via `senado_listar_comissoes`, `codigoSenador` via `senado_listar_senadores`; para votações no plenário use `senado_votos_materia`. Atenção: o `codigo` de cada votação de comissão pertence a um espaço de numeração próprio e NÃO é válido em `senado_obter_votacao` (que é exclusivo de plenário) — podem coincidir numericamente, mas apontam para votações diferentes.",
    {
      por: z.enum(["comissao", "senador", "materia"]).optional().default("comissao").describe("Eixo da consulta: comissao, senador ou materia"),
      siglaComissao: z.string().min(2).optional().describe("Sigla da comissão (obrigatório quando por=comissao; ex: CCJ, CAE)"),
      codigoSenador: z.number().int().positive().optional().describe("Código do senador (obrigatório quando por=senador)"),
      sigla: z.string().min(2).optional().describe("Sigla do tipo da proposição (obrigatório quando por=materia; ex: PL, PEC)"),
      numero: z.number().int().positive().optional().describe("Número da proposição (obrigatório quando por=materia)"),
      ano: z.number().int().min(1900).max(2100).optional().describe("Ano da proposição (obrigatório quando por=materia)"),
      comissao: z.string().optional().describe("Sigla da comissão para filtrar (por=senador ou por=materia)"),
      dataInicio: z.string().regex(/^\d{8}$/).optional().describe("Data início (YYYYMMDD)"),
      dataFim: z.string().regex(/^\d{8}$/).optional().describe("Data fim (YYYYMMDD)"),
      limite: z.number().int().min(1).max(25).optional().default(20).describe("Máximo de votações por página (padrão 20, até 25). A página também é limitada pelo tamanho do texto."),
      pagina: z.number().int().min(1).optional().default(1).describe("Página (padrão 1)"),
    },
    async (params) => {
      try {
        const invertida = recusarDataInvalida(params.dataInicio, params.dataFim) ?? recusarJanelaInvertida(params.dataInicio, params.dataFim);
        if (invertida) return invertida;
        const por = params.por ?? "comissao";

        const eixo = { siglaComissao: "comissao", codigoSenador: "senador", sigla: "materia", numero: "materia", ano: "materia" };
        for (const chave of Object.keys(eixo) as Array<keyof typeof eixo>) {
          if (params[chave] !== undefined && eixo[chave] !== por) {
            const dica = chave === "siglaComissao" ? " Para filtrar por comissão neste modo, use comissao." : "";
            return toolError(`Informe ${chave} somente em por=${eixo[chave]}.${dica}`, "contrato");
          }
        }
        if (por === "comissao" && params.comissao !== undefined) {
          return toolError("Para por=comissao, informe siglaComissao em vez de comissao.", "contrato");
        }

        let path: string;
        let contexto: { codigoSenador: number } | { materia: string } | { siglaComissao: string };
        let dataset_id: string;
        if (por === "senador") {
          if (!params.codigoSenador) return toolError("Para por=senador, informe 'codigoSenador'.", "contrato");
          path = `/votacaoComissao/parlamentar/${params.codigoSenador}`;
          contexto = { codigoSenador: params.codigoSenador };
          dataset_id = `codigoParlamentar=${params.codigoSenador}`;
        } else if (por === "materia") {
          if (!params.sigla || !params.numero || !params.ano) {
            return toolError("Para por=materia, informe 'sigla', 'numero' e 'ano'.", "contrato");
          }
          const sigla = params.sigla.toUpperCase();
          path = `/votacaoComissao/materia/${encodeURIComponent(sigla)}/${params.numero}/${params.ano}`;
          contexto = { materia: `${sigla} ${params.numero}/${params.ano}` };
          dataset_id = `materia=${contexto.materia}`;
        } else {
          if (!params.siglaComissao) return toolError("Para por=comissao, informe 'siglaComissao'.", "contrato");
          contexto = { siglaComissao: params.siglaComissao.toUpperCase() };
          path = `/votacaoComissao/comissao/${encodeURIComponent(contexto.siglaComissao)}`;
          dataset_id = `comissao=${contexto.siglaComissao}`;
        }

        const { dataInicio, dataFim, codigoSenador } = params;
        const qp = buildParams({ comissao: params.comissao?.toUpperCase(), dataInicio, dataFim });
        const filtros = new URLSearchParams(qp);
        filtros.sort();
        const rota = path + ".json" + (filtros.size ? "?" + filtros : "");
        const { value, fetchedAt } = await cachedFetchWithMeta(
          "senado_votacao_comissao", { baseUrl, rota }, CACHE_DYNAMIC,
          () => upstreamFetch(path, qp, baseUrl),
        );
        const lista = digArrayRoot(value, VOTACAO_COMISSAO_ROOT, "senado_votacao_comissao:" + por)
          .map(parseVotacaoComissao);
        const filtradas = filtrarPorData(lista, dataInicio, dataFim);
        // Identifique o voto no vetor original, antes de repartir uma votação grande.
        const linhas = filtradas.map(v => codigoSenador === undefined ? v
          : { ...v, votoSenador: votoIndividual(v, codigoSenador) });
        const { itens, ...pagina } = paginarPorTamanho(linhas, params.limite ?? 20, params.pagina ?? 1, "votações", "votos");
        // O fragmento ocupa a página inteira com count=0. A votação ainda determina
        // o período e as lacunas indicadas em cada parte.
        const exibidas = pagina.fragmento ? [linhas[pagina.primeiroRegistro - 1]] : itens;
        const parcial = exibidas.some(v => v.totalSim === null || v.totalNao === null || v.totalAbstencao === null);
        const semVoto = exibidas.some(v => "votoSenador" in v && v.votoSenador === null);
        const prov = provenanceFor("SENADO_LEGIS", baseUrl, rota, {
          dataset_id, reference_period: periodoDasReunioes(exibidas, dataInicio, dataFim), retrieved_at: fetchedAt,
        });
        return resultWithProvenance({
          por, ...contexto, ...pagina, votacoes: itens,
          argumentosProximaPagina: pagina.temMais ? { ...params, limite: params.limite ?? 20, pagina: pagina.proximaPagina } : null,
          ...(por === "materia" && {
            avisoCobertura: "O total cobre as votações que a fonte vinculou à matéria. Decisões sobre emendas podem ficar de fora. Confira por=comissao com siglaComissao e as datas da reunião.",
          }),
          ...(por === "senador" && {
            avisoCobertura: "O total conta as votações retornadas pela fonte. A presença na lista não comprova participação. Para atribuir um voto, confira votoSenador em cada decisão.",
          }),
          ...(parcial && { avisoPlacar: "Placar incompleto. Totais ausentes ficam nulos. A lista nominal pode ser parcial ou repetida." }),
          ...(semVoto && { avisoVoto: "Voto individual não confirmado. Falta um registro nominal único com o código consultado e o voto." }),
        }, prov);
      } catch (e) {
        return errorFrom(e, "Erro ao obter votações em comissões");
      }
    },
  );
}
