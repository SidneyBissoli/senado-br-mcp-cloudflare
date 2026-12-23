import { afterAll, afterEach, beforeEach, expect, vi } from "vitest";
import { criarClienteDeTeste } from "@sbissoli/mcp-tool-tests/cliente";
import { createServer } from "../../src/server.js";
import type { Env } from "../../src/types.js";
import { _resetStore } from "../../src/cache/l0-memory.js";
import { globalBucket } from "../../src/throttle/token-bucket.js";
import { upstreamIo } from "../../src/throttle/upstream.js";
import { relogioJanela } from "../../src/utils/janela.js";
import { LIMITE_RESPOSTA_CARACTERES } from "./casos-amplos.js";
import { lerGravacao } from "./gravacao.js";

export const captura = (id: string) => lerGravacao("tests/fixtures/tools/" + id)!;
export const corpo = (id: string, i = 0): any => captura(id).interacoes[i].json;
type Rota = (url: URL) => unknown;

/** SDK e transporte reais, com respostas em memória. Conta tentativas, inclusive retentativas. */
export function fonteLocal(toolProfile: "full" | "openai-app", manterCache = false) {
  const cliente = criarClienteDeTeste({
    criarServidor: () => createServer({} as Env, undefined, { toolProfile }),
    antesDeCadaChamada: () => { if (!manterCache) _resetStore(); },
  });
  const urls: string[] = [];
  beforeEach(() => {
    _resetStore();
    vi.spyOn(globalBucket, "tryConsume").mockReturnValue(true);
    vi.spyOn(upstreamIo, "sleep").mockResolvedValue(undefined);
    vi.spyOn(relogioJanela, "agora").mockReturnValue(new Date("2027-01-01T01:00:00Z"));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  afterAll(() => cliente.fechar());

  async function chamar(nome: string, args: Record<string, unknown>, rota: Rota = () => []) {
    urls.length = 0;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      urls.push(url.pathname.replace("/dadosabertos", "") + url.search);
      const valor = await rota(url);
      return valor instanceof Response ? valor : Response.json(valor);
    });
    const tool = ["search", "fetch"].includes(nome) ? nome : "senado_" + nome;
    const { estruturado: s, texto } = await cliente.chamarTool(tool, args);
    expect(texto.length).toBeLessThan(LIMITE_RESPOSTA_CARACTERES);
    expect(s.provenance).toBeTruthy();
    expect(s.attribution).toBeTruthy();
    if (s.aviso) expect(texto).toContain(JSON.stringify(s.aviso).slice(1, -1));
    return s;
  }

  async function recusar(nome: string, args: Record<string, unknown>, motivo: RegExp, rota?: Rota) {
    await expect(chamar(nome, args, rota)).rejects.toThrow(motivo);
    expect(urls).toEqual([]);
  }
  return { chamar, recusar, urls };
}
