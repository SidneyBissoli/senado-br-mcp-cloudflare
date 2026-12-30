import { it, expect } from "vitest";
import { compararTurnos } from "../../src/tools/comparar-turnos.js";
import { nomeExibicao } from "../../src/tools/senadores-admin.js";
import { fonteLocal } from "../support/fonte-local.js";

const voto = (voto: string, classe = "divulgado") => ({ codigoSenador: 31, nomeSenador: "Exemplo", voto, classe });
const turno = (n: number) => ({
  codigoMateria: 93, codigoVotacao: n, secreta: false,
  descricao: "Votação nominal da Proposta de Emenda à Constituição nº 5, de 2026, em " + (n === 1 ? "primeiro" : "segundo") + " turno.",
  votos: [voto(n === 1 ? "Não" : "Sim")],
});

it("separa falta, presença, ausência de registro e abstenção sem atribuir voto secreto", () => {
  const a = turno(1), b = turno(2);
  for (const segundo of ["Não Compareceu", "Presente – Não registrou voto", "Abstenção"]) {
    const resultado = compararTurnos([a, { ...b, votos: [voto(segundo, segundo === "Abstenção" ? "divulgado" : "outro")] }], 93);
    expect(resultado?.diferencas[0]).toMatchObject({ segundo, mudouVoto: segundo === "Abstenção" ? true : null });
  }
  const outro = { ...voto("Sim"), codigoSenador: 32 };
  expect(compararTurnos([a, { ...b, votos: [outro] }], 93)?.diferencas[0]).toMatchObject({ segundo: null, mudouVoto: null });
  for (const invalido of [{ secreta: true }, { codigoMateria: 95 }, { votos: [outro, outro] },
    { descricao: "Votação do destaque em segundo turno." }, { votos: [] }]) {
    expect(compararTurnos([a, { ...b, ...invalido }], 93)).toBeNull();
  }
  expect(compararTurnos([a, a, b], 93)).toBeNull();
});

for (const perfil of ["full", "openai-app"] as const) {
  const { chamar, urls } = fonteLocal(perfil);
  it("não refaz a consulta para comparar escolhas em " + perfil, async () => {
    const r = await chamar("votos_materia", { codigoMateria: 93, compararTurnos: true }, () =>
      [2, 1].map(n => ({ codigoMateria: 93, descricaoVotacao: turno(n).descricao, codigoSessaoVotacao: n,
        votos: [{ codigoParlamentar: 31, siglaVotoParlamentar: n === 1 ? "Não" : "Sim" }] })));
    expect(urls).toHaveLength(1);
    expect(r.comparacao.diferencas).toMatchObject([{ codigoSenador: 31, primeiro: "Não", segundo: "Sim", mudouVoto: true }]);
    expect(r.votacoes[0].votos).toBeUndefined();
  });
}

it("separa do agrupamento o rótulo para apresentação", () => {
  expect(nomeExibicao("Loja 24 00000000000")).toBe("Loja 24");
  expect(nomeExibicao("Empresa 2001")).toBe("Empresa 2001");
  expect(nomeExibicao("Loja (***.000.000-**)")).toBe("Loja");
  expect(nomeExibicao("00.000.000/0000-00 Loja 24")).toBe("Loja 24");
  expect(nomeExibicao("000.***.***-00")).toBeNull();
});
