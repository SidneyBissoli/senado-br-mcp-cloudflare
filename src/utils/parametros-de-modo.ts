/**
 * Parâmetro que só vale num modo — o aviso comum quando ele chega onde não vale.
 *
 * Padrão (c) da varredura de lacunas (30/11/2026): uma tool com modos (`tipo`, `modo`, `estatisticas`)
 * aceita parâmetros que só um dos modos lê; passado no modo errado, o parâmetro sumia em silêncio e a
 * resposta parecia atendê-lo — `codigoParlamentar` em `senado_distribuicao_materias` com
 * `tipo=relatoria` devolvia o ranking da comissão inteira, lido como o do parlamentar. As descrições já
 * diziam "ignorado em …", mas o modelo não relê a descrição ao montar a resposta.
 *
 * Remédio: esta tabela diz, por tool, onde cada parâmetro vale. O registro comum (`host.tool` em
 * src/server.ts) a confere DEPOIS do handler e, quando algum parâmetro informado não vale na chamada,
 * acrescenta `parametrosSemEfeito` + `avisoParametros` ao `structuredContent` e um bloco de texto com o
 * aviso. Nada é recusado: a resposta continua a mesma, só deixa de ser lida como filtrada.
 *
 * "Informado" = valor diferente do padrão do esquema: o SDK entrega os argumentos já com os padrões
 * aplicados (`topN: 10`, `incluirEmendas: false`), e o padrão não foi pedido por ninguém.
 *
 * O portão: `tests/utils/parametros-de-modo.test.ts` lê `tools/list` e exige uma regra (ou uma exceção
 * com motivo) para todo parâmetro cuja descrição diz que ele depende do modo, e prova cada regra pelo
 * `exemplo` dela. `senado_processo_detalhe` não está aqui de propósito: lá o filtro de outra seção é
 * RECUSADO no handler (zerava o resultado de outro jeito; #204).
 */

export type Argumentos = Record<string, unknown>;

export interface RegraDeParametro {
  parametro: string;
  /** Onde o parâmetro vale, nas palavras de quem chama — vai no aviso. */
  valeEm: string;
  vale: (a: Argumentos) => boolean;
  /** Argumentos (antes dos padrões) que passam o parâmetro onde ele não vale; o teste os usa. */
  exemplo: Argumentos;
}

const ESTATISTICAS = (a: Argumentos) => a.estatisticas === true;
const SEM_ESTATISTICAS = (a: Argumentos) => a.estatisticas !== true;
const TIPOS_COM_VALOR_SUPRIMENTO = ["transacoes", "empenhos", "atos-concessao"];

