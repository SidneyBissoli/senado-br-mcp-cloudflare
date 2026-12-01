import { describe, it, expect } from "vitest";
import {
  agregarPorPartido,
  enxugarParaPartidos,
  parseProcessoResumo,
  partidosDaAutoria,
  SEM_PARTIDO,
  type MateriaPorPartido,
} from "../../src/tools/materias.js";

// Formas de autoria medidas no /processo em 01/12/2026 (processos de 2025 e 2026).
describe("partidosDaAutoria (F02)", () => {
  it("senador sozinho", () => {
    expect(partidosDaAutoria("Senador Irajá (PSD/TO)")).toEqual({ partidos: ["PSD"], incompleta: false });
  });

  it("coautoria: ordem do primeiro autor, sem repetir partido", () => {
    expect(partidosDaAutoria("Senador Marcos Rogério (PL/RO), Senador Jaime Bagattoli (PL/RO), Senadora Damares Alves (REPUBLICANOS/DF)"))
      .toEqual({ partidos: ["PL", "REPUBLICANOS"], incompleta: false });
  });

  it("líder de partido e de bloco: vale o parêntese, não o nome do bloco", () => {
    expect(partidosDaAutoria("Líder do Bloco Parlamentar Pelo Brasil Weverton (PDT/MA), Líder do PL Carlos Portinho (PL/RJ)").partidos)
      .toEqual(["PDT", "PL"]);
  });

  it("deputado federal conta pelo partido", () => {
    expect(partidosDaAutoria("Deputado Federal Padre João (PT/MG)").partidos).toEqual(["PT"]);
  });

  it("comissão com vírgula no nome, Câmara e Presidência não têm partido", () => {
    expect(partidosDaAutoria("Comissão de Constituição, Justiça e Cidadania").partidos).toEqual([]);
    expect(partidosDaAutoria("Câmara dos Deputados").partidos).toEqual([]);
    expect(partidosDaAutoria("Presidência da República").partidos).toEqual([]);
  });

  it("autoria mista: só o parlamentar conta", () => {
    expect(partidosDaAutoria("Senador Renan Calheiros (MDB/AL),  Comissão de Assuntos Econômicos").partidos).toEqual(["MDB"]);
  });

  it("PODE e PODEMOS são o mesmo partido; S/Partido vira sem partido", () => {
    expect(partidosDaAutoria("Senador A (PODE/PR), Senador B (PODEMOS/SP)").partidos).toEqual(["PODEMOS"]);
    expect(partidosDaAutoria("Senador C (S/Partido/PB)").partidos).toEqual([SEM_PARTIDO]);
  });

  it("'e outros' marca a lista cortada pela fonte", () => {
    expect(partidosDaAutoria("Senador Cleitinho (REPUBLICANOS/MG) e outros.")).toEqual({ partidos: ["REPUBLICANOS"], incompleta: true });
  });

  it("autoria ausente", () => {
    expect(partidosDaAutoria(null)).toEqual({ partidos: [], incompleta: false });
  });
});

describe("enxugarParaPartidos", () => {
  it("guarda id, sigla, partidos e, sem partido, o autor", () => {
    const bruto = { id: 8984112, identificacao: "PL 1/2026", autoria: "Câmara dos Deputados", dataApresentacao: "2026-01-02" };
    expect(enxugarParaPartidos(parseProcessoResumo(bruto))).toEqual({
      id: 8984112, sigla: "PL", partidos: [], outroAutor: "Câmara dos Deputados", incompleta: false,
    });
  });
});

describe("agregarPorPartido", () => {
  const m = (id: number, sigla: string, partidos: string[], outroAutor: string | null = null, incompleta = false): MateriaPorPartido =>
    ({ id, sigla, partidos, outroAutor, incompleta });

  it("coautoria conta para cada partido; primeiro autor soma o total com partido", () => {
    const r = agregarPorPartido([
      m(1, "PL", ["PL"]),
      m(2, "PL", ["PT", "PL"]),
      m(3, "REQ", ["PL"], null, true),
      m(4, "PL", [], "Câmara dos Deputados"),
      m(5, "PDL", [], "Câmara dos Deputados"),
      m(6, "MPV", [], "Presidência da República"),
    ]);
    expect(r.totalMaterias).toBe(6);
    expect(r.comAutorDePartido).toBe(3);
    expect(r.semAutorDePartido).toBe(3);
    expect(r.emCoautoriaDePartidos).toBe(1);
    expect(r.autoriaIncompleta).toBe(1);
    expect(r.partidos).toEqual([
      { partido: "PL", materias: 3, comoPrimeiroAutor: 2, porSigla: { PL: 2, REQ: 1 } },
      { partido: "PT", materias: 1, comoPrimeiroAutor: 1, porSigla: { PL: 1 } },
    ]);
    expect(r.partidos.reduce((s, p) => s + p.comoPrimeiroAutor, 0)).toBe(r.comAutorDePartido);
    expect(r.outrosAutores).toEqual([
      { autor: "Câmara dos Deputados", materias: 2 },
      { autor: "Presidência da República", materias: 1 },
    ]);
  });

  it("a mesma matéria vinda duas vezes conta uma", () => {
    const r = agregarPorPartido([m(1, "PL", ["PL"]), m(1, "PL", ["PL"])]);
    expect(r.totalMaterias).toBe(1);
    expect(r.partidos[0].materias).toBe(1);
  });

  it("corta outros autores no topo pedido", () => {
    const r = agregarPorPartido([m(1, "PL", [], "A"), m(2, "PL", [], "B"), m(3, "PL", [], "B")], 1);
    expect(r.outrosAutores).toEqual([{ autor: "B", materias: 2 }]);
    expect(r.semAutorDePartido).toBe(3);
  });
});
