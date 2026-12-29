import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { extractSessoesResultado, paginarResultado, parseSessaoResultado } from "../../src/tools/plenario.js";

describe("número de sessão no resultado do plenário", () => {
  it("mantém a posição das sessões de dezembro mesmo quando falta o número", () => {
    const arquivo = "tests/fixtures/tools/resultado_plenario-mes-20261201.json.gz";
    const mes = JSON.parse(gunzipSync(readFileSync(arquivo)).toString());
    const sessoes = extractSessoesResultado(mes.interacoes[0].json).map(parseSessaoResultado);
    const primeira = paginarResultado(sessoes, "mes", 15, 1);
    expect(primeira.sessoes.map(s => [s.codigoSessao, s.numeroSessao])).toEqual([
      [594186, null], [594184, 162], [602932, null], [604370, 168],
    ]);
    expect(primeira).toMatchObject({ total: 10, sessoesSemItensOmitidas: 24, proximaPagina: 2 });
  });

  it("aceita os dois formatos de nome e a numeração decimal com zeros à esquerda", () => {
    expect(parseSessaoResultado({ NumeroSessao: "003" }).numeroSessao).toBe(3);
    expect(parseSessaoResultado({ numeroSessao: 17 }).numeroSessao).toBe(17);
  });

  it.each([null, undefined, "", "0", "12x", -2, 3.5, "9007199254740992"])(
    "evita atribuir um ordinal a %j", numeroSessao => {
      expect(parseSessaoResultado({ numeroSessao }).numeroSessao).toBeNull();
    },
  );
});
