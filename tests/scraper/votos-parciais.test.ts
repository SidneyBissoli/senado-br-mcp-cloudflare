import { expect, it } from "vitest";
import { parseVotosCsv } from "../../scripts/ingest-ecidadania/csv.js";
import arquivo from "../fixtures/ecidadania/consultas-votos-sample.csv?raw";

it.each(["", "?", "1.2"])("a carga interrompe antes de agregar um voto inválido %s", campo => {
  expect(() => parseVotosCsv(arquivo.replace("1.542", campo))).toThrow(/contagem/);
});
it("o zero publicado continua válido", () => {
  expect(parseVotosCsv(arquivo.replace("1.542", "0")).rows.find(r => r.uf === "SP")?.votosSim).toBe(0);
});
