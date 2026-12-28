import { describe, expect, it } from "vitest";
import { minimizeToolResultForProfile } from "../src/app-surface.js";

describe("texto JSON do contêiner", () => {
  const fontes = { provenance: [{ source_url: "https://example.org" }], attribution: ["https://example.org"] };
  const r = {
    structuredContent: { ...fontes, total: null, avisoParametros: "aviso", meta: { fonte: "a", motivo: "b", total: 0 } },
    content: [{ type: "text", text: "{}" }, { type: "text", text: "rodapé" }],
    _meta: { interno: true },
  };
  for (const perfil of ["full", "openai-app"] as const) {
    it("espelha proveniência e aviso depois de aplicar " + perfil, () => {
      const saida = minimizeToolResultForProfile(r, perfil, true) as typeof r;
      expect(saida.structuredContent).toEqual({ ...r.structuredContent,
        meta: perfil === "full" ? r.structuredContent.meta : { total: 0 } });
      expect(saida.content).toEqual([{ type: "text", text: JSON.stringify(saida.structuredContent) }]);
      expect(saida._meta).toEqual(r._meta);
      expect(r.content).toHaveLength(2);
    });
  }
  it("preserva o erro e o texto dos clientes com contrato próprio", () => {
    const erro = { ...r, isError: true };
    expect(minimizeToolResultForProfile(erro, "full", true)).toBe(erro);
    expect(minimizeToolResultForProfile(r, "full")).toBe(r);
  });
});
