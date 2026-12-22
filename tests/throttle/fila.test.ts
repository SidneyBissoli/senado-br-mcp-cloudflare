import { errorFrom } from "../../src/utils/validation.js";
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

it("orienta a recuperação da fila em texto e dados, sem atribuir a recusa à fonte", async () => {
  const erro = await consultar(async () => new Response(null, {
    status: 409, headers: { "X-MCP-Fila": "ocupada" },
  })).catch(e => errorFrom(e, "Erro"));
  expect(erro).toMatchObject({ isError: true, structuredContent: {
    retryable: true, retryAfterSeconds: 3,
    hint: expect.stringContaining("repita apenas esta consulta"),
  } });
  const r = erro as ReturnType<typeof errorFrom>;
  expect(JSON.parse(r.content[0].text)).toEqual(r.structuredContent);
  expect(r.content[0].text).not.toMatch(/fonte|processo|https:/);
});

it("não cria um prazo local para 409 da fonte ou erro definitivo", async () => {
  const origem = await consultar(async () => new Response(null, { status: 409 }))
    .catch(e => errorFrom(e, "Erro"));
  expect(origem).not.toHaveProperty("structuredContent.retryAfterSeconds");
  expect(errorFrom(new Error("Inválido"), "Erro").structuredContent).not.toHaveProperty("retryAfterSeconds");
});
