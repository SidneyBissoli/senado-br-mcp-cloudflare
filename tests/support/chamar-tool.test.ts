import { describe, expect, it } from "vitest";
import { entregaDaOrigem } from "@sbissoli/mcp-upstream";
import { erroDaTool } from "./chamar-tool.js";

const isError = (env: object) => new Error(`senado_liderancas respondeu isError: ${JSON.stringify(env)}`);

describe("erroDaTool — queda da fonte vira 'indisponível', defeito continua falha", () => {
  it("tempo-limite (retryable) → UpstreamError timeout na causa → indisponível", () => {
    const e = erroDaTool(isError({ error: "[/composicao/lideranca] Tempo limite excedido (10s)", retryable: true, hint: "x" }));
    expect(entregaDaOrigem(e).veredito).toBe("indisponivel");
    expect(entregaDaOrigem(e).kind).toBe("timeout");
  });

  it("HTTP 503 (retryable) → http_5xx com status", () => {
    const e = erroDaTool(isError({ error: "[/votacao] Upstream retornou HTTP 503", retryable: true }));
    expect(entregaDaOrigem(e)).toMatchObject({ veredito: "indisponivel", kind: "http_5xx", status: 503 });
  });

  it("erro não transitório (retryable: false) passa intacto — vermelho é decisão do teste", () => {
    const original = isError({ error: "[/comissao/cpi/X/requerimentos] Upstream retornou HTTP 400", retryable: false });
    expect(erroDaTool(original)).toBe(original);
    expect(entregaDaOrigem(erroDaTool(original)).veredito).toBe("alheio");
  });

  it("erro que não é isError (asserção, rede do cliente) passa intacto", () => {
    const outro = new Error("qualquer coisa");
    expect(erroDaTool(outro)).toBe(outro);
  });
});
