import { afterEach, describe, expect, it, vi } from "vitest";
import { criarClienteDeTeste } from "@sbissoli/mcp-tool-tests/cliente";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { globalBucket } from "../../src/throttle/token-bucket.js";

afterEach(() => {
  _resetStore();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

for (const toolProfile of ["full", "openai-app"] as const) describe(toolProfile, () => {
  it.each(["L0", "L1"])("isola os textos por origem e matéria no %s e reutiliza a próxima página", async camada => {
    _resetStore();
    vi.spyOn(globalBucket, "tryConsume").mockReturnValue(true);
    const cache = new Map<string, string>();
    vi.stubGlobal("caches", camada === "L1" ? { default: {
      put: async (k: Request, r: Response) => cache.set(k.url, await r.text()),
      match: async (k: Request) => cache.has(k.url) ? new Response(cache.get(k.url)) : undefined,
    } } : undefined);
    const leituras: string[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const u = new URL(input instanceof Request ? input.url : String(input));
      const origem = u.origin + u.pathname.split("/processo/")[0];
      const chave = origem + "/" + u.searchParams.get("codigoMateria");
      leituras.push(chave);
      return Response.json([1, 2].map(n => ({
        dataDocumento: "2025-01-0" + n, urlDocumento: chave + "/" + n,
      })));
    });
    const a = "https://a.invalid/dadosabertos";
    const b = "https://b.invalid/dadosabertos";
    const ler = async (base: string, codigoMateria: number, pagina = 1) => {
      if (camada === "L1") _resetStore();
      const cliente = criarClienteDeTeste({
        criarServidor: () => createServer({ SENADO_BASE_URL: base } as Env, undefined, { toolProfile }),
      });
      try {
        const { estruturado: s } = await cliente.chamarTool("senado_obter_materia", {
          codigoMateria, secao: "textos", limite: 1, pagina,
        });
        expect(s.provenance.source_url).toBe(base + "/processo/documento");
        expect(s.total).toBe(2);
        expect(s.textos[0].url).toBe(base + "/" + codigoMateria + "/" + (3 - pagina));
      } finally {
        await cliente.fechar();
      }
    };
    await ler(a, 1);
    await ler(b, 1);
    await ler(a, 2);
    await ler(a, 1, 2);
    expect(leituras).toEqual([a + "/1", b + "/1", a + "/2"]);
  });
});
