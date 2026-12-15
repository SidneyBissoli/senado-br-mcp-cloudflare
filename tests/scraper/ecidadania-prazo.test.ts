/**
 * O prazo da ida ao e-Cidadania cobre o CORPO, não só os cabeçalhos. No modo
 * `response`, o `@sbissoli/mcp-upstream` desarma o cronômetro quando chegam os
 * cabeçalhos; sem `PrazoDoCorpo`, um portal que trava no corpo pendurava a chamada.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchEcidadaniaJson, fetchPage, PRAZO_LEITURA_DE_AGORA_MS } from "../../src/scraper/ecidadania.js";

const mockFetch = vi.fn();

/** Cabeçalhos chegam; o corpo só termina (com erro) quando o sinal da ida aborta. */
function cabecalhosSemCorpo() {
  mockFetch.mockImplementation((_url: string, init: { signal: AbortSignal }) =>
    Promise.resolve(
      new Response(
        new ReadableStream({
          start(c) {
            init.signal.addEventListener("abort", () =>
              c.error(Object.assign(new Error("aborted"), { name: "AbortError" })),
            );
          },
        }),
        { status: 200 },
      ),
    ),
  );
}

beforeEach(() => {
  vi.stubGlobal("fetch", mockFetch);
  vi.clearAllMocks();
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("e-Cidadania: prazo no corpo", () => {
  it("página HTML que trava no corpo sai como timeout retryable da fonte", async () => {
    cabecalhosSemCorpo();
    const esperado = expect(fetchPage("/visualizacaoideia?id=1")).rejects.toMatchObject({
      message: "e-Cidadania: timeout (10s) ao acessar /visualizacaoideia?id=1",
      retryable: true,
      classe: "fonte",
    });
    await vi.advanceTimersByTimeAsync(10_500);
    await esperado;
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it("REST JSON que trava no corpo sai como o mesmo timeout", async () => {
    cabecalhosSemCorpo();
    const esperado = expect(fetchEcidadaniaJson("/restcolecaomaisideia")).rejects.toMatchObject({
      message: "e-Cidadania REST API: timeout (10s) ao acessar /restcolecaomaisideia",
      retryable: true,
    });
    await vi.advanceTimersByTimeAsync(10_500);
    await esperado;
  });

  it.each([
    ["o corpo", () => cabecalhosSemCorpo()],
    ["os cabeçalhos", () => mockFetch.mockImplementation((_u: string, init: { signal: AbortSignal }) => new Promise((_ok, falha) => {
      init.signal.addEventListener("abort", () => falha(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }))],
  ])("leitura de agora: %s travando, desiste em 4 s e repete uma vez", async (_o, travar) => {
    travar();
    const opts = { prazoMs: PRAZO_LEITURA_DE_AGORA_MS };
    const lida = fetchPage("/visualizacaoaudiencia?id=1", opts);
    await vi.advanceTimersByTimeAsync(3_900);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    mockFetch.mockResolvedValueOnce(new Response("<html>ok</html>", { status: 200 }));
    await vi.advanceTimersByTimeAsync(500);
    await expect(lida).resolves.toBe("<html>ok</html>");
    expect(mockFetch).toHaveBeenCalledTimes(2);

    const falha = expect(fetchPage("/visualizacaoaudiencia?id=1", opts)).rejects.toMatchObject({
      message: "e-Cidadania: timeout (4s) ao acessar /visualizacaoaudiencia?id=1", retryable: true,
    });
    await vi.advanceTimersByTimeAsync(8_400);
    await falha;
    expect(mockFetch).toHaveBeenCalledTimes(4);
  });

  it("leitura de agora: página removida (404) não se repete", async () => {
    mockFetch.mockImplementation(async () => new Response("", { status: 404 }));
    await expect(fetchPage("/visualizacaoaudiencia?id=1", { prazoMs: PRAZO_LEITURA_DE_AGORA_MS })).rejects.toMatchObject({ retryable: false });
    expect(mockFetch).toHaveBeenCalledOnce();
  });

  it("corpo que chega a tempo continua lido normalmente", async () => {
    mockFetch.mockResolvedValueOnce(new Response('[{"id":1}]', { status: 200 }));
    await expect(fetchEcidadaniaJson("/restcolecaomaisideia")).resolves.toEqual([{ id: 1 }]);
  });
});
