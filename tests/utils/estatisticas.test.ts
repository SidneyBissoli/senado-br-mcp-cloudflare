import { describe, it, expect } from "vitest";
import {
  computarEstatisticas,
  percentil,
  formatarBRL,
  rotularPercentis,
  arredondarEstatisticas,
  type Estatisticas,
  type EstatisticasPorGrupo,
} from "../../src/utils/estatisticas.js";

/** 10,20,…,100 — chosen so the type-7 percentiles are hand-verifiable against numpy. */
const DEZ = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map((v) => ({ v }));
const valorDe = (r: Record<string, unknown>) => r.v as number;

describe("percentil (type 7 / numpy / Excel PERCENTILE.INC)", () => {
  const asc = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
  it("interpolates linearly between neighbouring ranks", () => {
    // numpy.percentile([10..100], q) references:
    expect(percentil(asc, 0.25)).toBeCloseTo(32.5, 10);
    expect(percentil(asc, 0.5)).toBeCloseTo(55, 10);
    expect(percentil(asc, 0.75)).toBeCloseTo(77.5, 10);
    expect(percentil(asc, 0.9)).toBeCloseTo(91, 10);
    expect(percentil(asc, 0.95)).toBeCloseTo(95.5, 10);
    expect(percentil(asc, 0.99)).toBeCloseTo(99.1, 10);
  });
  it("returns the endpoints at q=0 and q=1", () => {
    expect(percentil(asc, 0)).toBe(10);
    expect(percentil(asc, 1)).toBe(100);
  });
  it("handles empty and singleton arrays", () => {
    // Vazio devolve null desde @sbissoli/mcp-stats 0.3.0: nao existe "o
    // percentil 50 de nada", e devolver 0 era o primeiro elo da cadeia que
    // fazia a resposta narrar "metade dos valores e igual ou inferior a R$ 0,00".
    expect(percentil([], 0.5)).toBeNull();
    expect(percentil([42], 0.9)).toBe(42);
  });
});

describe("computarEstatisticas (no grouping)", () => {
  const r = computarEstatisticas(DEZ, valorDe, { topN: 3 }) as Estatisticas;

  it("computes the scalar summary", () => {
    expect(r.n).toBe(10);
    expect(r.soma).toBe(550);
    expect(r.minimo).toBe(10);
    expect(r.maximo).toBe(100);
    expect(r.media).toBe(55);
    expect(r.mediana).toBe(55);
    expect(r.desvioPadrao).toBeCloseTo(28.722813, 5); // population std = sqrt(825)
  });

  it("exposes the six percentiles", () => {
    expect(r.percentis).toMatchObject({ p25: 32.5, p50: 55, p75: 77.5, p90: 91 });
    expect(r.percentis.p95).toBeCloseTo(95.5, 10);
    expect(r.percentis.p99).toBeCloseTo(99.1, 10);
  });

  it("carries the value into argMax/argMin", () => {
    expect(r.argMax).toMatchObject({ valor: 100 });
    expect(r.argMin).toMatchObject({ valor: 10 });
  });

  it("returns top/bottom of size topN, correctly ordered", () => {
    expect(r.top.map((e) => e.valor)).toEqual([100, 90, 80]);
    expect(r.bottom.map((e) => e.valor)).toEqual([10, 20, 30]);
  });

  it("omits top/bottom when topN is 0 (default)", () => {
    const s = computarEstatisticas(DEZ, valorDe) as Estatisticas;
    expect(s.top).toEqual([]);
    expect(s.bottom).toEqual([]);
  });
});

describe("computarEstatisticas — identifiers and tie-breaks", () => {
  it("argMax carries the identifier fields via `identificar`", () => {
    const folha = [
      { seq: 1, nome: "ANA", bruto: 30 },
      { seq: 2, nome: "BENTO", bruto: 90 },
      { seq: 3, nome: "CARLA", bruto: 60 },
    ];
    const r = computarEstatisticas(folha, (x) => x.bruto as number, {
      identificar: (x) => ({ sequencial: x.seq, nome: x.nome }),
    }) as Estatisticas;
    expect(r.argMax).toEqual({ sequencial: 2, nome: "BENTO", valor: 90 });
    expect(r.argMin).toEqual({ sequencial: 1, nome: "ANA", valor: 30 });
  });

  it("breaks argMax/argMin ties by smallest `desempate` (stable)", () => {
    const empatados = [
      { seq: 7, bruto: 100 },
      { seq: 3, bruto: 100 }, // same value, smaller seq -> should win argMax
      { seq: 5, bruto: 10 },
      { seq: 2, bruto: 10 }, // same value, smaller seq -> should win argMin
    ];
    const r = computarEstatisticas(empatados, (x) => x.bruto as number, {
      identificar: (x) => ({ sequencial: x.seq }),
      desempate: (x) => x.seq as number,
    }) as Estatisticas;
    expect(r.argMax).toMatchObject({ sequencial: 3, valor: 100 });
    expect(r.argMin).toMatchObject({ sequencial: 2, valor: 10 });
  });
});

