import { errorFrom } from "../../src/utils/validation.js";
import { expect, it, vi } from "vitest";
import { transporteSenado, upstreamFetch, upstreamIo } from "../../src/throttle/upstream.js";

it("preserva o erro para o cliente sem registrar o caminho ou os parâmetros", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const message = "[/senador/3009/cargos?filtro=privado] Timeout";
    const erro = Object.assign(new Error(message), { retryable: true, retryAfterSeconds: 5 });
    const resposta = errorFrom(erro, "Erro", " Tente depois.");
    expect(resposta.structuredContent).toMatchObject({
      error: message + " Tente depois.", retryable: true, retryAfterSeconds: 5,
    });
    expect(log).toHaveBeenCalledTimes(1);
    expect(JSON.parse(log.mock.calls[0]![0])).toEqual({
      level: "error", msg: "tool_error", retryable: true, ts: expect.any(String),
    });
  } finally {
    log.mockRestore();
  }
});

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

it("omite caminho e parâmetros dos logs durante repetição, erro e sucesso", async () => {
  const saida = vi.spyOn(console, "error").mockImplementation(() => {});
  const espera = vi.spyOn(upstreamIo, "sleep").mockResolvedValue();
  try {
    for (const status of [503, 200]) {
      const chamada = transporteSenado.run({
        fila: { fetch: async () => Response.json({ok:true}, {status}) }, signal: new AbortController().signal,
      }, () => upstreamFetch("/processo/marcadorprivado", {termo:"marcadorbusca"}, "https://legis.senado.leg.br/dadosabertos"));
      if (status === 503) await expect(chamada).rejects.toMatchObject({status:503});
      else await expect(chamada).resolves.toEqual({ok:true});
    }
    const texto = JSON.stringify(saida.mock.calls);
    expect(texto).toContain("upstream_retry");
    expect(texto).toContain("legislativa");
    expect(texto).not.toMatch(/marcadorprivado|marcadorbusca|legis\.senado|termo=/);
  } finally {
    saida.mockRestore();
    espera.mockRestore();
  }
});

it("não repete no Worker uma falha tardia do transporte de processos", async () => {
  const inicio = Date.now();
  const agora = vi.spyOn(Date, "now").mockReturnValue(inicio);
  const origem = vi.fn(async () => {
    agora.mockReturnValue(inicio + 6100);
    return new Response(null, { status: 503 });
  });
  try {
    await expect(consultar(origem)).rejects.toThrow();
    expect(origem).toHaveBeenCalledTimes(1);
  } finally {
    agora.mockRestore();
  }
});
