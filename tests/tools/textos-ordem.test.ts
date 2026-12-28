import { describe, it, expect } from "vitest";
import { fonteLocal } from "../support/fonte-local.js";

for (const perfil of ["full", "openai-app"] as const) describe(perfil, () => {
  const { chamar } = fonteLocal(perfil);
  it("desempata antes do corte mesmo após renovação com outra ordem e datas ausentes", async () => {
    const docs = [1, 2, 3, 4, 5].map(id => ({
      id, urlDocumento: "https://a.invalid/" + id, dataDocumento: id <= 2 ? "2024-02-16" : null,
    }));
    const urls = [];
    for (let pagina = 1; pagina <= 6; pagina++) {
      const r = await chamar("obter_materia", { codigoMateria: 158930, secao: "textos", pagina, limite: 1 },
        () => pagina % 2 ? docs : [...docs].reverse());
      expect(r.total).toBe(5);
      if (pagina <= 5) urls.push(r.textos[0].url);
      else expect(r.count).toBe(0);
    }
    expect(urls).toEqual([2, 1, 5, 4, 3].map(id => "https://a.invalid/" + id));
  });

  it.each([50, 120])("recompõe os 958 textos em ordem inversa alternada, limite %i", async limite => {
    const docs = Array.from({ length: 958 }, (_, i) => ({
      id: i + 1, urlDocumento: "https://a.invalid/" + (i + 1), dataDocumento: i < 25 ? "2024-02-16" : null,
    }));
    const urls: string[] = [];
    for (let pagina = 1; pagina <= Math.ceil(docs.length / limite); pagina++) {
      const r = await chamar("obter_materia", { codigoMateria: 158930, secao: "textos", pagina, limite },
        () => pagina % 2 ? docs : [...docs].reverse());
      expect(r.total).toBe(docs.length);
      urls.push(...r.textos.map((t: { url: string }) => t.url));
    }
    const esperado = [...docs.slice(0, 25).reverse(), ...docs.slice(25).reverse()];
    expect(urls).toEqual(esperado.map(d => d.urlDocumento));
    expect(new Set(urls).size).toBe(docs.length);
  });
});
