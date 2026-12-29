import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractSessoesResultado, parseSessaoResultado, textoDoItem } from "../../src/tools/plenario.js";

describe("resultado diário do Congresso", () => {
  const corpo = {
    ResultadoPlenarioCN: { Sessoes: { Sessao: [{
      CodigoSessao: "25921", NumeroSessao: "22", Casa: "CN", TipoSessao: "Sessão Conjunta",
      Data: "09 de novembro  de 2023", Horario: "às 10:00 horas",
      Itens: { Item: [
        { CodigoMateria: "160490", TextoResultado: "Aprovado na Câmara.\n\nAprovado no Senado.\n\n" },
        { CodigoMateria: "149701", TextoResultado: "Retirado de Pauta.\n\n" },
        { ResultadoApreciacao: "Apreciado" },
      ] },
    }] } },
  };
  const sessoes = extractSessoesResultado(corpo).map(parseSessaoResultado);

  it("mantém a identificação e o horário publicados na rota do Congresso", () => {
    expect(sessoes[0]).toMatchObject({
      codigoSessao: 25921, numeroSessao: 22, casa: "CN", tipo: "Sessão Conjunta",
      data: "09 de novembro  de 2023", hora: "às 10:00 horas",
    });
  });

  it("preserva o teor dos atos e distingue o estado da apreciação", () => {
    expect(sessoes[0].itens.map((i: { resultado: string | null }) => i.resultado)).toEqual([
      "Aprovado na Câmara.\n\nAprovado no Senado.\n\n", "Retirado de Pauta.\n\n", null,
    ]);
    expect(textoDoItem(sessoes, { codigoSessao: 25921, item: 2, campo: "resultado" }, 1))
      .toMatchObject({ texto: "Retirado de Pauta.\n\n", temMais: false });
  });
});

function captura(escopo: string, data: string) {
  const pasta = escopo === "cn" ? "congresso" : "tools";
  const arquivo = `tests/fixtures/${pasta}/resultado_plenario-${escopo}-${data}.json.gz`;
  return JSON.parse(gunzipSync(readFileSync(arquivo)).toString());
}

describe("capturas diárias completas do Congresso", () => {
  it.each([
    ["20231109", 25921, 40], ["20261217", 609730, 48],
  ] as const)("entrega cada texto de %s sem alterar espaços ou quebras", (data, codigoSessao, n) => {
    const fonte = captura("cn", data);
    const original = fonte.ResultadoPlenarioCN.Sessoes.Sessao[0];
    const [s] = extractSessoesResultado(fonte).map(parseSessaoResultado);
    expect(s).toMatchObject({ codigoSessao, casa: "CN", numeroSessao: Number(original.NumeroSessao),
      data: original.Data, hora: original.Horario, tipo: original.TipoSessao });
    expect(s.itens).toHaveLength(n);
    original.Itens.Item.forEach((item: any, i: number) => {
      expect(item.TextoResultado.trim()).not.toBe("");
      expect(s.itens[i]).toMatchObject({
        codigoMateria: Number(item.CodigoMateria) || null, resultado: item.TextoResultado,
      });
    });
  });

  it("confere o multiconjunto diário e mensal da sessão 609730", () => {
    const diario = captura("cn", "20261217");
    const mensal = captura("mes", "20261201").interacoes[0].json;
    function comparar(dados: unknown) {
      const s = extractSessoesResultado(dados).map(parseSessaoResultado).find(x => x.codigoSessao === 609730)!;
      expect(s.itens).toHaveLength(48);
      return s.itens.map(i => JSON.stringify([i.codigoMateria, i.resultado])).sort();
    }
    expect(comparar(diario)).toEqual(comparar(mensal));
  });

  it("ignora grafias vazias e valores de outro tipo sem confundir situação com resultado", () => {
    const s = parseSessaoResultado({ itens: [
      { textoResultado: "  ", TextoResultado: " Aprovado\r\n" },
      { textoResultado: false, TextoResultado: " ", descricaoResultado: "Retirado" },
      { textoResultado: "Um", TextoResultado: "Outro" },
      { TextoResultado: "\n", ResultadoApreciacao: "Apreciado" },
    ] });
    expect(s.itens.map(i => i.resultado)).toEqual([" Aprovado\r\n", "Retirado", "Um", null]);
  });
});
