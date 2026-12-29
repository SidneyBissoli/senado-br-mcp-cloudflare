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