describe("computarEstatisticas — grouping", () => {
  it("computes statistics per group, ordered by total desc", () => {
    const folha = [
      { tipo: "Normal", bruto: 100 },
      { tipo: "Normal", bruto: 200 },
      { tipo: "Suplementar", bruto: 50 },
    ];
    const r = computarEstatisticas(folha, (x) => x.bruto as number, {
      agruparPor: (x) => x.tipo as string,
    }) as EstatisticasPorGrupo;
    expect(r.totalGrupos).toBe(2);
    expect(r.aviso).toBeUndefined();
    expect(r.grupos.map((g) => g.grupo)).toEqual(["Normal", "Suplementar"]); // Normal (300) before Suplementar (50)
    expect(r.grupos[0]).toMatchObject({ grupo: "Normal", n: 2, soma: 300, media: 150 });
    expect(r.grupos[1]).toMatchObject({ grupo: "Suplementar", n: 1, soma: 50 });
  });

  it("caps the number of groups and emits an aviso", () => {
    const muitos = Array.from({ length: 60 }, (_, i) => ({ g: `grupo${i}`, v: i }));
    const r = computarEstatisticas(muitos, (x) => x.v as number, {
      agruparPor: (x) => x.g as string,
      maxGrupos: 50,
    }) as EstatisticasPorGrupo;
    expect(r.totalGrupos).toBe(60);
    expect(r.grupos).toHaveLength(50);
    expect(r.aviso).toContain("50 de 60 grupos");
  });
});

describe("computarEstatisticas — empty input", () => {
  it("returns an UNDEFINED result, not a zeroed one", () => {
    const r = computarEstatisticas([], valorDe, { topN: 5 }) as Estatisticas;
    expect(r.n).toBe(0);
    expect(r.argMax).toBeNull();
    expect(r.argMin).toBeNull();
    expect(r.top).toEqual([]);
    // `n` e `soma` seguem numericos: zero registro e um fato, e a soma vazia e
    // zero por definicao. Sao os dois campos em que o zero nao mente.
    expect(r.soma).toBe(0);
    // O resto e INDEFINIDO. Zero atravessa qualquer validacao de tipo, tem
    // cara de medida e nao deixa rastro; null obriga quem consome a decidir.
    expect(r.minimo).toBeNull();
    expect(r.maximo).toBeNull();
    expect(r.media).toBeNull();
    expect(r.mediana).toBeNull();
    expect(r.desvioPadrao).toBeNull();
    expect(r.percentis).toEqual({ p25: null, p50: null, p75: null, p90: null, p95: null, p99: null });
  });
});

describe("formatarBRL", () => {
  it("formats with pt-BR grouping and 2 decimals", () => {
    expect(formatarBRL(90026.29)).toBe("R$ 90.026,29");
    expect(formatarBRL(1234567.5)).toBe("R$ 1.234.567,50");
    expect(formatarBRL(0)).toBe("R$ 0,00");
    expect(formatarBRL(9.9)).toBe("R$ 9,90");
  });

  it("handles negatives (estornos)", () => {
    expect(formatarBRL(-4000)).toBe("-R$ 4.000,00");
  });
});

