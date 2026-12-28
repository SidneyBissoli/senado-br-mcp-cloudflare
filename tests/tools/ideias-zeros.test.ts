import { expect, it } from "vitest";
import { seriesDaIdeia } from "../../src/tools/ecidadania.js";

const ponto = (origem: string, desde: string, apoios: number | null = 0) =>
  ({ entity_id: "1", origem, desde, ate: desde, apoios, leituras: 1 });

it.each([
  [ponto("listagem-s5", "2026-10-15"), ponto("corpus", "2026-10-16")],
  [ponto("corpus", "2026-10-16"), ponto("detalhe", "2026-10-17")],
  [ponto("corpus", "2026-10-17"), ponto("corpus", "2026-10-18")],
])("separa o zero ambíguo da observação conhecida no par %#", (a, b) => {
  for (const linhas of [[a, b], [b, a]]) {
    const s = seriesDaIdeia(linhas, []);
    expect(s.avisoSeries?.join(" ")).toContain("18/10/2026");
    expect(s.serieApoios).toMatchObject([a, b].map(({ origem, desde }) => ({ origem, desde, ate: desde, apoios: 0 })));
  }
});

it("não infere ausência em zero publicado e mantém as mudanças para nulo e três", () => {
  const s = seriesDaIdeia([
    ponto("detalhe", "2026-10-15"), ponto("corpus", "2026-10-18"),
    ponto("corpus", "2026-10-19", null), ponto("corpus", "2026-10-20", 3),
  ], []);
  expect(s.avisoSeries).toBeUndefined();
  expect(s.serieApoios.map(x => x.apoios)).toEqual([0, null, 3]);
});

it("continua resumindo zeros consecutivos com a mesma ressalva", () => {
  const s = seriesDaIdeia([ponto("corpus", "2026-10-15"), ponto("corpus", "2026-10-17")], []);
  expect(s.serieApoios).toMatchObject([{ desde: "2026-10-15", ate: "2026-10-17", apoios: 0 }]);
  expect(s.avisoSeries?.join(" ")).toContain("18/10/2026");
});
