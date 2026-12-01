/**
 * Portão do padrão (c) da varredura de lacunas: parâmetro que só vale num modo não some calado.
 * Derivado de `tools/list`: todo parâmetro cuja DESCRIÇÃO diz que ele depende do modo precisa de uma
 * regra em `PARAMETROS_DE_MODO` (ou de uma exceção com motivo), e cada regra é provada pelo exemplo dela.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import {
  anexarAvisoDeParametros,
  padroesDoEsquema,
  parametrosSemEfeito,
  PARAMETROS_DE_MODO,
} from "../../src/utils/parametros-de-modo.js";
import { esquemasDasTools, fecharCliente, type PropriedadeAnunciada } from "../support/chamar-tool.js";

/** Frases com que uma descrição diz que o parâmetro só vale em parte das chamadas. */
const MARCADOR = /ignorad[oa]s? (em|quando|no|na|se)\b|só atua|só vale|só em \w+=|só para tipo|só tem efeito|efetivo apenas|quando estatisticas=true|^tipo=\w+|^modo=\w+|\(tipo=\w+\)/i;

/** Parâmetros que casam o marcador e NÃO precisam de regra, cada um com o motivo. */
const EXCECOES: Record<string, string> = {
  "senado_processo_detalhe.codigoParlamentarAutor": "filtro de outra seção é RECUSADO no handler (#204), não ignorado",
  "senado_processo_detalhe.codigoParlamentar": "idem: recusado no handler (#204)",
  "senado_processo_detalhe.codigoColegiado": "idem: recusado no handler (#204)",
  "senado_processo_detalhe.dataReferencia": "idem: recusado no handler (#204)",
  "senado_suprimento_fundos.estatisticas": "em tipo sem coluna de valor a resposta já traz aviso próprio (estatísticas indisponíveis)",
};

let esquemas = new Map<string, Record<string, PropriedadeAnunciada>>();

beforeAll(async () => {
  esquemas = await esquemasDasTools();
});

afterAll(async () => {
  await fecharCliente();
});

const padroesAnunciados = (props: Record<string, PropriedadeAnunciada>) =>
  Object.fromEntries(Object.entries(props).filter(([, p]) => p.default !== undefined).map(([k, p]) => [k, p.default]));

describe("parâmetro de modo — portão derivado de tools/list", () => {
  it("todo parâmetro que a descrição diz depender do modo tem regra ou exceção com motivo", () => {
    const semRegra: string[] = [];
    for (const [tool, props] of esquemas) {
      for (const [param, p] of Object.entries(props)) {
        if (!MARCADOR.test(p.description ?? "")) continue;
        const chave = `${tool}.${param}`;
        const temRegra = (PARAMETROS_DE_MODO[tool] ?? []).some((r) => r.parametro === param);
        if (!temRegra && !(chave in EXCECOES)) semRegra.push(chave);
      }
    }
    expect(semRegra).toEqual([]);
  });

  it("toda exceção ainda casa o marcador (exceção que deixou de valer reprova)", () => {
    const mortas = Object.keys(EXCECOES).filter((k) => {
      const [tool, param] = k.split(".");
      return !MARCADOR.test(esquemas.get(tool)?.[param]?.description ?? "");
    });
    expect(mortas).toEqual([]);
  });

  it("exceção e regra apontam para parâmetro que existe", () => {
    const orfas = [
      ...Object.keys(EXCECOES).filter((k) => {
        const [tool, param] = k.split(".");
        return !(param in (esquemas.get(tool) ?? {}));
      }),
      ...Object.entries(PARAMETROS_DE_MODO).flatMap(([tool, regras]) =>
        regras.filter((r) => !(r.parametro in (esquemas.get(tool) ?? {}))).map((r) => `${tool}.${r.parametro}`),
      ),
    ];
    expect(orfas).toEqual([]);
  });

  it("`valeEm` sem parênteses: o aviso já o põe entre parênteses (redação, 01/12/2026)", () => {
    const comParenteses = Object.entries(PARAMETROS_DE_MODO).flatMap(([t, rs]) => rs.filter((r) => /[()]/.test(r.valeEm)).map((r) => `${t}.${r.parametro}`));
    expect(comParenteses).toEqual([]);
  });

  it("o exemplo de cada regra (com os padrões anunciados) dispara o aviso dela", () => {
    const falham: string[] = [];
    for (const [tool, regras] of Object.entries(PARAMETROS_DE_MODO)) {
      const padroes = padroesAnunciados(esquemas.get(tool) ?? {});
      for (const r of regras) {
        const args = { ...padroes, ...r.exemplo };
        if (!parametrosSemEfeito(tool, args, padroes).some((x) => x.parametro === r.parametro)) falham.push(`${tool}.${r.parametro}`);
      }
    }
    expect(falham).toEqual([]);
  });
});

