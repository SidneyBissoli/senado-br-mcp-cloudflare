import { describe, it, expect, vi } from "vitest";
import { captura, fonteLocal } from "../support/fonte-local.js";

const gravacao = captura("obter_materia-158930");
function fonte(url: URL) {
  const r = gravacao.interacoes.find(x => new URL(x.url).pathname === url.pathname);
  if (!r) throw Error("caminho inesperado");
  return r.json;
}

describe("leituras públicas equivalentes de processos", () => {
  const { chamar, urls } = fonteLocal("full", true);
  it("reutiliza o processo e a relatoria, mantendo filtros, formatos e validade da tramitação", async () => {
    // O processo real excede os 256 KiB do L0. Simular o L1 do Miniflare.
    const cache = new Map<string, string>();
    vi.stubGlobal("caches", { default: {
      put: async (k: Request, r: Response) => cache.set(k.url, await r.text()),
      match: async (k: Request) => cache.has(k.url) ? new Response(cache.get(k.url)) : undefined,
    } });
    const m = await chamar("obter_materia", { codigoMateria: 158930 }, fonte);
    expect(urls).toHaveLength(3);
    expect(m.ementa).toBeTruthy();
    const p = await chamar("obter_processo", { idProcesso: 8503515 }, fonte);
    expect(p.id).toBe(8503515);
    expect(urls).toEqual([]);
    await chamar("processo_detalhe", { secao: "relatorias", codigoMateria: 158930 }, fonte);
    expect(urls).toEqual([]);
    await chamar("processo_detalhe", { secao: "relatorias", codigoMateria: 158931 }, fonte);
    expect(urls).toHaveLength(1);
    await chamar("obter_materia", { codigoMateria: 158930, secao: "tramitacao" }, fonte);
    expect(urls).toEqual(["/processo/8503515.json"]);
  });

  it("reaproveita a resposta da API entre buscas com os mesmos filtros", async () => {
    const a = await chamar("buscar_materias", { sigla: "PL", ano: 2023, numero: 1 }, fonte);
    expect(urls).toHaveLength(1);
    const b = await chamar("search_processos", { sigla: "PL", ano: 2023, numero: 1 }, fonte);
    expect(urls).toEqual([]);
    expect(a.materias).toHaveLength(1);
    expect(b.processos).toHaveLength(1);
    expect(a.provenance.retrieved_at).toBe(b.provenance.retrieved_at);
  });

  it("inicia o detalhe antes de terminar a relatoria", async () => {
    let liberar!: () => void;
    const detalhe = new Promise<void>(resolve => { liberar = resolve; });
    const m = await chamar("obter_materia", { codigoMateria: 158930 }, async url => {
      if (url.pathname.endsWith("/relatoria.json")) await detalhe;
      if (url.pathname.endsWith("/8503515.json")) liberar();
      return fonte(url);
    });
    expect(m.relator).toBeTruthy();
    expect(m.aviso).toBeUndefined();
  }, 3000);
});
