import { describe, it, expect } from "vitest";
import { avisoDeProcessosNaoLidos, juntarFatias, planoDeLeitura, MAX_MESES_SEM_FILTRO } from "../../src/utils/processo-fatiado.js";

const HOJE = "2026-12-01";

describe("planoDeLeitura (busca do /processo)", () => {
  it("filtro que estreita: uma ida, mesmo com janela longa", () => {
    for (const k of ["sigla", "numero", "termo", "autor", "codigoParlamentarAutor"]) {
      expect(planoDeLeitura({ [k]: "x", dataInicioApresentacao: "2019-01-01", dataFimApresentacao: "2025-12-31" }, HOJE).tipo).toBe("unica");
    }
  });

  it("janela de até um mês: uma ida", () => {
    expect(planoDeLeitura({ dataInicioApresentacao: "2023-03-01", dataFimApresentacao: "2023-03-31" }, HOJE).tipo).toBe("unica");
  });

  it("janela de um ano sem filtro: doze meses do calendário", () => {
    const p = planoDeLeitura({ dataInicioApresentacao: "2023-01-01", dataFimApresentacao: "2023-12-31" }, HOJE);
    expect(p.tipo).toBe("meses");
    if (p.tipo !== "meses") return;
    expect(p.fatias).toHaveLength(12);
    expect(p.fatias[0]).toEqual({ inicio: "2023-01-01", fim: "2023-01-31" });
    expect(p.fatias[11]).toEqual({ inicio: "2023-12-01", fim: "2023-12-31" });
  });

  it("início sem fim: a janela vai até hoje", () => {
    const p = planoDeLeitura({ dataInicioApresentacao: "2026-06-15" }, HOJE);
    expect(p.tipo === "meses" && p.fatias.at(-1)).toEqual({ inicio: "2026-12-01", fim: HOJE });
  });

  it("mais de 24 meses sem filtro: recusa pedindo filtro", () => {
    const p = planoDeLeitura({ dataInicioApresentacao: "2019-01-01", dataFimApresentacao: "2025-12-31" }, HOJE);
    expect(p.tipo).toBe("recusa");
    expect(p.tipo === "recusa" && p.mensagem).toMatch(new RegExp(`${MAX_MESES_SEM_FILTRO} meses`));
  });

  it("`ano` sozinho: duas idas, por tramitação; com `tramitando`, uma", () => {
    expect(planoDeLeitura({ ano: "2025" }, HOJE).tipo).toBe("tramitacao");
    expect(planoDeLeitura({ ano: "2025", tramitando: "S" }, HOJE).tipo).toBe("unica");
  });

  it("`ano` com janela larga: fatia a janela por mês e mantém o ano", () => {
    expect(planoDeLeitura({ ano: "2025", dataInicioApresentacao: "2025-01-01", dataFimApresentacao: "2025-06-30" }, HOJE).tipo).toBe("meses");
  });
});

describe("juntarFatias", () => {
  it("junta na ordem da fonte (apresentação crescente, empate pelo id) sem repetir id", () => {
    const r = juntarFatias([
      [{ id: 3, dataApresentacao: "2025-02-01" }, { id: 1, dataApresentacao: "2025-01-05" }],
      [{ id: 2, dataApresentacao: "2025-01-05" }, { id: 3, dataApresentacao: "2025-02-01" }],
    ]);
    expect(r.map((p) => p.id)).toEqual([1, 2, 3]);
  });
});

describe("avisoDeProcessosNaoLidos", () => {
  it("nomeia os meses ou a parte que faltou; nada quando tudo veio", () => {
    expect(avisoDeProcessosNaoLidos([], { tipo: "tramitacao" })).toBeUndefined();
    expect(avisoDeProcessosNaoLidos(["2023-03"], { tipo: "meses", fatias: [] })).toMatch(/os meses 2023-03.*INCOMPLETOS/);
    expect(avisoDeProcessosNaoLidos(["em tramitação"], { tipo: "tramitacao" })).toMatch(/a parte em tramitação/);
  });
});
