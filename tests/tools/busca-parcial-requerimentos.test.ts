import { describe, it, expect } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar, urls } = fonteLocal(perfil, true);

  it("não afirma ausência de matéria em uma busca incompleta sem resultados", async () => {
    const args = { sigla: "requerimentos", palavraChave: "CPIVD", limite: 80, ordenarPor: "dataApresentacao", ordem: "asc" };
    const r = await chamar("buscar_materias", args, u =>
      u.searchParams.get("sigla") === "REQ" ? new Response("{") : []);
    expect(urls).toHaveLength(8);
    expect(r.count).toBe(0);
    expect(r.aviso).toMatch(/INCOMPLETOS/);
    expect(r.dica).not.toMatch(/nenhuma matéria/i);
    expect(r.dica).toMatch(/incompleta/i);
    expect(r.partesNaoLidas).toEqual(["requerimentos REQ"]);
    const s = await chamar("buscar_materias", args, () => [{ id: 1, codigoMateria: 42, identificacao: "REQ 1/2026" }]);
    expect(urls).toHaveLength(1);
    expect(s.total).toBe(1);
    expect(s.partesNaoLidas).toBeUndefined();
  });
});
