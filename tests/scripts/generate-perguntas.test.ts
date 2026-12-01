import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { diferencasDoGabarito } from "../../scripts/eval/generate-perguntas.js";
import type { GoldenQuestion, QuestionsFile } from "../../scripts/eval/types.js";

// Proteção do gabarito (01/12/2026): regenerar com uma spec antiga não pode desfazer, calado, o
// gabarito atualizado à mão no JSON (B03, F08, F02 de 01/12).
const emVigor = (JSON.parse(readFileSync(join(process.cwd(), "scripts", "eval", "perguntas.json"), "utf8")) as QuestionsFile).perguntas;

describe("diferencasDoGabarito", () => {
  it("spec igual ao JSON: nada a apontar", () => {
    expect(diferencasDoGabarito(emVigor, structuredClone(emVigor))).toEqual([]);
  });

  it("spec antiga desfaria o gabarito novo: aponta o campo, com o valor atual e o gerado", () => {
    const antiga: GoldenQuestion[] = structuredClone(emVigor);
    const b03 = antiga.find((q) => q.id === "B03")!;
    const atual = b03.esperado;
    b03.esperado = "sem agregação (declarar limite)";
    b03.ferramentasEsperadas = [];
    const d = diferencasDoGabarito(emVigor, antiga);
    expect(d).toHaveLength(2);
    expect(d[0]).toBe(`B03.esperado: ${JSON.stringify(atual)} → "sem agregação (declarar limite)"`);
    expect(d[1]).toMatch(/^B03\.ferramentasEsperadas: /);
  });

  it("pergunta que sumiria e pergunta nova também contam", () => {
    const gerado: GoldenQuestion[] = structuredClone(emVigor).filter((q: GoldenQuestion) => q.id !== "F08");
    gerado.push({ ...structuredClone(emVigor[0]), id: "Z99" });
    expect(diferencasDoGabarito(emVigor, gerado)).toEqual(["F08: SUMIRIA (está no JSON, não na spec)", "Z99: pergunta NOVA na spec"]);
  });
});