export const PARAMETROS_DE_MODO: Record<string, RegraDeParametro[]> = {
  senado_orcamento_parlamentar: [
    { parametro: "incluirEmendas", valeEm: "tipo=oficios", vale: (a) => a.tipo === "oficios", exemplo: { tipo: "emendas", incluirEmendas: true } },
    { parametro: "agruparPor", valeEm: "tipo=emendas", vale: (a) => a.tipo === "emendas", exemplo: { tipo: "oficios", agruparPor: "autor" } },
    { parametro: "topN", valeEm: "tipo=emendas com agruparPor", vale: (a) => a.tipo === "emendas" && a.agruparPor !== undefined, exemplo: { tipo: "emendas", topN: 5 } },
    { parametro: "limite", valeEm: "listas sem agruparPor; o ranking usa topN", vale: (a) => a.tipo === "oficios" || a.agruparPor === undefined, exemplo: { tipo: "emendas", agruparPor: "autor", limite: 20 } },
    { parametro: "pagina", valeEm: "listas sem agruparPor; o ranking usa topN", vale: (a) => a.tipo === "oficios" || a.agruparPor === undefined, exemplo: { tipo: "emendas", agruparPor: "autor", pagina: 2 } },
  ],
  senado_distribuicao_materias: [
    { parametro: "codigoParlamentar", valeEm: "tipo=autoria", vale: (a) => a.tipo === "autoria", exemplo: { siglaComissao: "CCJ", tipo: "relatoria", codigoParlamentar: 4994 } },
  ],
  senado_notas_taquigraficas: [
    { parametro: "sequenciaFim", valeEm: "modo=texto", vale: (a) => a.modo === "texto", exemplo: { id: 1, modo: "resumo", sequenciaFim: 5 } },
    { parametro: "parteTexto", valeEm: "modo=texto", vale: (a) => a.modo === "texto", exemplo: { id: 1, modo: "resumo", parteTexto: 5 } },
    { parametro: "limite", valeEm: "modo=resumo", vale: (a) => a.modo === "resumo", exemplo: { id: 1, modo: "texto", limite: 5 } },
  ],
  senado_ecidadania_consultas_analise: [
    { parametro: "percentualMinimo", valeEm: "modo=consenso", vale: a => (a.modo ?? "consenso") === "consenso", exemplo: { modo: "volume", percentualMinimo: 90 } },
    { parametro: "margemPolarizacao", valeEm: "modo=polarizada", vale: a => a.modo === "polarizada", exemplo: { modo: "volume", margemPolarizacao: 10 } },
  ],
  senado_search_votacoes: [
    { parametro: "dias", valeEm: "sem dataInicio/dataFim", vale: (a) => a.dataInicio === undefined && a.dataFim === undefined, exemplo: { dias: 30, dataInicio: "20250101" } },
  ],
  senado_execucao_orcamentaria: [
    ...soComEstatisticas(["campo", "agruparPor", "topN"], { campo: "pago", agruparPor: "grupo", topN: 5 }),
    ...semEstatisticas(["modo", "limite", "pagina"], { modo: "detalhe", limite: 20, pagina: 2 }),
  ],
  senado_ceaps: [
    ...soComEstatisticas(["agruparPor"], { ano: 2025, agruparPor: "senador" }),
    {
      parametro: "topN",
      valeEm: "estatisticas=true sem agruparPor. Para os três maiores fornecedores, use estatisticas=true, agruparPor=fornecedor e limiteGrupos=3",
      vale: a => ESTATISTICAS(a) && a.agruparPor === undefined,
      exemplo: { ano: 2025, estatisticas: true, agruparPor: "fornecedor", topN: 3 },
    },
    {
      parametro: "limiteGrupos",
      valeEm: "estatisticas=true com agruparPor. Para despesas individuais, use estatisticas=true e topN",
      vale: a => ESTATISTICAS(a) && a.agruparPor !== undefined,
      exemplo: { ano: 2025, estatisticas: true, limiteGrupos: 3 },
    },
    ...semEstatisticas(["modo", "limite", "pagina"], { ano: 2025, modo: "detalhe", limite: 20, pagina: 2 }),
  ],
  senado_remuneracoes_servidores: [
    ...soComEstatisticas(["campo", "consolidarPorServidor", "agruparPor", "topN"], {
      ano: 2025, mes: 1, campo: "liquida", consolidarPorServidor: false, agruparPor: "tipoFolha", topN: 5,
    }),
    ...semEstatisticas(["modo"], { ano: 2025, mes: 1, modo: "detalhe" }),
    ...["limite", "pagina"].map((p): RegraDeParametro => ({
      parametro: p,
      valeEm: "modo=detalhe sem estatisticas",
      vale: (a) => a.estatisticas !== true && a.modo === "detalhe",
      exemplo: { ano: 2025, mes: 1, [p]: p === "limite" ? 20 : 2 },
    })),
  ],
  senado_horas_extras: [
    ...soComEstatisticas(["agruparPor", "topN"], { ano: 2025, mes: 1, agruparPor: "nome", topN: 5 }),
    ...["limite", "pagina"].map((p): RegraDeParametro => ({
      parametro: p,
      valeEm: "um `mes` sem estatisticas; o ano inteiro é uma série mensal, sem página",
      vale: (a) => a.estatisticas !== true && a.mes !== undefined,
      exemplo: { ano: 2025, [p]: p === "limite" ? 20 : 2 },
    })),
  ],
  senado_suprimento_fundos: [
    ...soComEstatisticas(["campo", "agruparPor", "topN"], { ano: 2025, tipo: "transacoes", campo: "valor", agruparPor: "fornecedor", topN: 5 }),
    ...["limite", "pagina"].map((p): RegraDeParametro => ({
      parametro: p,
      valeEm: "listas sem estatisticas",
      // Em tipo sem coluna de valor, `estatisticas` devolve a lista paginada com aviso próprio.
      vale: (a) => a.estatisticas !== true || !TIPOS_COM_VALOR_SUPRIMENTO.includes(String(a.tipo)),
      exemplo: { ano: 2025, tipo: "transacoes", estatisticas: true, [p]: p === "limite" ? 20 : 2 },
    })),
  ],
};

