import { describe, expect, it } from "vitest";
import { motivoDaFalhaDoWrangler } from "../../scripts/ingest-ecidadania/d1.js";

// Saída real do `wrangler d1 execute --remote --json` para uma coluna que não existe (03/12/2026),
// com os identificadores da conta e do banco trocados por zeros.
const STDOUT_REAL = `
{
  "error": {
    "text": "A request to the Cloudflare API (/accounts/000/d1/database/000/query) failed.",
    "notes": [
      {
        "text": "no such column: coluna_que_nao_existe at offset 7: SQLITE_ERROR [code: 7500]"
      }
    ],
    "kind": "error",
    "name": "APIError",
    "code": 7500,
    "accountTag": "000"
  }
}
`;
const NPM_WARN = 'npm warn Unknown user config "allow-scripts". This will stop working in the next major version of npm.';

describe("motivo da falha do wrangler no aviso de retentativa do D1", () => {
  it("objeto de erro do --json: o motivo vem das notas, não das chaves que fecham o objeto ('} | }', 03/12/2026)", () => {
    expect(motivoDaFalhaDoWrangler(STDOUT_REAL, NPM_WARN)).toBe("no such column: coluna_que_nao_existe at offset 7: SQLITE_ERROR [code: 7500]");
  });

  it("várias notas viram uma linha; sem notas, vale o text", () => {
    const duas = JSON.stringify({ error: { text: "falhou", notes: [{ text: "D1 DB is overloaded" }, { text: "tente de novo" }] } }, null, 2);
    expect(motivoDaFalhaDoWrangler(duas, "")).toBe("D1 DB is overloaded | tente de novo");
    const semNotas = JSON.stringify({ error: { text: "A request to the Cloudflare API failed." } }, null, 2);
    expect(motivoDaFalhaDoWrangler(semNotas, "")).toBe("A request to the Cloudflare API failed.");
  });

  it("sem objeto legível: a primeira linha com texto, pulando o aviso de config do npm e linhas só de pontuação", () => {
    expect(motivoDaFalhaDoWrangler("}\n}", `${NPM_WARN}\n✘ [ERROR] fetch failed\n`)).toBe("✘ [ERROR] fetch failed");
    expect(motivoDaFalhaDoWrangler("{ quebrado", "")).toBe("{ quebrado");
  });

  it("nada legível: diz que não houve mensagem, em vez de imprimir pontuação", () => {
    expect(motivoDaFalhaDoWrangler("  }\n}", NPM_WARN)).toBe("wrangler falhou sem mensagem");
    expect(motivoDaFalhaDoWrangler("", "")).toBe("wrangler falhou sem mensagem");
  });
});