describe("rotularPercentis", () => {
  const raw = { p25: 45210, p50: 55659.56, p75: 70000, p90: 85000, p95: 88000, p99: 90026.29 };

  it("returns an ordered labeled list, not a p25..p99 object", () => {
    const lista = rotularPercentis(raw);
    expect(lista.map((p) => p.percentil)).toEqual([25, 50, 75, 90, 95, 99]);
    expect((lista as any).p99).toBeUndefined();
  });

  it("spells out each percentile in plain Portuguese with the BRL value", () => {
    const lista = rotularPercentis(raw);
    const p99 = lista.find((p) => p.percentil === 99)!;
    expect(p99.valor).toBe(90026.29);
    expect(p99.rotulo).toBe("99º percentil — R$ 90.026,29");
  });

  it("flags p50 as the median", () => {
    const p50 = rotularPercentis(raw).find((p) => p.percentil === 50)!;
    expect(p50.rotulo).toBe("mediana (50º percentil) — R$ 55.659,56");
  });

  it.each([
    { valores: [10, 30], esperado: 25 },
    { valores: [10, 30, 30, 30], esperado: 30 },
    { valores: [30], esperado: 30 },
    { valores: [-40, -20], esperado: -25 },
  ])("identifica o percentil sem afirmar uma frequência observada em $valores", ({ valores, esperado }) => {
    const e = computarEstatisticas(valores.map(v => ({ v })), valorDe) as Estatisticas;
    const lista = rotularPercentis(e.percentis);
    expect(lista.find(p => p.percentil === 75)).toEqual({
      percentil: 75, valor: esperado, rotulo: `75º percentil — ${formatarBRL(esperado)}`,
    });
    for (const p of lista) {
      expect(p.rotulo).toContain(`${p.percentil}º percentil`);
      expect(p.rotulo).not.toMatch(/%|metade/);
    }
  });

  it("preserva a ausência de medidas quando não há observações", () => {
    const e = computarEstatisticas([], valorDe) as Estatisticas;
    for (const p of rotularPercentis(e.percentis)) {
      expect(p.valor).toBeNull();
      expect(p.rotulo).toContain("indefinid");
      expect(p.rotulo).not.toContain("R$");
    }
  });

  it("accepts an injectable value formatter for non-BRL units", () => {
    const lista = rotularPercentis(raw, (n) => `${n} pts`);
    expect(lista[0].rotulo).toContain("pts");
    expect(lista[0].rotulo).not.toContain("R$");
  });
});

describe("arredondarEstatisticas", () => {
  it("rounds scalars to 2 decimals and emits percentis as the labeled list", () => {
    const e = computarEstatisticas(DEZ, valorDe, { topN: 0 }) as Estatisticas;
    const out = arredondarEstatisticas(e) as Extract<ReturnType<typeof arredondarEstatisticas>, { percentis: unknown }>;
    expect(Array.isArray(out.percentis)).toBe(true);
    expect(out.percentis.every((p) => typeof p.rotulo === "string" && p.rotulo.length > 0)).toBe(true);
    expect(out.media).toBe(55);
  });

  /**
   * O defeito que este bloco existe para impedir, medido em producao em
   * 14/09/2026: `senado_ceaps({ano: 2024, estatisticas: true, nomeSenador:
   * "ZZQX INEXISTENTE"})` -- ano valido, filtro que nao casa nada -- respondia
   * a distribuicao inteira em zero e NARRADA por extenso ("mediana -- metade
   * dos valores e igual ou inferior a R$ 0,00"), com proveniencia completa.
   *
   * A assercao central varre a saida atras de QUALQUER valor formatado, em vez
   * de pinar a frase que o defeito escrevia: sobrevive a reescrita de rotulo e
   * reprova na hora se alguem voltar a citar numero no caso vazio.
   */
  it("sem registro nenhum: troca o bloco por um aviso, sem citar valor", () => {
    const e = computarEstatisticas([], valorDe, { topN: 5 }) as Estatisticas;
    const out = arredondarEstatisticas(e) as Record<string, unknown>;

    expect(out.n).toBe(0);
    expect(typeof out.aviso).toBe("string");
    expect(String(out.aviso)).toMatch(/n[aã]o significa que os valores sejam zero/i);
    for (const campo of ["soma", "minimo", "maximo", "media", "mediana", "desvioPadrao", "percentis"]) {
      expect(out, `nao deveria emitir ${campo}`).not.toHaveProperty(campo);
    }
    expect(JSON.stringify(out)).not.toMatch(/R\$\s*-?[\d.,]+/);
  });

  it("zero legitimo continua sendo zero: valores medidos que somam nada", () => {
    // A distincao que tudo isto defende -- "nao medi" contra "medi e deu zero".
    // Quatro despesas de R$ 0,00 SAO uma medicao, e tem de sair narradas.
    const zeros = [0, 0, 0, 0].map((v) => ({ v }));
    const e = computarEstatisticas(zeros, valorDe, { topN: 0 }) as Estatisticas;
    const out = arredondarEstatisticas(e) as Record<string, unknown>;
    expect(out.n).toBe(4);
    expect(out).not.toHaveProperty("aviso");
    expect(out.media).toBe(0);
    expect(JSON.stringify(out)).toMatch(/R\$ 0,00/);
  });
});
