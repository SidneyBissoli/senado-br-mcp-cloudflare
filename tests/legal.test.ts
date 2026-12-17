import { describe, it, expect } from "vitest";
import { legalResponseForPath } from "../src/legal.js";

describe("legal pages", () => {
  it("serves the privacy policy page", async () => {
    const response = legalResponseForPath("/privacy");

    expect(response).toBeInstanceOf(Response);
    expect(response!.status).toBe(200);
    expect(response!.headers.get("Content-Type")).toBe("text/html; charset=utf-8");
    expect(response!.headers.get("Cache-Control")).toContain("public");

    const html = await response!.text();
    expect(html).toContain("Privacidade");
    expect(html).toContain("Aplicativos de terceiros");
    expect(html).toContain("transparencia@senado.leg.br");
  });

  it("serves the terms of use page", async () => {
    const response = legalResponseForPath("/terms");

    expect(response).toBeInstanceOf(Response);
    expect(response!.status).toBe(200);

    const html = await response!.text();
    expect(html).toContain("Termos de uso");
    expect(html).toContain("Verifique os resultados");
  });

  it("ignores unrelated paths", () => {
    expect(legalResponseForPath("/mcp")).toBeNull();
  });
});
