import { it, expect } from "vitest";
import { parseProcessoResumo } from "../../src/tools/materias.js";

it.each(["CON", "MEM"])("preserva ano e sigla em %s sem número", sigla => {
  const identificacao = sigla + " S/NRO/1960";
  expect(parseProcessoResumo({ identificacao })).toMatchObject({ identificacao, sigla, numero: null, ano: 1960 });
});

it("dá prioridade aos campos expressos sobre o rótulo", () => {
  expect(parseProcessoResumo({ identificacao: "CON S/NRO/1960", sigla: "PL", numero: 7, ano: 2020 }))
    .toMatchObject({ sigla: "PL", numero: 7, ano: 2020 });
});
