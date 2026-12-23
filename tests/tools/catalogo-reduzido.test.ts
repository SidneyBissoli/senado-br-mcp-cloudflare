import { describe, expect, it } from "vitest";
import { conectarComoCliente } from "@sbissoli/mcp-surface/cliente";
import { fonteLocal } from "../support/fonte-local.js";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";

describe.each(["full", "openai-app"] as const)("T02 no perfil %s", perfil => {
  const { chamar } = fonteLocal(perfil);

  it("T02 só orienta a buscar discursos onde há a ferramenta", async () => {
    const s = await chamar("encontro_plenario", { codigo: 1, secao: "resumo" },
      () => ({ encontros: { encontro: [{ usosPalavra: { usoPalavra: [{ codigo: 2 }] } }] } }));
    expect(s.usosDaPalavraOmitidos).toBe(1);
    expect(s.aviso.includes("senado_discursos_plenario")).toBe(perfil === "full");
    if (perfil === "openai-app") expect(s.aviso).toContain("senado_notas_taquigraficas");
  });

  it("T02 limita as remissões dos roteiros e dos recursos ao catálogo publicado", async () => {
    const c = await conectarComoCliente(createServer({} as Env, undefined, { toolProfile: perfil }));
    try {
      const tools = (await c.listTools()).tools;
      const nomes = new Set(tools.map(t => t.name));
      const conferir = (s: string) => expect((s.match(/senado_[a-z_]+/g) ?? []).filter(n => !nomes.has(n))).toEqual([]);
      conferir(c.getInstructions() ?? "");
      for (const p of (await c.listPrompts()).prompts) {
        const args = Object.fromEntries((p.arguments ?? []).map(a => [a.name, "2023"]));
        conferir(JSON.stringify((await c.getPrompt({ name: p.name, arguments: args })).messages));
      }
      for (const uri of ["senado://guia", "senado://catalogo"]) {
        const recurso = (await c.readResource({ uri })).contents[0];
        if (!("text" in recurso)) throw new Error("Esperado recurso em texto");
        const texto = recurso.text;
        conferir(texto);
        if (uri.endsWith("catalogo")) for (const nome of nomes) expect(texto).toContain(nome);
      }
      for (const t of tools) {
        // As duas descrições citam espaços de códigos incompatíveis ou qualificam o perfil completo.
        if (perfil === "openai-app" && t.name === "senado_obter_votacao") {
          expect(t.description).toContain("não são válidos aqui");
        } else if (perfil === "openai-app" && t.name === "senado_reuniao_comissao") {
          expect(t.description).toContain("no perfil completo");
        } else conferir(t.description ?? "");
        conferir(JSON.stringify(t.inputSchema));
      }
    } finally { await c.close(); }
  });
});
