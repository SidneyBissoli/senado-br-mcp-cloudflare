import { describe, expect, it } from "vitest";
import { parseLicenca } from "../../src/tools/senadores.js";
import { fonteLocal } from "../support/fonte-local.js";
import gravada from "../contract/fixtures/legado/senador-licencas.json?raw";

const dia = "2025-10-20";
const casos = [
  { DataFimPrevista: dia }, { DataFim: dia }, { DataFim: "2025-10-18", DataFimPrevista: dia },
  { DataFim: dia, DataFimPrevista: dia }, {}, { DataFim: "", DataFimPrevista: dia },
  { DataFim: null, DataFimPrevista: dia }, { DataFim: dia, DataFimPrevista: "2025-10-18" },
];

describe("P17 datas da licença", () => {
  const { chamar, urls } = fonteLocal("full", true);
  const args = { codigoSenador: 5672, tipo: "licencas" };
  it.each(casos)("preserva o fim e a previsão em %j", l => {
    expect(parseLicenca(l)).toMatchObject({ dataFim: l.DataFim || null, dataFimPrevista: l.DataFimPrevista || null });
  });
  it("preserva os dois campos coincidentes na amostra, com uma única leitura", async () => {
    const s = await chamar("senador_historico", args, () => JSON.parse(gravada));
    expect(s.itens[0]).toMatchObject({ codigo: 24703, dataFim: dia, dataFimPrevista: dia });
    expect(s.provenance.source_url).toMatch(/5672\/licencas$/);
    expect(urls).toEqual(["/senador/5672/licencas.json"]);
    await chamar("senador_historico", args);
    expect(urls).toEqual([]);
  });
  it("informa no resultado o alcance das datas sem declarar retorno", async () => {
    const dados = JSON.parse(gravada);
    dados.LicencaParlamentar.Parlamentar.Licencas.Licenca = casos.map((l, i) => ({ Codigo: String(i + 1), ...l }));
    const s = await chamar("senador_historico", args, () => dados);
    expect(s.count).toBe(casos.length);
    expect(s.criterioDatas).toMatch(/previsão/i);
    expect(s.itens.map((l: any) => [l.dataFim, l.dataFimPrevista])).toEqual(casos.map(c => [c.DataFim || null, c.DataFimPrevista || null]));
  });
});
