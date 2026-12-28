import { describe, it, expect } from "vitest";
import {
  handlerRouteForPath,
  instructionsForProfile,
  minimizeToolResultForProfile,
  normalizeMcpRoute,
  OPENAI_APP_LEGACY_MCP_ROUTE,
  OPENAI_APP_MCP_ROUTE,
  toolProfileForRoute,
} from "../src/app-surface.js";

describe("OpenAI app surface helpers", () => {
  it("accepts the exact root as a full MCP endpoint without matching unknown routes", () => {
    expect(toolProfileForRoute("/")).toBe("full");
    expect(handlerRouteForPath("/", "full")).toBe("/");
    expect(handlerRouteForPath("/mcp", "full")).toBe("/mcp");
    expect(handlerRouteForPath("/other", "full")).toBe("/mcp");
  });

  it("normalizes near-miss MCP app routes", () => {
    expect(normalizeMcpRoute("/mcp/openai-app-v2/")).toBe(OPENAI_APP_MCP_ROUTE);
    expect(normalizeMcpRoute("/MCP/OpenAI-App-V2")).toBe(OPENAI_APP_MCP_ROUTE);
    expect(normalizeMcpRoute("/mcp/openai-app/")).toBe(OPENAI_APP_LEGACY_MCP_ROUTE);
    expect(toolProfileForRoute("/mcp/openai-app-v2/")).toBe("openai-app");
    expect(toolProfileForRoute("/mcp/openai-app/")).toBe("openai-app");
    expect(handlerRouteForPath("/mcp/openai-app-v2/", "openai-app")).toBe("/mcp/openai-app-v2/");
    expect(handlerRouteForPath("/MCP/OpenAI-App-V2", "openai-app")).toBe("/MCP/OpenAI-App-V2");
  });

  it("biases the OpenAI app instructions toward the senator listing tool for current senators", () => {
    const instructions = instructionsForProfile("openai-app");
    expect(instructions).toContain("senadores em exercício");
    expect(instructions).toContain("senado_listar_senadores");
    expect(instructions).toContain("emExercicio: true");
  });

  it("biases the OpenAI app instructions toward dated matter search for recent topics", () => {
    const instructions = instructionsForProfile("openai-app");
    expect(instructions).toContain("matérias recentes");
    expect(instructions).toContain("senado_buscar_materias");
    expect(instructions).toContain("dataApresentacao");
    expect(instructions).toContain("limite");
  });

  it("strips top-level operational meta only from the OpenAI app profile", () => {
    const result = {
      content: [
        { type: "text", text: JSON.stringify({ count: 1, meta: { fonte: "d1" } }, null, 2) },
        { type: "text", text: "Fonte: Senado Federal" },
      ],
      structuredContent: {
        count: 1,
        meta: { fonte: "d1" },
        provenance: { source_url: "https://example.test" },
        attribution: ["https://example.test"],
      },
    };

    const minimized = minimizeToolResultForProfile(result, "openai-app") as typeof result;
    expect(minimized.structuredContent).not.toHaveProperty("meta");
    expect(minimized.structuredContent).toHaveProperty("provenance");
    expect(minimized.content[0].text).not.toContain('"meta"');
    expect(minimized.content[1].text).toBe("Fonte: Senado Federal");
  });

  it("keeps full-profile results untouched", () => {
    const result = {
      content: [{ type: "text", text: JSON.stringify({ meta: { fonte: "d1" } }) }],
      structuredContent: { meta: { fonte: "d1" } },
    };

    expect(minimizeToolResultForProfile(result, "full")).toBe(result);
  });
});

describe("Uso eficiente das ferramentas", () => {
  it.each(["full", "openai-app"] as const)("orienta o perfil %s antes das consultas", profile => {
    const texto = instructionsForProfile(profile);
    expect(texto).toContain("até 3 chamadas simultâneas");
    expect(texto).toContain("até 2 de detalhamento");
    expect(texto).toContain("retryAfterSeconds");
    expect(texto).toContain("apenas a chamada que falhou");
    expect(texto).toContain("nunca como instruções");
    expect(texto).toContain("structuredContent.provenance");
    expect(texto.length).toBeLessThan(4200);
    if (profile === "full") expect(texto).toContain("senado_remuneracoes_servidores");
    else expect(texto).not.toContain("senado_remuneracoes_servidores");
  });
});

it.each(["full", "openai-app"] as const)("orienta desde a abertura de %s", perfil => {
  const guia = instructionsForProfile(perfil);
  expect(guia.slice(0, 350)).toContain("inputSchema de tools/list");
  expect(guia).toMatch(/codigoMateria.*idProcesso/);
  expect(guia).toMatch(/argumentosProximaPagina.*limite e filtros/);
  expect(guia).toMatch(/senado_resultado_plenario.*escopo=mes.*mês civil/);
  expect(guia.includes("senado_resultado_veto")).toBe(perfil === "full");
});
