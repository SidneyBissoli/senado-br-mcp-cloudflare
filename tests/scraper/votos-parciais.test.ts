import { expect, it } from "vitest";
import { parseVotosCsv } from "../../scripts/ingest-ecidadania/csv.js";
import arquivo from "../fixtures/ecidadania/consultas-votos-sample.csv?raw";

function linha(sim: string, nao: string, total: string) {
  return arquivo.replace('"1.542";"1.000";"2.542"', `"${sim}";"${nao}";"${total}"`);
}

it.each([
  ["", "1.000", "2.542"], ["1.542", "", "2.542"], ["?", "1", "1"], ["1", "1.2", "1"],
  ["", "", "0"], ["1", "2", ""], ["1", "2", "2"], ["1", "", "1."], ["1", "?", "1"],
])("recusa contagens sem prova de soma (%s, %s, %s)", (sim, nao, total) => {
  expect(() => parseVotosCsv(linha(sim, nao, total))).toThrow(/contagem/);
});

it.each([
  ["", "1.000", "1.000", 0, 1000], ["1.542", "", "1.542", 1542, 0],
  ["0", "1.000", "1.000", 0, 1000], ["0", "0", "0", 0, 0],
] as const)("preserva o zero explícito ou provado pelo total (%s, %s, %s)", (sim, nao, total, votosSim, votosNao) => {
  expect(parseVotosCsv(linha(sim, nao, total)).rows.find(r => r.uf === "SP")).toMatchObject({ votosSim, votosNao });
});

it("exige TOTAL no cabeçalho", () => {
  expect(() => parseVotosCsv(arquivo.replace(';"TOTAL"', ''))).toThrow(/total/);
});
