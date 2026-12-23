import { describe, expect, it } from "vitest";
import { fonteLocal, captura } from "../support/fonte-local.js";
import { minimizeToolResultForProfile } from "../../src/app-surface.js";

describe.each(["full", "openai-app"] as const)("P10 no perfil %s", perfil => {
  const { chamar } = fonteLocal(perfil);

  it("P10 conserva a meta de apoios da ideia 80429", async () => {
    const html = captura("ecidadania_obter_ideia-80429").interacoes[0].texto;
    const s = await chamar("ecidadania_obter_ideia", { id: 80429 }, () => new Response(html));
    expect(s.meta).toBe(20000);
  });

  it("P10 preserva validade no texto e nos dados e retira só informação operacional no app", () => {
    const dados = { meta: { fonte: "d1-stale", possivelDesatualizacao: true, amostraParcial: true } };
    const r = minimizeToolResultForProfile({ structuredContent: dados, content: [{ text: JSON.stringify(dados) }] }, perfil) as any;
    expect(r.structuredContent.meta).toMatchObject({ possivelDesatualizacao: true, amostraParcial: true });
    expect(JSON.parse(r.content[0].text)).toEqual(r.structuredContent);
    expect("fonte" in r.structuredContent.meta).toBe(perfil === "full");
  });
});