describe("parametrosSemEfeito", () => {
  const padroes = { tipo: "emendas", incluirEmendas: false, topN: 10, limite: 50, pagina: 1 };

  it("o padrão do esquema não conta como informado", () => {
    expect(parametrosSemEfeito("senado_orcamento_parlamentar", { ...padroes, tipo: "oficios" }, padroes)).toEqual([]);
    expect(parametrosSemEfeito("senado_orcamento_parlamentar", { ...padroes, agruparPor: "autor" }, padroes)).toEqual([]);
  });

  it("no modo certo não avisa; no errado, nomeia o parâmetro", () => {
    const certo = { siglaComissao: "CCJ", tipo: "autoria", codigoParlamentar: 4994 };
    expect(parametrosSemEfeito("senado_distribuicao_materias", certo)).toEqual([]);
    const errado = parametrosSemEfeito("senado_distribuicao_materias", { ...certo, tipo: "relatoria" });
    expect(errado.map((r) => r.parametro)).toEqual(["codigoParlamentar"]);
  });

  it("vários de uma vez, na ordem da tabela", () => {
    const r = parametrosSemEfeito("senado_orcamento_parlamentar", { ...padroes, incluirEmendas: true, agruparPor: "autor", pagina: 3 }, padroes);
    expect(r.map((x) => x.parametro)).toEqual(["incluirEmendas", "pagina"]);
  });

  it("tool sem regra: nada", () => {
    expect(parametrosSemEfeito("senado_listar_senadores", { qualquer: 1 })).toEqual([]);
  });
});

describe("padroesDoEsquema", () => {
  it("lê o padrão do zod; obrigatório e opcional sem padrão ficam de fora", () => {
    const shape = {
      tipo: z.enum(["a", "b"]).optional().default("a"),
      topN: z.number().optional().default(10),
      ano: z.number(),
      nome: z.string().optional(),
    };
    expect(padroesDoEsquema(shape)).toEqual({ tipo: "a", topN: 10 });
  });
});

describe("anexarAvisoDeParametros", () => {
  const regras = parametrosSemEfeito("senado_distribuicao_materias", { tipo: "relatoria", codigoParlamentar: 1 });
  const ok = { content: [{ type: "text", text: "{}" }], structuredContent: { count: 3, provenance: {} } };

  it("põe o aviso no structuredContent e num bloco de texto ao fim", () => {
    const r = anexarAvisoDeParametros(ok, regras) as any;
    expect(r.structuredContent.count).toBe(3);
    expect(r.structuredContent.parametrosSemEfeito).toEqual([{ parametro: "codigoParlamentar", valeEm: "tipo=autoria" }]);
    expect(r.structuredContent.avisoParametros).toMatch(/`codigoParlamentar` \(só vale em tipo=autoria\)/);
    expect(r.content).toHaveLength(2);
    expect(r.content[1].text).toBe(r.structuredContent.avisoParametros);
  });

  it("erro e lista vazia voltam intactos", () => {
    const erro = { isError: true, content: [{ type: "text", text: "x" }] };
    expect(anexarAvisoDeParametros(erro, regras)).toBe(erro);
    expect(anexarAvisoDeParametros(ok, [])).toBe(ok);
  });
});
