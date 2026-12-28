import { expect, it } from "vitest";
import { enxugarParaPartidos, parseProcessoDetalhe, parseProcessoResumo } from "../../src/tools/materias.js";

const casos = [
  [{ identificacao: "MEM S/NRO/1960" }, { sigla: "MEM", numero: null, ano: 1960 }],
  [{ identificacao: "CON S/NRO/1960" }, { sigla: "CON", numero: null, ano: 1960 }],
  [{ identificacao: "PEC 45/2019" }, { sigla: "PEC", numero: 45, ano: 2019 }],
  [{ identificacao: "MEM S/NRO/1960", sigla: "PL", numero: 7, ano: 2020 }, { sigla: "PL", numero: 7, ano: 2020 }],
  [{ identificacao: "PL 001/2021 (Substitutivo-CD)" }, { sigla: "PL", numero: 1, ano: 2021 }],
  [{ identificacao: "PL 7/2020", numero: 0, ano: "0000" }, { sigla: "PL", numero: null, ano: null }],
  [{ sigla: "PL", numero: "7-A", ano: "2020-X" }, { sigla: "PL", numero: null, ano: null }],
  [{ identificacao: "MEM 5/196000" }, { sigla: "", numero: null, ano: null }],
  [{ identificacao: "Sem identificação" }, { sigla: "", numero: null, ano: null }],
  [{}, { sigla: "", numero: null, ano: null }],
] as const;

for (const [entrada, esperado] of casos) {
  it("mantém a identificação no resumo e no detalhe de " + JSON.stringify(entrada), () => {
    expect(parseProcessoResumo(entrada)).toMatchObject(esperado);
    expect(parseProcessoDetalhe(entrada)).toMatchObject(esperado);
  });
}

it("preserva o rótulo da MEM no cartão e a sigla na projeção mensal sem criar autoria", () => {
  // Campos publicados em /processo?sigla=MEM&ano=1960 e /processo/2626413 em 28/12/2026.
  const comum = { id: 2626413, codigoMateria: 105586, identificacao: "MEM S/NRO/1960" };
  const resumo = parseProcessoResumo({ ...comum, autoria: "Autoria não informada" });
  const detalhe = parseProcessoDetalhe({ ...comum, sigla: "MEM", numero: "S/NRO", ano: 1960 });
  for (const item of [resumo, detalhe]) {
    expect(item).toMatchObject({ identificacao: comum.identificacao, sigla: "MEM", numero: null, ano: 1960 });
  }
  expect(detalhe.autor).toBeNull();
  expect(enxugarParaPartidos(resumo)).toMatchObject({ sigla: "MEM", partidos: [], indisponivel: true });
});
