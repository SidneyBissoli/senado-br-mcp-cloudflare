import { describe, expect, it } from "vitest";
import { parseSessaoResultado, extractSessoesResultado } from "../../src/tools/plenario.js";
import { extrairDeliberacao } from "../../src/tools/turnos-plenario.js";
import { corpo, fonteLocal } from "../support/fonte-local.js";

const decisao = "Resultado da matéria: Aprovada a proposta, em primeiro turno.";
const nominal = "Votação nominal:\nSim: 59\nNão: 1\nAbstenção: 0\nPresidente: 1\nTotal: 61";
const destino = "A matéria vai à Câmara dos Deputados.";

it("conserva o resultado original e não trata a menção ao destino como decisão", () => {
  const textoResultado = "  Objeto da deliberação: votação em segundo turno.\r\n" +
    "O relator afirmou que a matéria vai à Câmara dos Deputados.\r\n";
  const [item] = parseSessaoResultado({ itens: [{ textoResultado }] }).itens;
  expect(item.resultado).toBe(textoResultado);
  expect(item.turnos).toBeUndefined();
  expect(item.encaminhamento).toBeUndefined();
});

it("não cria placar com números de outra votação nem infere zeros", () => {
  const dados = extrairDeliberacao([decisao, "Resultado: Aprovado o requerimento.", nominal, destino].join("\n"));
  expect(dados.turnos?.[0].placar).toBeNull();
  expect(dados.encaminhamento).toBe(destino);
  const parcial = extrairDeliberacao(decisao + "\r\nVotação nominal:\r\nSim: 2\r\nNão: 0");
  expect(parcial.turnos?.[0].placar).toEqual({ sim: 2, nao: 0, abstencao: null, presidente: null, total: null });
});

it.each(["Sim: 0", "Total: 3", "Presidente: 0"])("recusa campo repetido no placar (%s)", campo => {
  expect(extrairDeliberacao([decisao, nominal, campo].join("\n")).turnos?.[0].placar).toBeNull();
});

it("não atribui placar inconsistente ou turno ambíguo", () => {
  expect(extrairDeliberacao(decisao + "\n" + nominal.replace("Total: 61", "Total: 50")).turnos?.[0].placar).toBeNull();
  expect(extrairDeliberacao([decisao, nominal, decisao, nominal].join("\n"))).toEqual({});
  expect(extrairDeliberacao(decisao + " Haverá segundo turno.").turnos).toBeUndefined();
  expect(extrairDeliberacao("Resultado: Aprovado requerimento em primeiro turno.\n" + nominal).turnos).toBeUndefined();
});

describe.each(["full", "openai-app"] as const)("Resultados estruturados no perfil %s", perfil => {
  const { chamar } = fonteLocal(perfil);

  it("lê os dois turnos da PEC 1 no mês civil sem perder texto nem duplicar uma matéria sem resultado", async () => {
    const bruto = corpo("resultado_plenario-mes-20261201");
    const r = await chamar("resultado_plenario", { data: "20261202", escopo: "mes" }, () => bruto);
    expect(r.data).toBe("20261201");
    const itens = r.sessoes.flatMap((s: any) => s.itens).filter((i: any) => i.codigoMateria === 166999);
    const item = itens.find((i: any) => i.turnos);
    const publicado = extractSessoesResultado(bruto).flatMap((s: any) => s.Itens?.Item ?? [])
      .find((i: any) => Number(i.codigoMateria) === 166999 && i.textoResultado);
    expect(item.resultado).toBe(publicado.textoResultado);
    expect(item.encaminhamento).toBe(destino);
    expect(item.sinteseTurnos).toBe("1º turno — Aprovada (59 sim, 1 não). 2º turno — Aprovada (63 sim, 0 não). " + destino);
    expect(item.turnos).toMatchObject([
      { turno: 1, placar: { sim: 59, nao: 1, abstencao: 0, presidente: 1, total: 61 } },
      { turno: 2, placar: { sim: 63, nao: 0, abstencao: 0, presidente: 1, total: 64 } },
    ]);
    expect(itens.filter((i: any) => i.turnos)).toHaveLength(1);
  });

  it("na PEC 45 não confunde as votações de destaques com turnos da proposta", async () => {
    const r = await chamar("resultado_plenario", { data: "20231108" }, () => corpo("resultado_plenario-2023-11-08"));
    const item = r.sessoes.flatMap((s: any) => s.itens).find((i: any) => i.codigoMateria === 158930);
    expect(item.turnos).toMatchObject([
      { turno: 1, placar: { sim: 53, nao: 24 } },
      { turno: 2, placar: { sim: 53, nao: 24 } },
    ]);
    expect(item.encaminhamento).toBe("A matéria retorna à Câmara dos Deputados.");
  });
});
