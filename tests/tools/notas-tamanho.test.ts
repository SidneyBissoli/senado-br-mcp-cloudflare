import { describe, expect, it } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

for (const perfil of ["full", "openai-app"] as const) describe("Texto das notas em " + perfil, () => {
  const { chamar } = fonteLocal(perfil);
  const ler = (quartos: unknown[], parametros = {}) => chamar("notas_taquigraficas", {
    tipo: "reuniao", id: 12078, modo: "texto", ...parametros,
  }, () => ({ notasTaquigraficas: { quartos } }));
  it("mede o JSON, mantém blocos inteiros e retoma pela primeira sequência não entregue", async () => {
    const quartos = Array.from({ length: 20 }, (_, i) => ({ sequencia: i + 101, texto: String(i) + 'é🟢"\n'.repeat(700) }));
    const todos = [];
    let sequenciaInicio = 101;
    for (let i = 0; i < 20; i++) {
      const s = await ler(quartos, { sequenciaInicio, sequenciaFim: 120 });
      expect(s.totalBlocos).toBe(20);
      todos.push(...s.blocos.map((b: any) => ({ sequencia: b.sequencia, texto: b.texto })));
      if (!s.proximaSequencia) break;
      expect(s.proximaSequencia).toBe(todos.at(-1).sequencia + 1);
      expect(s.intervalo.sequenciaFim).toBe(todos.at(-1).sequencia);
      expect(s.aviso).toContain("sequenciaInicio=" + s.proximaSequencia);
      sequenciaInicio = s.proximaSequencia;
    }
    expect(todos).toEqual(quartos);
  });
  it("sinaliza parte fora do intervalo e parâmetro sem efeito no resumo", async () => {
    const quartos = [{ sequencia: 4, texto: "curto" }];
    await expect(ler(quartos, { sequenciaInicio: 4, parteTexto: 2 })).rejects.toThrow(/Parte de texto indisponível/);
    const resumo = await ler(quartos, { modo: "resumo", parteTexto: 2 });
    expect(resumo.avisoParametros).toContain("parteTexto");
    expect(resumo.blocos[0].trecho).toBe("curto");
  });
  it("não aplica uma parte a outro bloco após lacuna ou filtro", async () => {
    const quartos = [{ sequencia: 2, texto: "antes" }, { sequencia: 4, texto: "depois".repeat(12000) }];
    for (const args of [{ sequenciaInicio: 3 }, { sequenciaInicio: 2, orador: "depois" }, {}]) {
      await expect(ler(quartos, { ...args, parteTexto: 2 })).rejects.toThrow(/sequência exata/);
    }
  });
  it("recompõe um bloco grande sem dividir um caractere nem perder o bloco seguinte", async () => {
    const texto = 'a🟢\n'.repeat(24000);
    const quartos = [{ sequencia: 3, texto }, { sequencia: 7, texto: "fim" }];
    let completo = "";
    for (let parteTexto = 1; parteTexto <= 20; parteTexto++) {
      const r = await ler(quartos, { sequenciaInicio: 3, parteTexto });
      expect(r.blocos).toHaveLength(1);
      expect(r.blocos[0].texto).not.toMatch(/[\uD800-\uDBFF]$/);
      completo += r.blocos[0].texto;
      expect(r.trechoTexto).toMatchObject({ parteTexto, fim: completo.length, total: texto.length });
      if (!r.proximaParteTexto) {
        expect(r.proximaSequencia).toBe(7);
        break;
      }
      expect(r.proximaSequencia).toBeUndefined();
      expect(r.aviso).toContain("parteTexto=" + (parteTexto + 1));
    }
    expect(completo).toBe(texto);
    expect((await ler(quartos, { sequenciaInicio: 7 })).blocos[0].texto).toBe("fim");
  });
});
