import { describe, it, expect } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";
import { parseProcessoResumo, enxugarParaPartidos } from "../../src/tools/materias.js";
import { compactAutoria } from "../../src/tools/processos.js";

const mensagens = ["Autoria não informada", "Autoria não registrada."];

it.each(mensagens)("não conta a mensagem %s como uma pessoa", autoria => {
  expect(compactAutoria(autoria)).toMatchObject({
    autoria, situacaoAutoria: "indisponivel", totalAutores: null, autoresIdentificados: null,
  });
  expect(enxugarParaPartidos(parseProcessoResumo({ autoria })).indisponivel).toBe(true);
});
it("preserva o texto institucional que contém uma expressão parecida", () => {
  expect(compactAutoria("Comissão de Autoria não registrada").totalAutores).toBe(1);
});
for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar } = fonteLocal(perfil);
  it("preserva a indicação de ausência nas matérias", async () => {
    const linhas = mensagens.map((autoria, id) => ({ autoria, id: id + 1 }));
    const m = await chamar("buscar_materias", { sigla: "MEM", numero: 1 }, () => linhas);
    expect(m.materias.map((x: any) => x.autor)).toEqual(mensagens);
    expect(m.materias.map((x: any) => x.situacaoAutoria)).toEqual(["indisponivel", "indisponivel"]);
  });
  if (perfil === "full") it("avisa sobre a contagem indisponível nos processos", async () => {
    const p = await chamar("search_processos", { sigla: "PEC", numero: 17 }, () => [{ autoria: mensagens[1] }]);
    expect(p.aviso).toContain("indisponível");
    expect(p.processos[0].totalAutores).toBeNull();
  });
});