function soComEstatisticas(parametros: string[], exemplo: Argumentos): RegraDeParametro[] {
  return parametros.map((p) => ({
    parametro: p,
    valeEm: "estatisticas=true",
    vale: ESTATISTICAS,
    exemplo: { ...semOutros(exemplo, parametros, p) },
  }));
}

function semEstatisticas(parametros: string[], exemplo: Argumentos): RegraDeParametro[] {
  return parametros.map((p) => ({
    parametro: p,
    valeEm: "sem estatisticas",
    vale: SEM_ESTATISTICAS,
    exemplo: { ...semOutros(exemplo, parametros, p), estatisticas: true },
  }));
}

/** O exemplo de uma regra leva só o parâmetro dela entre os do grupo (o aviso é por parâmetro). */
function semOutros(exemplo: Argumentos, grupo: string[], fica: string): Argumentos {
  return Object.fromEntries(Object.entries(exemplo).filter(([k]) => k === fica || !grupo.includes(k)));
}

/** Padrões do esquema de uma tool (`campo.safeParse(undefined)`), para separar o informado do padrão. */
export function padroesDoEsquema(shape: Record<string, unknown>): Argumentos {
  const padroes: Argumentos = {};
  for (const [k, campo] of Object.entries(shape)) {
    const r = (campo as { safeParse?: (v: unknown) => { success: boolean; data?: unknown } })?.safeParse?.(undefined);
    if (r?.success && r.data !== undefined) padroes[k] = r.data;
  }
  return padroes;
}

const igual = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);

/** As regras da tool que a chamada contraria: parâmetro informado (≠ padrão) onde ele não vale. */
export function parametrosSemEfeito(tool: string, args: Argumentos, padroes: Argumentos = {}): RegraDeParametro[] {
  const regras = PARAMETROS_DE_MODO[tool];
  if (!regras) return [];
  return regras.filter((r) => {
    const v = args[r.parametro];
    if (v === undefined || (r.parametro in padroes && igual(v, padroes[r.parametro]))) return false;
    return !r.vale(args);
  });
}

export function avisoDeParametros(regras: RegraDeParametro[]): string {
  const lista = regras.map((r) => `\`${r.parametro}\` (só vale em ${r.valeEm})`).join("; ");
  const um = regras.length === 1;
  return (
    `ATENÇÃO: ${um ? "parâmetro informado que NÃO teve efeito" : "parâmetros informados que NÃO tiveram efeito"} nesta chamada: ${lista}. ` +
    `A resposta foi montada como se ${um ? "ele não tivesse sido informado" : "eles não tivessem sido informados"} — não a apresente como filtrada ou agrupada por ${um ? "ele" : "eles"}.`
  );
}

/**
 * Acrescenta o aviso ao resultado de sucesso de uma tool (no `structuredContent` e num bloco de texto
 * ao fim). Resultado de erro, sem `structuredContent` ou sem regra contrariada volta intacto.
 */
export function anexarAvisoDeParametros(result: unknown, regras: RegraDeParametro[]): unknown {
  if (regras.length === 0 || !result || typeof result !== "object") return result;
  const r = result as { isError?: unknown; structuredContent?: unknown; content?: unknown };
  if (r.isError === true || !r.structuredContent || typeof r.structuredContent !== "object") return result;
  const aviso = avisoDeParametros(regras);
  return {
    ...r,
    structuredContent: {
      ...(r.structuredContent as Record<string, unknown>),
      parametrosSemEfeito: regras.map((x) => ({ parametro: x.parametro, valeEm: x.valeEm })),
      avisoParametros: aviso,
    },
    content: [...(Array.isArray(r.content) ? r.content : []), { type: "text", text: aviso }],
  };
}
