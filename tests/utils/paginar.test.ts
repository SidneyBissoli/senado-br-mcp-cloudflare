import { describe, expect, it } from "vitest";
import { paginar } from "../../src/utils/paginar.js";
import { podarUsosPalavra } from "../../src/tools/plenario.js";
import { resumirDiasDeHoraExtra } from "../../src/tools/servidores.js";

describe("paginar", () => {
  const xs = Array.from({ length: 7 }, (_, i) => i + 1);
  it("total da lista, count da página, aviso com a próxima e a dica", () => {
    const p = paginar(xs, 3, 1, "itens", "ou filtre");
    expect(p).toMatchObject({ total: 7, count: 3, pagina: 1, itens: [1, 2, 3] });
    expect(p.aviso).toBe("Exibindo 3 de 7 itens (página 1). Use pagina=2 para os próximos, ou filtre.");
  });
  it("última página sem aviso; além do fim vazia com total intacto", () => {
    expect(paginar(xs, 3, 3, "itens")).toMatchObject({ count: 1, itens: [7] });
    expect(paginar(xs, 3, 3, "itens")).not.toHaveProperty("aviso");
    expect(paginar(xs, 3, 9, "itens")).toMatchObject({ total: 7, count: 0, itens: [] });
  });
});

describe("podarUsosPalavra (encontro_plenario)", () => {
  it("tira usosPalavra em qualquer profundidade e conta as falas DISTINTAS", () => {
    const enc = {
      codigo: "1",
      usosPalavra: { usoPalavra: [{ codigo: 10 }, { codigo: 11 }] },
      itensPauta: { itemPauta: [{ codigo: "a", usosPalavra: { usoPalavra: [{ codigo: 10 }] }, itensResultado: { x: 1 } }] },
    };
    const { podado, codigos } = podarUsosPalavra([enc]);
    expect(JSON.stringify(podado)).not.toContain("usosPalavra");
    expect((podado as any)[0].itensPauta.itemPauta[0].itensResultado).toEqual({ x: 1 });
    expect(codigos.size).toBe(2);
  });
});

describe("resumirDiasDeHoraExtra (horas_extras em lista)", () => {
  it("soma as horas, conta os dias e lista os setores distintos", () => {
    const r = resumirDiasDeHoraExtra([
      { dia: "1", quantidade: "02h00", setor_prestacao: { sigla: "GSA" } },
      { dia: "2", quantidade: "01h21", setor_prestacao: { sigla: "GSA" } },
      { dia: "3", quantidade: "00h59", setor_prestacao: { sigla: "SGM" } },
    ]);
    expect(r).toEqual({ dias: 3, horas: "04h20", setores: ["GSA", "SGM"] });
  });
  it("detalhe ausente vira zero, sem lançar", () => {
    expect(resumirDiasDeHoraExtra(null)).toEqual({ dias: 0, horas: "00h00", setores: [] });
  });
});
