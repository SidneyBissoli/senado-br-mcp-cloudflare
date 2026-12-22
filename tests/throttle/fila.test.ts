import { expect, it, vi } from "vitest";
import { transporteSenado, upstreamFetch, upstreamIo } from "../../src/throttle/upstream.js";

function consultar(fetch: (request: Request) => Promise<Response>) {
  return transporteSenado.run({ fila: { fetch }, signal: new AbortController().signal },
    () => upstreamFetch("/processo"));
}

it("mantém cada transporte no seu contexto e encaminha mais de seis consultas", async () => {
  const ids = Array.from({ length: 16 }, (_, i) => i);
  const respostas = await Promise.all(ids.map(id => consultar(async r => {
    expect(r.url).toContain("/processo.json");
    expect(r.headers.get("X-MCP-Bytes")).toBe("5242880");
    expect(Number(r.headers.get("X-MCP-Prazo"))).toBeGreaterThan(Date.now());
    return Response.json(id);
  })));
  expect(respostas).toEqual(ids);
});

it("não repete a recusa da fila e preserva a repetição da fonte", async () => {
  const fila = vi.fn(async () => new Response(null, { status: 409, headers: { "X-MCP-Fila": "cheia" } }));
  await expect(consultar(fila)).rejects.toMatchObject({ status: 503, name: "UpstreamError" });
  expect(fila).toHaveBeenCalledTimes(1);
  const espera = vi.spyOn(upstreamIo, "sleep").mockResolvedValue();
  try {
    const origem = vi.fn().mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(Response.json(42));
    expect(await consultar(origem)).toBe(42);
    expect(origem).toHaveBeenCalledTimes(2);
  } finally {
    espera.mockRestore();
  }
});
